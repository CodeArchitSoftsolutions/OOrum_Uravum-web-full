import { Router, Response, Request } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthenticatedRequest } from '../lib/auth';
import { requirePermission } from '../lib/permissions';
import { audit } from '../lib/audit';
import { requireFrontendUser, FrontendAuthenticatedRequest } from '../lib/frontendUserAuth';
import { createAdminNotification } from '../lib/notify';

const router = Router();

// ─── Tribute stickers ────────────────────────────────────────────────────────
// Whitelisted memorial emojis a tribute may carry. The client renders the same
// set; anything outside this list is rejected server-side.

export const TRIBUTE_STICKERS = [
  '🕯️', // candle
  '🌹', // rose
  '🪷', // lotus
  '🙏', // prayer
  '❤️', // heart
  '🕊️', // dove
  '😢', // tears
  '🌷', // white flower
] as const;

const tributeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many tributes. Please try again later.' },
    });
  },
});

// ─── Prohibited keyword filter (same list as article comments) ───────────────

const PROHIBITED_KEYWORDS = [
  'spam', 'scam', 'viagra', 'casino', 'porn', 'xxx',
  'abuse', 'hate', 'kill', 'threat', 'bomb',
];

function containsProhibitedContent(text: string): boolean {
  const lower = text.toLowerCase();
  return PROHIBITED_KEYWORDS.some((kw) => lower.includes(kw));
}

// ─── Zod schemas ──────────────────────────────────────────────────────────────

const submitTributeSchema = z.object({
  obituaryId: z.string().min(1, 'Obituary ID is required').max(30),
  content: z.string().max(2000).optional().default(''),
  sticker: z.enum(TRIBUTE_STICKERS).optional(),
}).refine(
  (data) => data.content.trim().length > 0 || !!data.sticker,
  { message: 'A tribute needs a message or a sticker', path: ['content'] },
);

const TRIBUTE_STATUSES = ['PENDING', 'APPROVED', 'FLAGGED', 'REJECTED'] as const;

// ─── Field selection ──────────────────────────────────────────────────────────
// Public responses expose only what a visitor sees. Admin responses add the
// obituary context and the (nullable) linked frontend account.

const publicTributeSelect = {
  id: true,
  displayName: true,
  content: true,
  sticker: true,
  createdAt: true,
} as const;

const adminTributeSelect = {
  ...publicTributeSelect,
  status: true,
  obituaryId: true,
  frontendUserId: true,
  obituary: { select: { id: true, name: true, slug: true, status: true } },
  frontendUser: { select: { id: true, name: true, email: true } },
} as const;

// ─── POST / — Submit a tribute (requires public-site login) ──────────────────

router.post('/', tributeLimiter, requireFrontendUser, async (req: FrontendAuthenticatedRequest, res: Response) => {
  const parsed = submitTributeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body',
        details: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      },
    });
    return;
  }

  try {
    const { obituaryId, content, sticker } = parsed.data;
    const user = req.frontendUser!;

    // Tributes only attach to published obituaries — never leak the existence
    // of drafts/pending/rejected records through this endpoint.
    const obituary = await prisma.obituary.findFirst({
      where: { id: obituaryId, status: 'APPROVED' },
      select: { id: true },
    });
    if (!obituary) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Obituary not found' } });
      return;
    }

    const trimmed = content.trim();
    const isFlagged = trimmed.length > 0 && containsProhibitedContent(trimmed);

    const tribute = await prisma.obituaryTribute.create({
      data: {
        obituaryId,
        frontendUserId: user.id,
        displayName: user.name,
        content: trimmed,
        sticker: sticker ?? null,
        status: isFlagged ? 'FLAGGED' : 'APPROVED',
      },
      select: { ...publicTributeSelect, status: true },
    });

    createAdminNotification({
      type: 'tribute_submitted',
      title: 'புதிய அஞ்சலி',
      message: `${user.name} submitted a tribute${isFlagged ? ' (FLAGGED)' : ''}`,
      link: '/obituaries?tab=tributes',
    });

    res.status(201).json(tribute);
  } catch (err) {
    console.error('[tributes] POST / error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to submit tribute' } });
  }
});

// ─── GET /obituary/:obituaryId — Public tributes for one obituary ────────────

router.get('/obituary/:obituaryId', async (req: Request, res: Response) => {
  try {
    const obituaryId = req.params.obituaryId as string;

    const obituary = await prisma.obituary.findFirst({
      where: { id: obituaryId, status: 'APPROVED' },
      select: { id: true },
    });
    if (!obituary) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Obituary not found' } });
      return;
    }

    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const pageSize = 20;
    const skip = (page - 1) * pageSize;

    const [data, total] = await Promise.all([
      prisma.obituaryTribute.findMany({
        where: { obituaryId, status: 'APPROVED' },
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
        select: publicTributeSelect,
      }),
      prisma.obituaryTribute.count({ where: { obituaryId, status: 'APPROVED' } }),
    ]);

    res.json({ data, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
  } catch (err) {
    console.error('[tributes] GET /obituary/:id error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch tributes' } });
  }
});

// ─── GET /admin — CMS moderation list ─────────────────────────────────────────

router.get(
  '/admin',
  requireAuth,
  requirePermission('obituaries', 'view'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(50, Math.max(1, parseInt(req.query.pageSize as string) || 20));
      const skip = (page - 1) * pageSize;

      const where: Record<string, unknown> = {};

      const obituaryId = typeof req.query.obituaryId === 'string' ? req.query.obituaryId.trim().slice(0, 30) : '';
      if (obituaryId) where.obituaryId = obituaryId;

      const status = req.query.status as string | undefined;
      if (status && (TRIBUTE_STATUSES as readonly string[]).includes(status)) {
        where.status = status;
      }

      const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
      if (search) {
        where.OR = [
          { displayName: { contains: search } },
          { content: { contains: search } },
          { obituary: { name: { contains: search } } },
        ];
      }

      const [data, total] = await Promise.all([
        prisma.obituaryTribute.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take: pageSize,
          select: adminTributeSelect,
        }),
        prisma.obituaryTribute.count({ where }),
      ]);

      res.json({ data, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
    } catch (err) {
      console.error('[tributes] GET /admin error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch tributes' } });
    }
  },
);

// ─── PUT /:id/approve — Approve tribute (obituaries edit permission) ──────────

router.put(
  '/:id/approve',
  requireAuth,
  requirePermission('obituaries', 'edit'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = req.params.id as string;
      const existing = await prisma.obituaryTribute.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tribute not found' } });
        return;
      }
      const tribute = await prisma.obituaryTribute.update({
        where: { id },
        data: { status: 'APPROVED' },
        select: publicTributeSelect,
      });
      audit(req, 'tribute.approve', {
        entity: { type: 'obituary_tribute', id, label: existing.displayName },
        metadata: { obituaryId: existing.obituaryId, from: existing.status },
      });
      res.json(tribute);
    } catch (err) {
      console.error('[tributes] PUT /:id/approve error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to approve tribute' } });
    }
  },
);

// ─── PUT /:id/reject — Reject tribute ────────────────────────────────────────

router.put(
  '/:id/reject',
  requireAuth,
  requirePermission('obituaries', 'edit'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = req.params.id as string;
      const existing = await prisma.obituaryTribute.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tribute not found' } });
        return;
      }
      const tribute = await prisma.obituaryTribute.update({
        where: { id },
        data: { status: 'REJECTED' },
        select: publicTributeSelect,
      });
      audit(req, 'tribute.reject', {
        entity: { type: 'obituary_tribute', id, label: existing.displayName },
        metadata: { obituaryId: existing.obituaryId, from: existing.status },
      });
      res.json(tribute);
    } catch (err) {
      console.error('[tributes] PUT /:id/reject error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to reject tribute' } });
    }
  },
);

// ─── DELETE /:id — Permanently delete a tribute ──────────────────────────────

router.delete(
  '/:id',
  requireAuth,
  requirePermission('obituaries', 'delete'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = req.params.id as string;
      const existing = await prisma.obituaryTribute.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Tribute not found' } });
        return;
      }
      await prisma.obituaryTribute.delete({ where: { id } });
      audit(req, 'tribute.delete', {
        entity: { type: 'obituary_tribute', id, label: existing.displayName },
        metadata: { obituaryId: existing.obituaryId, status: existing.status },
      });
      res.json({ message: 'Tribute deleted' });
    } catch (err) {
      console.error('[tributes] DELETE /:id error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to delete tribute' } });
    }
  },
);

export default router;

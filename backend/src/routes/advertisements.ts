import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthenticatedRequest, verifyToken } from '../lib/auth';
import { requirePermission, hasAccess } from '../lib/permissions';
import { invalidateByTags } from '../lib/cache';
import { revalidateFrontend } from '../lib/revalidate';
import { sanitizeHtml } from '../lib/sanitize';
import { audit } from '../lib/audit';
import { parsePagination, paginatedResponse, parseSearch } from '../lib/pagination';

const router = Router();

const positionSchema = z.enum(['sidebar', 'banner', 'header']);
const variantSchema = z.enum(['default', 'event', 'book']);

export const AD_ICON_KEYS = [
  'calendar', 'book', 'ticket', 'megaphone', 'gift',
  'users', 'heart', 'sparkles', 'star', 'globe',
] as const;

const httpUrl = z.string().url().refine((u) => /^https?:\/\//i.test(u), 'Only http(s) URLs allowed');

const createSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  imageUrl: httpUrl.optional().or(z.literal('')),
  linkUrl: httpUrl.optional().or(z.literal('')),
  position: positionSchema.optional(),
  cropPosition: z.string().optional().nullable(),
  active: z.boolean().optional(),
  order: z.number().optional(),
  variant: variantSchema.optional(),
  badge: z.string().max(50).optional().nullable(),
  metaText: z.string().max(255).optional().nullable(),
  icon: z.enum(AD_ICON_KEYS).optional().nullable(),
  linkLabel: z.string().max(100).optional().nullable(),
});

// GET / — List ads (public: only active; admin: all)
// Optional ?position=sidebar|banner|header filter
router.get('/', async (req: Request, res: Response) => {
  try {
    // Anyone with advertisements page access sees all ads (incl. inactive);
    // the public sees active only.
    let canSeeAll = false;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const decoded = verifyToken(authHeader.substring(7));
        if (decoded) canSeeAll = await hasAccess(decoded.role, 'advertisements');
      } catch {
        canSeeAll = false;
      }
    }
    const isAdmin = canSeeAll;

    let position: string | undefined;
    if (req.query.position !== undefined) {
      const parsed = positionSchema.safeParse(req.query.position);
      if (!parsed.success) {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid position', details: parsed.error.flatten().fieldErrors } });
        return;
      }
      position = parsed.data;
    }

    let variant: string | undefined;
    if (req.query.variant !== undefined) {
      const parsed = variantSchema.safeParse(req.query.variant);
      if (!parsed.success) {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid variant', details: parsed.error.flatten().fieldErrors } });
        return;
      }
      variant = parsed.data;
    }

    const where: Record<string, unknown> = {
      ...(isAdmin ? {} : { active: true }),
      ...(position ? { position } : {}),
      ...(variant ? { variant } : {}),
    };

    const pagination = parsePagination(req);
    const search = parseSearch(req);
    const activeParam = req.query.active;

    if (isAdmin && (activeParam === 'true' || activeParam === 'false')) {
      where.active = activeParam === 'true';
    }
    if (search) {
      where.OR = [
        { title: { contains: search } },
        { description: { contains: search } },
      ];
    }

    if (pagination) {
      const [ads, total] = await Promise.all([
        prisma.advertisement.findMany({
          where,
          orderBy: [{ order: 'asc' }, { createdAt: 'desc' }],
          skip: pagination.skip,
          take: pagination.take,
        }),
        prisma.advertisement.count({ where }),
      ]);
      res.json(paginatedResponse(ads, total, pagination));
      return;
    }

    const ads = await prisma.advertisement.findMany({
      where,
      orderBy: { order: 'asc' },
    });
    res.json(ads);
  } catch (err) {
    console.error('[ads] GET / error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch ads' } });
  }
});

router.get('/meta/icons', (_req: Request, res: Response) => {
  res.json({ icons: AD_ICON_KEYS, variants: ['default', 'event', 'book'], positions: ['sidebar', 'banner', 'header'] });
});

// GET /:id — Get single ad (public: active only; admin: any)
router.get('/:id', async (req: Request, res: Response) => {
  try {
    let isAdmin = false;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const decoded = verifyToken(authHeader.substring(7));
        isAdmin = !!decoded && await hasAccess(decoded.role, 'advertisements');
      } catch {
        isAdmin = false;
      }
    }

    const ad = await prisma.advertisement.findUnique({ where: { id: req.params.id as string } });
    if (!ad || (!isAdmin && !ad.active)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Ad not found' } });
      return;
    }
    res.json(ad);
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch ad' } });
  }
});

// POST / — Create ad (Admin only)
router.post('/', requireAuth, requirePermission('advertisements', 'create'), async (req: AuthenticatedRequest, res: Response) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors } });
    return;
  }
  try {
    const { description, ...rest } = parsed.data;
    const ad = await prisma.advertisement.create({
      data: { ...rest, description: description ? sanitizeHtml(description) : description },
    });
    await invalidateByTags(['ads']);
    revalidateFrontend();
    audit(req, 'advertisement.create', { entity: { type: 'advertisement', id: ad.id, label: ad.title } });
    res.status(201).json(ad);
  } catch (err) {
    console.error('[ads] POST / error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to create ad' } });
  }
});

// PUT /:id — Update ad (Admin only)
router.put('/:id', requireAuth, requirePermission('advertisements', 'edit'), async (req: AuthenticatedRequest, res: Response) => {
  const parsed = createSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data' } });
    return;
  }
  try {
    const { description, ...rest } = parsed.data;
    const ad = await prisma.advertisement.update({
      where: { id: req.params.id as string },
      data: { ...rest, ...(description !== undefined && { description: description ? sanitizeHtml(description) : description }) },
    });
    await invalidateByTags(['ads']);
    revalidateFrontend();
    audit(req, 'advertisement.update', { entity: { type: 'advertisement', id: ad.id, label: ad.title } });
    res.json(ad);
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to update ad' } });
  }
});

// DELETE /:id — Delete ad (Admin only)
router.delete('/:id', requireAuth, requirePermission('advertisements', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adId = req.params.id as string;
    const adExisting = await prisma.advertisement.findUnique({ where: { id: adId } });
    if (!adExisting) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Advertisement not found' } }); return; }
    await prisma.advertisement.delete({ where: { id: adId } });
    await invalidateByTags(['ads']);
    revalidateFrontend();
    audit(req, 'advertisement.delete', { entity: { type: 'advertisement', id: adId, label: adExisting.title } });
    res.json({ message: 'Ad deleted' });
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to delete ad' } });
  }
});

export default router;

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

const commentLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many comments. Please try again later.' },
    });
  },
});

// ─── Prohibited keyword filter ───────────────────────────────────────────────

const PROHIBITED_KEYWORDS = [
  'spam', 'scam', 'viagra', 'casino', 'porn', 'xxx',
  'abuse', 'hate', 'kill', 'threat', 'bomb',
];

function containsProhibitedContent(text: string): boolean {
  const lower = text.toLowerCase();
  return PROHIBITED_KEYWORDS.some((kw) => lower.includes(kw));
}

// ─── Zod Schemas ─────────────────────────────────────────────────────────────

const submitCommentSchema = z.object({
  articleId: z.string().min(1, 'Article ID is required'),
  content: z.string().min(1, 'Comment content is required').max(5000),
  parentId: z.string().min(1).max(30).optional(),
});

// ─── POST / — Submit comment (requires public-site login) ────────────────────

router.post('/', commentLimiter, requireFrontendUser, async (req: FrontendAuthenticatedRequest, res: Response) => {
  const parsed = submitCommentSchema.safeParse(req.body);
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
    const { articleId, content, parentId } = parsed.data;
    const user = req.frontendUser!;

    // Verify article exists
    const article = await prisma.article.findUnique({ where: { id: articleId } });
    if (!article) {
      res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Article not found' },
      });
      return;
    }

    // Replies must attach to an approved comment on the same article —
    // anything else would create an invisible or cross-article thread.
    if (parentId) {
      const parent = await prisma.comment.findUnique({
        where: { id: parentId },
        select: { articleId: true, status: true },
      });
      if (!parent || parent.articleId !== articleId || parent.status !== 'APPROVED') {
        res.status(400).json({
          error: { code: 'INVALID_PARENT', message: 'Reply target not found' },
        });
        return;
      }
    }

    // Keyword filter: flag if prohibited content detected
    const isFlagged = containsProhibitedContent(content);

    const comment = await prisma.comment.create({
      data: {
        displayName: user.name,
        email: user.email,
        content,
        status: isFlagged ? 'FLAGGED' : 'PENDING',
        articleId,
        parentId: parentId ?? null,
      },
    });

    // Notify admin
    createAdminNotification({
      type: 'comment_pending',
      title: 'புதிய கருத்து',
      message: `${user.name} posted a comment${parentId ? ' (reply)' : ''}${isFlagged ? ' (FLAGGED)' : ''}`,
      link: '/comments',
    });

    res.status(201).json(comment);
  } catch (err) {
    console.error('[comments] POST / error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to submit comment' },
    });
  }
});

// ─── GET /admin/all — List all comments for admin moderation ─────────────────

router.get(
  '/admin/all',
  requireAuth,
  requirePermission('comments', 'view'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(50, Math.max(1, parseInt(req.query.pageSize as string) || 10));
      const skip = (page - 1) * pageSize;

      const status = req.query.status as string | undefined;
      const validStatuses = ['PENDING', 'FLAGGED', 'APPROVED', 'REJECTED'];
      const where: Record<string, unknown> = status && validStatuses.includes(status) ? { status: status as any } : {};

      const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
      if (search) {
        where.OR = [
          { displayName: { contains: search } },
          { content: { contains: search } },
          { article: { title: { contains: search } } },
        ];
      }

      const [data, total] = await Promise.all([
        prisma.comment.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take: pageSize,
          include: {
            article: {
              select: { title: true },
            },
            parent: {
              select: { id: true, displayName: true },
            },
          },
        }),
        prisma.comment.count({ where }),
      ]);

      res.json({ data, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
    } catch (err) {
      console.error('[comments] GET /admin/all error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch comments' },
      });
    }
  },
);

// ─── GET /:articleId — Get approved comments for article ─────────────────────
// Returns the full approved thread (flat list with parentId) so the client can
// nest replies. Moderated comments keep volumes small; 1000 is a hard cap.

router.get('/:articleId', async (req: Request, res: Response) => {
  try {
    const articleId = req.params.articleId as string;

    const data = await prisma.comment.findMany({
      where: { articleId, status: 'APPROVED' },
      orderBy: { createdAt: 'asc' },
      take: 1000,
      // Never expose commenter email addresses on the public endpoint
      select: { id: true, displayName: true, content: true, createdAt: true, parentId: true },
    });

    res.json({ data, total: data.length, page: 1, pageSize: data.length, totalPages: 1 });
  } catch (err) {
    console.error('[comments] GET /:articleId error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch comments' },
    });
  }
});

// ─── PUT /:id/approve — Approve comment (Editor+ role) ──────────────────────

router.put(
  '/:id/approve',
  requireAuth,
  requirePermission('comments', 'edit'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = req.params.id as string;

      const existing = await prisma.comment.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Comment not found' },
        });
        return;
      }

      const comment = await prisma.comment.update({
        where: { id },
        data: { status: 'APPROVED' },
      });

      audit(req, 'comment.approve', { entity: { type: 'comment', id, label: existing.content?.slice(0, 80) }, metadata: { articleId: existing.articleId } });
      res.json(comment);
    } catch (err) {
      console.error('[comments] PUT /:id/approve error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to approve comment' },
      });
    }
  },
);

// ─── PUT /:id/reject — Reject comment (Editor+ role) ────────────────────────

router.put(
  '/:id/reject',
  requireAuth,
  requirePermission('comments', 'edit'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = req.params.id as string;

      const existing = await prisma.comment.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Comment not found' },
        });
        return;
      }

      const comment = await prisma.comment.update({
        where: { id },
        data: { status: 'REJECTED' },
      });

      audit(req, 'comment.reject', { entity: { type: 'comment', id, label: existing.content?.slice(0, 80) }, metadata: { articleId: existing.articleId } });
      res.json(comment);
    } catch (err) {
      console.error('[comments] PUT /:id/reject error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to reject comment' },
      });
    }
  },
);

export default router;

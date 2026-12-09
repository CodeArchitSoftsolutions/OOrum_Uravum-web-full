import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthenticatedRequest } from '../lib/auth';
import { requirePermission } from '../lib/permissions';
import {
  getCached,
  setCached,
  invalidateByTags,
  addTagsToKey,
  TAG_TTL,
} from '../lib/cache';
import { generateUniqueSlug } from '../lib/slug';
import { revalidateFrontend } from '../lib/revalidate';
import { audit } from '../lib/audit';
import { parsePagination, paginatedResponse, parseSearch } from '../lib/pagination';

const router = Router();

// ─── Zod Schemas ─────────────────────────────────────────────────────────────

const createTagSchema = z.object({
  name: z.string().min(1, 'Name is required').max(200),
});

const updateTagSchema = z.object({
  name: z.string().min(1, 'Name is required').max(200).optional(),
});

// ─── GET / — List all tags ───────────────────────────────────────────────────

router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const pagination = parsePagination(req);
    const search = parseSearch(req);

    if (pagination) {
      const where: Record<string, unknown> = {};
      if (search) where.name = { contains: search };
      const hasArticlesParam = req.query.hasArticles;
      if (hasArticlesParam === 'true' || hasArticlesParam === 'false') {
        where.articles = hasArticlesParam === 'true' ? { some: {} } : { none: {} };
      }
      const [tags, total] = await Promise.all([
        prisma.tag.findMany({
          where,
          include: { _count: { select: { articles: true } } },
          orderBy: { name: 'asc' },
          skip: pagination.skip,
          take: pagination.take,
        }),
        prisma.tag.count({ where }),
      ]);
      res.json(paginatedResponse(tags, total, pagination));
      return;
    }

    const cacheKey = 'tags:list';

    const cached = await getCached<unknown>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const tags = await prisma.tag.findMany({
      include: {
        _count: { select: { articles: true } },
      },
      orderBy: { name: 'asc' },
    });

    await setCached(cacheKey, tags, TAG_TTL);
    await addTagsToKey(cacheKey, ['tags']);

    res.json(tags);
  } catch (err) {
    console.error('[tags] GET / error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch tags' },
    });
  }
});

// ─── POST / — Create tag (Editor+ role) ─────────────────────────────────────

router.post(
  '/',
  requireAuth,
  requirePermission('tags', 'create'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createTagSchema.safeParse(req.body);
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
      const { name } = parsed.data;

      const slug = await generateUniqueSlug(name, 'tag');

      const tag = await prisma.tag.create({
        data: { name, slug },
        include: {
          _count: { select: { articles: true } },
        },
      });

      // Invalidate tag list cache
      await invalidateByTags(['tags', 'search']);
      revalidateFrontend();

      audit(req, 'tag.create', { entity: { type: 'tag', id: tag.id, label: tag.name } });
      res.status(201).json(tag);
    } catch (err) {
      console.error('[tags] POST / error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to create tag' },
      });
    }
  },
);

// ─── PUT /:id — Update tag (Editor+ role) ───────────────────────────────────

router.put(
  '/:id',
  requireAuth,
  requirePermission('tags', 'edit'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateTagSchema.safeParse(req.body);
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
      const id = req.params.id as string;

      const existing = await prisma.tag.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Tag not found' },
        });
        return;
      }

      const { name } = parsed.data;

      // Regenerate slug if name changed
      let newSlug: string | undefined;
      if (name && name !== existing.name) {
        newSlug = await generateUniqueSlug(name, 'tag');
      }

      const tag = await prisma.tag.update({
        where: { id },
        data: {
          ...(name !== undefined && { name }),
          ...(newSlug && { slug: newSlug }),
        },
        include: {
          _count: { select: { articles: true } },
        },
      });

      // Invalidate caches
      await invalidateByTags(['tags', 'search', `tag:${id}`]);
      revalidateFrontend();

      audit(req, 'tag.update', { entity: { type: 'tag', id, label: tag.name } });
      res.json(tag);
    } catch (err) {
      console.error('[tags] PUT /:id error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to update tag' },
      });
    }
  },
);

// ─── DELETE /:id — Delete tag (Editor+ role) ────────────────────────────────

router.delete(
  '/:id',
  requireAuth,
  requirePermission('tags', 'delete'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = req.params.id as string;

      const existing = await prisma.tag.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Tag not found' },
        });
        return;
      }

      await prisma.tag.delete({ where: { id } });

      // Invalidate caches
      await invalidateByTags(['tags', 'search', `tag:${id}`]);
      revalidateFrontend();

      audit(req, 'tag.delete', { entity: { type: 'tag', id, label: existing.name } });
      res.json({ message: 'Tag deleted successfully' });
    } catch (err) {
      console.error('[tags] DELETE /:id error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to delete tag' },
      });
    }
  },
);

export default router;

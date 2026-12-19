import { Router, Response, Request } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, resolveCmsUser, AuthenticatedRequest, AuthPayload } from '../lib/auth';
import { requirePermission, hasAction } from '../lib/permissions';
import {
  getCached,
  setCached,
  invalidateByTags,
  addTagsToKey,
  ARTICLE_TTL,
} from '../lib/cache';
import { generateUniqueSlug } from '../lib/slug';
import { revalidateFrontend } from '../lib/revalidate';
import { sanitizeHtml } from '../lib/sanitize';
import { ensureArticleSeo } from '../lib/seo';
import { audit } from '../lib/audit';

const router = Router();

// View pings are anonymous and each unique session/article pair writes a row,
// so they need a tighter limit than the global public limiter.
const viewLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many view pings.' },
    });
  },
});

const SESSION_ID_RE = /^[0-9a-fA-F-]{36}$/;

// ─── Zod Schemas ─────────────────────────────────────────────────────────────

const createArticleSchema = z.object({
  title: z.string().min(1, 'Title is required'),
  content: z.string().min(1, 'Content is required'),
  excerpt: z.string().optional(),
  categoryId: z.string().min(1, 'Category ID is required'),
  featuredImage: z.string().optional(),
  showImage: z.boolean().optional(),
  sourceUrl: z.string().url().optional(),
  isBreaking: z.boolean().optional(),
  publishedAt: z.string().datetime({ offset: true }).optional().nullable(),
  tagIds: z.array(z.string()).optional(),
});

const updateArticleSchema = z.object({
  title: z.string().min(1, 'Title is required').optional(),
  content: z.string().min(1, 'Content is required').optional(),
  excerpt: z.string().optional(),
  categoryId: z.string().min(1).optional(),
  featuredImage: z.string().nullable().optional(),
  showImage: z.boolean().optional(),
  sourceUrl: z.string().url().nullable().optional(),
  isBreaking: z.boolean().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  publishedAt: z.string().datetime({ offset: true }).optional().nullable(),
  tagIds: z.array(z.string()).optional(),
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

const ARTICLE_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;

/**
 * Returns true when the request carries a valid CMS token. Only CMS users may
 * see non-published articles or use the `status` list filter — anonymous
 * callers always get PUBLISHED only.
 */
function cmsUserFrom(req: AuthenticatedRequest): AuthPayload | null {
  return resolveCmsUser(req);
}

function canViewNonPublishedArticle(user: AuthPayload | null, article: { status: string; authorId: string }): boolean {
  if (!user) return false;
  if (user.role === 'ADMIN' || user.role === 'EDITOR') return true;
  return user.role === 'AUTHOR' && article.authorId === user.userId;
}

function buildCacheKey(prefix: string, params: Record<string, unknown>): string {
  const sorted = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  return `${prefix}:${sorted}`;
}

const articleInclude = {
  author: { select: { id: true, name: true, slug: true, profileImage: true } },
  category: { select: { id: true, name: true, slug: true } },
  tags: { include: { tag: { select: { id: true, name: true, slug: true } } } },
} as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function serializeArticle(article: any) {
  const { tags, ...rest } = article;
  return {
    ...rest,
    tags: (tags as Array<{ tag: { id: string; name: string; slug: string } }>).map((at) => at.tag),
  };
}


// ─── GET / — Paginated article list ──────────────────────────────────────────

router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string) || 10));
    const skip = (page - 1) * pageSize;

    const { category, tag, author, status, dateFrom, dateTo, search, categoryId, authorId, sort } = req.query;
    const sortBy = sort === 'most_read' ? 'most_read' : 'latest';

    // Verified CMS identity — a bare Authorization header proves nothing.
    const cmsUser = cmsUserFrom(req);

    // Build cache key (only anonymous/PUBLISHED queries are cached)
    const cacheKey = buildCacheKey('articles:list', {
      page, pageSize, category, tag, author, status: cmsUser ? status : undefined, dateFrom, dateTo,
      search, categoryId, authorId, sort: sortBy,
    });

    if (!cmsUser) {
      const cached = await getCached<{
        data: unknown[];
        total: number;
        page: number;
        pageSize: number;
        totalPages: number;
      }>(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }
    }

    // Build where clause. Anonymous callers can never leave PUBLISHED — the
    // `status` query param is only honoured for verified CMS users.
    const where: Record<string, unknown> = {};

    if (cmsUser && typeof status === 'string' && status) {
      if (status === 'all') {
        // CMS "All" tab — no status constraint
      } else if (status.includes(',')) {
        const statuses = status.split(',').map((s) => s.trim()).filter(Boolean);
        if (!statuses.every((s) => (ARTICLE_STATUSES as readonly string[]).includes(s))) {
          res.status(400).json({
            error: { code: 'VALIDATION_ERROR', message: 'Invalid status filter' },
          });
          return;
        }
        where.status = { in: statuses };
      } else {
        if (!(ARTICLE_STATUSES as readonly string[]).includes(status)) {
          res.status(400).json({
            error: { code: 'VALIDATION_ERROR', message: 'Invalid status filter' },
          });
          return;
        }
        where.status = status;
      }
    } else {
      where.status = 'PUBLISHED';
    }

    if (category && typeof category === 'string') {
      // Support comma-separated category slugs for hierarchical navigation
      const categorySlugs = category.split(',').map(s => s.trim()).filter(Boolean);
      if (categorySlugs.length === 1) {
        where.category = { slug: categorySlugs[0] };
      } else {
        // Filter by multiple category slugs (parent + subcategories)
        where.category = { slug: { in: categorySlugs } };
      }
    }

    if (author && typeof author === 'string') {
      where.author = { slug: author };
    }

    // CMS column filters — exact id matches, validated below.
    if (typeof categoryId === 'string' && categoryId) {
      where.categoryId = categoryId.slice(0, 30);
    }
    if (typeof authorId === 'string' && authorId) {
      where.authorId = authorId.slice(0, 30);
    }
    if (typeof search === 'string' && search.trim()) {
      where.title = { contains: search.trim().slice(0, 100) };
    }

    if (tag && typeof tag === 'string') {
      where.tags = { some: { tag: { slug: tag } } };
    }

    if (dateFrom || dateTo) {
      const publishedAt: Record<string, Date> = {};
      if (dateFrom && typeof dateFrom === 'string') {
        publishedAt.gte = new Date(dateFrom);
      }
      if (dateTo && typeof dateTo === 'string') {
        publishedAt.lte = new Date(dateTo);
      }
      where.publishedAt = publishedAt;
    }

    const [data, total] = await Promise.all([
      prisma.article.findMany({
        where,
        include: articleInclude,
        orderBy: sortBy === 'most_read'
          ? [{ viewCount: 'desc' }, { publishedAt: 'desc' }]
          : { publishedAt: 'desc' },
        skip,
        take: pageSize,
      }),
      prisma.article.count({ where }),
    ]);

    const totalPages = Math.ceil(total / pageSize);

    // Flatten tags for response
    const serialized = data.map((article) => serializeArticle(article));

    const result = { data: serialized, total, page, pageSize, totalPages };

    // Cache only anonymous/public results — CMS responses may include drafts
    if (!cmsUser) {
      await setCached(cacheKey, result, ARTICLE_TTL);
      await addTagsToKey(cacheKey, ['articles']);
    }

    res.json(result);
  } catch (err) {
    console.error('[articles] GET / error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch articles' },
    });
  }
});


// ─── GET /:slug — Single article by slug ─────────────────────────────────────

router.get('/:slug', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const slug = req.params.slug as string;
    const cacheKey = `articles:detail:${slug}`;

    const cmsUser = cmsUserFrom(req);

    // Only published articles are ever served from the shared public cache.
    if (!cmsUser) {
      const cached = await getCached<unknown>(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }
    }

    const article = await prisma.article.findUnique({
      where: { slug },
      include: articleInclude,
    });

    if (!article) {
      res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Article not found' },
      });
      return;
    }

    // Drafts/archived articles are CMS-only; anonymous callers get a 404 so
    // the endpoint does not reveal that a non-public article exists.
    if (article.status !== 'PUBLISHED' && !canViewNonPublishedArticle(cmsUser, article)) {
      res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Article not found' },
      });
      return;
    }

    const serialized = serializeArticle(article);

    if (article.status === 'PUBLISHED') {
      await setCached(cacheKey, serialized, ARTICLE_TTL);
      await addTagsToKey(cacheKey, ['articles', `article:${article.id}`]);
    }

    res.json(serialized);
  } catch (err) {
    console.error('[articles] GET /:slug error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch article' },
    });
  }
});


// ─── GET /:slug/related — Articles sharing tags or category ──────────────────

router.get('/:slug/related', async (req: Request, res: Response) => {
  try {
    const slug = req.params.slug as string;

    const article = await prisma.article.findUnique({
      where: { slug },
      include: { tags: { select: { tagId: true } } },
    });

    if (!article || article.status !== 'PUBLISHED') {
      res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Article not found' },
      });
      return;
    }

    const tagIds = article.tags.map((t) => t.tagId);
    const candidates = await prisma.article.findMany({
      where: {
        status: 'PUBLISHED',
        id: { not: article.id },
        OR: [
          { categoryId: article.categoryId },
          ...(tagIds.length ? [{ tags: { some: { tagId: { in: tagIds } } } }] : []),
        ],
      },
      include: {
        ...articleInclude,
        tags: { include: { tag: { select: { id: true, name: true, slug: true } } } },
      },
      take: 40,
    });

    // Score: shared tags count double, same category counts once; newest wins ties.
    const tagSet = new Set(tagIds);
    const scored = candidates
      .map((a) => {
        const sharedTags = a.tags.filter((at) => tagSet.has(at.tagId)).length;
        const sameCategory = a.categoryId === article.categoryId ? 1 : 0;
        return { article: a, score: sharedTags * 2 + sameCategory };
      })
      .sort((x, y) =>
        y.score - x.score ||
        new Date(y.article.publishedAt ?? 0).getTime() - new Date(x.article.publishedAt ?? 0).getTime());

    res.json(scored.slice(0, 6).map(({ article: a }) => serializeArticle(a)));
  } catch (err) {
    console.error('[articles] GET /:slug/related error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch related articles' },
    });
  }
});


// ─── POST /:id/view — Count one view per visitor session ────────────────────

router.post('/:id/view', viewLimiter, async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const sessionId = typeof req.body?.sessionId === 'string' && SESSION_ID_RE.test(req.body.sessionId)
      ? req.body.sessionId
      : null;

    if (!sessionId) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'A valid sessionId is required' },
      });
      return;
    }

    const article = await prisma.article.findUnique({
      where: { id },
      select: { id: true, status: true, viewCount: true },
    });

    // Drafts/archived articles are not countable and don't leak existence.
    if (!article || article.status !== 'PUBLISHED') {
      res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Article not found' },
      });
      return;
    }

    try {
      await prisma.articleView.create({ data: { sessionId, articleId: id } });
    } catch (err) {
      // P2002 = this session already viewed the article — not a new view.
      if ((err as { code?: string }).code === 'P2002') {
        res.json({ counted: false, viewCount: article.viewCount });
        return;
      }
      throw err;
    }

    const updated = await prisma.article.update({
      where: { id },
      data: { viewCount: { increment: 1 } },
      select: { viewCount: true },
    });

    res.json({ counted: true, viewCount: updated.viewCount });
  } catch (err) {
    console.error('[articles] POST /:id/view error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to record view' },
    });
  }
});


// ─── POST / — Create article (Author+ role) ─────────────────────────────────

router.post(
  '/',
  requireAuth,
  requirePermission('articles', 'create'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createArticleSchema.safeParse(req.body);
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
      const { title, content, excerpt, categoryId, featuredImage, showImage, sourceUrl, isBreaking, publishedAt, tagIds } =
        parsed.data;

      // Verify category exists
      const category = await prisma.category.findUnique({ where: { id: categoryId } });
      if (!category) {
        res.status(400).json({
          error: { code: 'INVALID_CATEGORY', message: 'Category not found' },
        });
        return;
      }

      // Generate Tamil slug
      const slug = await generateUniqueSlug(title, 'article');

      const article = await prisma.article.create({
        data: {
          title,
          slug,
          content: sanitizeHtml(content),
          excerpt: excerpt ? sanitizeHtml(excerpt) : null,
          status: 'DRAFT',
          isBreaking: isBreaking ?? false,
          featuredImage: featuredImage ?? null,
          showImage: showImage ?? true,
          sourceUrl: sourceUrl ?? null,
          publishedAt: publishedAt ? new Date(publishedAt) : null,
          authorId: req.user!.userId,
          categoryId,
          tags: tagIds?.length
            ? { create: tagIds.map((tagId) => ({ tagId })) }
            : undefined,
        },
        include: articleInclude,
      });

      const serialized = serializeArticle(article);

      // Invalidate article list cache
      await invalidateByTags(['articles', 'search']);
      revalidateFrontend();

      audit(req, 'article.create', { entity: { type: 'article', id: article.id, label: article.title } });

      res.status(201).json(serialized);
    } catch (err) {
      console.error('[articles] POST / error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to create article' },
      });
    }
  },
);


// ─── PUT /:id — Update article ───────────────────────────────────────────────
// Author can update own articles; Editor+ can update any article.

// Setting status=PUBLISHED requires the 'publish' action in addition to 'edit'.
const requirePublishWhenPublishing = async (
  req: AuthenticatedRequest,
  res: Response,
  next: () => void,
): Promise<void> => {
  if ((req.body as { status?: string })?.status === 'PUBLISHED') {
    try {
      if (!(await hasAction(req.user!.role, 'articles', 'publish'))) {
        res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } });
        return;
      }
    } catch {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Permission check failed' } });
      return;
    }
  }
  next();
};

router.put(
  '/:id',
  requireAuth,
  requirePermission('articles', 'edit'),
  requirePublishWhenPublishing,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateArticleSchema.safeParse(req.body);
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

      // Fetch existing article
      const existing = await prisma.article.findUnique({
        where: { id },
        include: { category: true },
      });

      if (!existing) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Article not found' },
        });
        return;
      }

      // RBAC: Authors can only update their own articles
      if (req.user!.role === 'AUTHOR' && existing.authorId !== req.user!.userId) {
        res.status(403).json({
          error: { code: 'FORBIDDEN', message: 'You can only update your own articles' },
        });
        return;
      }

      const { title, content, excerpt, categoryId, featuredImage, showImage, sourceUrl, isBreaking, status, publishedAt: publishedAtInput, tagIds } =
        parsed.data;

      // Verify category if changing
      if (categoryId && categoryId !== existing.categoryId) {
        const category = await prisma.category.findUnique({ where: { id: categoryId } });
        if (!category) {
          res.status(400).json({
            error: { code: 'INVALID_CATEGORY', message: 'Category not found' },
          });
          return;
        }
      }

      // Regenerate slug if title changed
      let newSlug: string | undefined;
      if (title && title !== existing.title) {
        newSlug = await generateUniqueSlug(title, 'article');
      }

      // Handle publish date: explicit value wins; on publish transition fall
      // back to the date already stored (e.g. set while drafting) or now.
      const isPublishing = status === 'PUBLISHED' && existing.status !== 'PUBLISHED';
      let publishedAt: Date | null | undefined;
      if (publishedAtInput !== undefined) {
        publishedAt = publishedAtInput ? new Date(publishedAtInput) : null;
      } else if (isPublishing) {
        publishedAt = existing.publishedAt ?? new Date();
      }

      // Update tags if provided
      if (tagIds !== undefined) {
        // Remove existing tags and re-create
        await prisma.articleTag.deleteMany({ where: { articleId: id } });
      }

      const article = await prisma.article.update({
        where: { id },
        data: {
          ...(title !== undefined && { title }),
          ...(newSlug && { slug: newSlug }),
          ...(content !== undefined && { content: sanitizeHtml(content) }),
          ...(excerpt !== undefined && { excerpt: excerpt ? sanitizeHtml(excerpt) : null }),
          ...(categoryId !== undefined && { categoryId }),
          ...(featuredImage !== undefined && { featuredImage }),
          ...(showImage !== undefined && { showImage }),
          ...(sourceUrl !== undefined && { sourceUrl }),
          ...(isBreaking !== undefined && { isBreaking }),
          ...(status !== undefined && { status }),
          ...(publishedAt !== undefined && { publishedAt }),
          ...(tagIds !== undefined && tagIds.length > 0 && {
            tags: { create: tagIds.map((tagId) => ({ tagId })) },
          }),
        },
        include: articleInclude,
      });

      // Auto-fill empty SEO meta fields on published articles (no-op otherwise)
      const seo = await ensureArticleSeo(article);
      if (seo) {
        article.metaTitle ??= seo.metaTitle;
        article.metaDescription ??= seo.metaDescription;
        article.metaKeywords ??= seo.metaKeywords;
      }

      const serialized = serializeArticle(article);

      // Invalidate caches
      const cacheTags = ['articles', 'search', `article:${id}`];
      if (isPublishing) {
        cacheTags.push('home', `category:${article.categoryId}`);
      }
      await invalidateByTags(cacheTags);
      revalidateFrontend();

      audit(req, isPublishing ? 'article.publish' : 'article.update', {
        entity: { type: 'article', id: article.id, label: article.title },
        metadata: isPublishing ? { from: existing.status, to: 'PUBLISHED' } : undefined,
      });

      res.json(serialized);
    } catch (err) {
      console.error('[articles] PUT /:id error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to update article' },
      });
    }
  },
);


// ─── DELETE /:id — Delete article (Editor+ role) ─────────────────────────────

router.delete(
  '/:id',
  requireAuth,
  requirePermission('articles', 'delete'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = req.params.id as string;

      const existing = await prisma.article.findUnique({ where: { id } });

      if (!existing) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Article not found' },
        });
        return;
      }

      await prisma.article.delete({ where: { id } });

      // Invalidate caches
      await invalidateByTags([
        'articles',
        'search',
        `article:${id}`,
        'home',
        `category:${existing.categoryId}`,
      ]);
      revalidateFrontend();

      audit(req, 'article.delete', {
        entity: { type: 'article', id, label: existing.title },
        metadata: { status: existing.status },
      });

      res.json({ message: 'Article deleted successfully' });
    } catch (err) {
      console.error('[articles] DELETE /:id error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to delete article' },
      });
    }
  },
);

export default router;

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthenticatedRequest } from '../lib/auth';
import { requirePermission } from '../lib/permissions';
import {
  getCached,
  setCached,
  invalidateByTags,
  addTagsToKey,
  CATEGORY_TTL,
} from '../lib/cache';
import { generateUniqueSlug, isValidSlug } from '../lib/slug';
import { revalidateFrontend } from '../lib/revalidate';
import { CATEGORY_ICON_KEYS, isCategoryIconKey } from '../lib/categoryIcons';
import { storeCategoryIcon, isValidIconUrl } from '../lib/categoryIconUpload';
import { isValidPath } from '../lib/path';
import { audit } from '../lib/audit';
import { parsePagination, paginatedResponse, parseSearch } from '../lib/pagination';

const router = Router();

const UPLOAD_PATH = process.env.MEDIA_UPLOAD_PATH;
if (!UPLOAD_PATH) {
  throw new Error('MEDIA_UPLOAD_PATH environment variable is not set');
}

const iconUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 512 * 1024, files: 1 },
});

// ─── Zod Schemas ──────────────────────────────────────────────────────────────

const iconUrlSchema = z
  .string()
  .max(500)
  .refine(isValidIconUrl, { message: 'Icon URL must be an uploaded icon or an http(s) URL' });

const iconKeySchema = z
  .string()
  .refine(isCategoryIconKey, { message: 'Unknown icon key' });

const slugSchema = z
  .string()
  .min(1, 'Slug cannot be empty')
  .max(100, 'Slug is too long')
  .refine(isValidSlug, { message: 'Slug must contain only lowercase letters, numbers, and hyphens' })
  .optional();

const pathSchema = z
  .string()
  .max(100, 'Path is too long')
  .refine(isValidPath, { message: 'Path must start with / and contain only lowercase letters, numbers, and hyphens' })
  .optional()
  .nullable();

const createCategorySchema = z.object({
  name: z.string().min(1, 'Name is required').max(200),
  description: z.string().max(5000).optional(),
  parentId: z.string().optional(),
  iconUrl: iconUrlSchema.optional().nullable(),
  iconKey: iconKeySchema.optional().nullable(),
  slug: slugSchema,
  path: pathSchema,
});

const updateCategorySchema = z.object({
  name: z.string().min(1, 'Name is required').max(200).optional(),
  description: z.string().max(5000).optional().nullable(),
  parentId: z.string().optional().nullable(),
  iconUrl: iconUrlSchema.optional().nullable(),
  iconKey: iconKeySchema.optional().nullable(),
  slug: slugSchema,
  path: pathSchema,
});

// ─── GET / — List all categories with hierarchy ───────────────────────────────

router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const pagination = parsePagination(req);
    const search = parseSearch(req);

    // Paginated mode returns a flat list for CMS management tables —
    // the default cached response keeps the full hierarchy for the public site.
    if (pagination) {
      const filters: Record<string, unknown>[] = [];
      if (search) {
        filters.push({
          OR: [
            { name: { contains: search } },
            { slug: { contains: search } },
          ],
        });
      }
      // Hierarchy drill-down: `parentId=<id>` returns the node itself plus
      // its direct children, so leaf selections still show their own row.
      const parentIdParam = typeof req.query.parentId === 'string' ? req.query.parentId.trim() : '';
      if (parentIdParam) {
        filters.push({ OR: [{ id: parentIdParam }, { parentId: parentIdParam }] });
      }
      const hasArticlesParam = req.query.hasArticles;
      if (hasArticlesParam === 'true' || hasArticlesParam === 'false') {
        filters.push(hasArticlesParam === 'true' ? { articles: { some: {} } } : { articles: { none: {} } });
      }
      const where = filters.length === 0 ? {} : filters.length === 1 ? filters[0] : { AND: filters };
      const [categories, total] = await Promise.all([
        prisma.category.findMany({
          where,
          select: {
            id: true, name: true, slug: true, path: true, description: true,
            parentId: true, iconUrl: true, iconKey: true,
            parent: { select: { id: true, name: true } },
            _count: { select: { articles: true } },
          },
          orderBy: [{ parentId: 'asc' }, { name: 'asc' }],
          skip: pagination.skip,
          take: pagination.take,
        }),
        prisma.category.count({ where }),
      ]);
      res.json(paginatedResponse(categories, total, pagination));
      return;
    }

    const cacheKey = 'categories:list:v2';

    const cached = await getCached<unknown>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const categories = await prisma.category.findMany({
      include: {
        children: {
          select: {
            id: true,
            name: true,
            slug: true,
            path: true,
            description: true,
            parentId: true,
            iconUrl: true,
            iconKey: true,
          },
        },
        parent: { select: { id: true, name: true, slug: true } },
        _count: { select: { articles: true } },
      },
      orderBy: { name: 'asc' },
    });

    await setCached(cacheKey, categories, CATEGORY_TTL);
    await addTagsToKey(cacheKey, ['categories']);

    res.json(categories);
  } catch (err) {
    console.error('[categories] GET / error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch categories' },
    });
  }
});


// ─── GET /with-latest — Categories with their latest published article ────────

router.get('/with-latest', async (req: Request, res: Response) => {
  try {
    const rootOnly = req.query.rootOnly !== 'false';
    const cacheKey = `categories:with-latest:${rootOnly ? 'root' : 'all'}`;

    const cached = await getCached<unknown>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    // Fetch the whole category tree — subcategory articles roll up to their
    // root category so root cards show the latest article anywhere in the branch.
    const allCategories = await prisma.category.findMany({
      select: { id: true, name: true, slug: true, description: true, iconUrl: true, iconKey: true, parentId: true },
      orderBy: { name: 'asc' },
    });
    const categories = rootOnly ? allCategories.filter((c) => !c.parentId) : allCategories;

    const byId = new Map(allCategories.map((c) => [c.id, c]));
    const rootIdOf = (id: string): string => {
      let current = byId.get(id);
      let last = id;
      for (let guard = 0; current && guard < 50; guard++) {
        last = current.id;
        if (!current.parentId) return current.id;
        current = byId.get(current.parentId);
      }
      return last;
    };

    // Fetch all latest articles in a single query to avoid N+1
    const allCategoryIds = allCategories.map((c) => c.id);
    const latestArticles = await prisma.article.findMany({
      where: {
        categoryId: { in: allCategoryIds },
        status: 'PUBLISHED',
      },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        title: true,
        slug: true,
        excerpt: true,
        featuredImage: true,
        publishedAt: true,
        categoryId: true,
      },
    });

    // Create a map of categoryId -> latest article (root-aggregated when rootOnly)
    const articleMap = new Map<string, typeof latestArticles[0]>();
    for (const article of latestArticles) {
      const key = rootOnly ? rootIdOf(article.categoryId) : article.categoryId;
      if (!articleMap.has(key)) {
        articleMap.set(key, article);
      }
    }

    // Latest active video per category branch — videos filed under the main
    // taxonomy compete with articles for the category card's "latest post".
    const latestVideos = await prisma.videoPost.findMany({
      where: {
        articleCategoryId: { in: allCategoryIds },
        active: true,
      },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        title: true,
        slug: true,
        description: true,
        videoUrl: true,
        thumbnailUrl: true,
        publishedAt: true,
        articleCategoryId: true,
      },
    });
    const videoMap = new Map<string, (typeof latestVideos)[number]>();
    for (const video of latestVideos) {
      if (!video.articleCategoryId) continue;
      const key = rootOnly ? rootIdOf(video.articleCategoryId) : video.articleCategoryId;
      if (!videoMap.has(key)) {
        videoMap.set(key, video);
      }
    }

    // Map articles + videos to categories
    const withLatest = categories.map(({ parentId: _parentId, ...cat }) => ({
      ...cat,
      article: articleMap.get(cat.id) || null,
      video: videoMap.get(cat.id) || null,
    }));

    await setCached(cacheKey, withLatest, CATEGORY_TTL);
    await addTagsToKey(cacheKey, ['categories', 'articles', 'videos']);

    res.json(withLatest);
  } catch (err) {
    console.error('[categories] GET /with-latest error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch categories with latest article' },
    });
  }
});


// ─── GET /meta/icons — Built-in icon keys for the dashboard picker ────────────

router.get('/meta/icons', (_req: Request, res: Response) => {
  res.json({ icons: CATEGORY_ICON_KEYS });
});

// ─── POST /icon — Upload a category icon (Editor+ role) ───────────────────────
//
// Returns { url, width, height }. The stored file is always a sanitized,
// rasterized PNG — see lib/categoryIconUpload.ts.

router.post(
  '/icon',
  requireAuth,
  requirePermission('categories', 'create'),
  (req: AuthenticatedRequest, res: Response, next) => {
    iconUpload.single('file')(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({
            error: { code: 'FILE_TOO_LARGE', message: 'Icon must be smaller than 512KB' },
          });
          return;
        }
        res.status(400).json({
          error: { code: 'UPLOAD_ERROR', message: err.message },
        });
        return;
      }
      next();
    });
  },
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      if (!_req.file) {
        res.status(400).json({
          error: { code: 'NO_FILE', message: 'No file provided' },
        });
        return;
      }

      const stored = await storeCategoryIcon(_req.file.buffer, UPLOAD_PATH);
      audit(_req, 'category.icon_upload', { entity: { type: 'category_icon', label: stored.url } });
      res.status(201).json(stored);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to process icon';
      console.error('[categories] POST /icon error:', err);
      res.status(400).json({
        error: { code: 'INVALID_ICON', message },
      });
    }
  },
);


// ─── POST / — Create category (Editor+ role) ──────────────────────────────────

router.post(
  '/',
  requireAuth,
  requirePermission('categories', 'create'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createCategorySchema.safeParse(req.body);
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
      const { name, description, parentId, iconUrl, iconKey, slug: customSlug, path: customPath } = parsed.data;

      // Verify parent exists if provided
      if (parentId) {
        const parent = await prisma.category.findUnique({ where: { id: parentId } });
        if (!parent) {
          res.status(400).json({
            error: { code: 'INVALID_PARENT', message: 'Parent category not found' },
          });
          return;
        }
      }

      // Use custom slug if provided, otherwise generate from name
      let slug: string;
      if (customSlug) {
        // Check if custom slug already exists
        const existing = await prisma.category.findUnique({ where: { slug: customSlug } });
        if (existing) {
          res.status(400).json({
            error: { code: 'SLUG_EXISTS', message: 'A category with this slug already exists' },
          });
          return;
        }
        slug = customSlug;
      } else {
        slug = await generateUniqueSlug(name, 'category');
      }

      const category = await prisma.category.create({
        data: {
          name,
          slug,
          path: customPath ?? null,
          description: description ?? null,
          parentId: parentId ?? null,
          iconUrl: iconUrl ?? null,
          iconKey: iconKey ?? null,
        },
        include: {
          children: { select: { id: true, name: true, slug: true, description: true, parentId: true, iconUrl: true, iconKey: true } },
          parent: { select: { id: true, name: true, slug: true } },
          _count: { select: { articles: true } },
        },
      });

      // Invalidate category list cache
      await invalidateByTags(['categories', 'search']);
      revalidateFrontend();

      audit(req, 'category.create', { entity: { type: 'category', id: category.id, label: category.name } });
      res.status(201).json(category);
    } catch (err) {
      console.error('[categories] POST / error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to create category' },
      });
    }
  },
);

// ─── PUT /:id — Update category (Editor+ role) ────────────────────────────────

router.put(
  '/:id',
  requireAuth,
  requirePermission('categories', 'edit'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateCategorySchema.safeParse(req.body);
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

      const existing = await prisma.category.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Category not found' },
        });
        return;
      }

const { name, description, parentId, iconUrl, iconKey, slug: customSlug, path: customPath } = parsed.data;

      // Verify parent exists if changing
      if (parentId !== undefined && parentId !== null) {
        // Prevent self-referencing
        if (parentId === id) {
          res.status(400).json({
            error: { code: 'INVALID_PARENT', message: 'Category cannot be its own parent' },
          });
          return;
        }

        const parent = await prisma.category.findUnique({ where: { id: parentId } });
        if (!parent) {
          res.status(400).json({
            error: { code: 'INVALID_PARENT', message: 'Parent category not found' },
          });
          return;
        }
      }

      // Handle slug changes
      let newSlug: string | undefined;
      if (customSlug !== undefined) {
        // Custom slug provided - validate uniqueness
        if (customSlug !== existing.slug) {
          const existingWithSlug = await prisma.category.findUnique({ where: { slug: customSlug } });
          if (existingWithSlug && existingWithSlug.id !== id) {
            res.status(400).json({
              error: { code: 'SLUG_EXISTS', message: 'A category with this slug already exists' },
            });
            return;
          }
          newSlug = customSlug;
        }
      } else if (name && name !== existing.name) {
        // Name changed without custom slug - regenerate from name
        newSlug = await generateUniqueSlug(name, 'category');
      }

      // Handle path changes - validate uniqueness
      let newPath: string | null | undefined;
      if (customPath !== undefined) {
        if (customPath !== existing.path) {
          const existingWithPath = await prisma.category.findUnique({ where: { path: customPath! } });
          if (existingWithPath && existingWithPath.id !== id) {
            res.status(400).json({
              error: { code: 'PATH_EXISTS', message: 'A category with this custom path already exists' },
            });
            return;
          }
          newPath = customPath;
        }
      }

      const category = await prisma.category.update({
        where: { id },
        data: {
          ...(name !== undefined && { name }),
          ...(newSlug && { slug: newSlug }),
          ...(customPath !== undefined && { path: customPath }),
          ...(description !== undefined && { description }),
          ...(parentId !== undefined && { parentId }),
          ...(iconUrl !== undefined && { iconUrl }),
          ...(iconKey !== undefined && { iconKey }),
        },
        include: {
          children: { select: { id: true, name: true, slug: true, description: true, parentId: true, iconUrl: true, iconKey: true } },
          parent: { select: { id: true, name: true, slug: true } },
          _count: { select: { articles: true } },
        },
      });

      // Invalidate caches
      await invalidateByTags(['categories', 'search', `category:${id}`]);
      revalidateFrontend();

      audit(req, 'category.update', { entity: { type: 'category', id, label: category.name } });
      res.json(category);
    } catch (err) {
      console.error('[categories] PUT /:id error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to update category' },
      });
    }
  },
);

// ─── DELETE /:id — Delete category (Admin only) ───────────────────────────────
// Rejects deletion if articles are associated (Restrict on delete per Req 15.5)

router.delete(
  '/:id',
  requireAuth,
  requirePermission('categories', 'delete'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = req.params.id as string;

      const existing = await prisma.category.findUnique({
        where: { id },
        include: { _count: { select: { articles: true } } },
      });

      if (!existing) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Category not found' },
        });
        return;
      }

      // Reject if articles are associated
      if (existing._count.articles > 0) {
        res.status(409).json({
          error: {
            code: 'HAS_ARTICLES',
            message: `Cannot delete category with ${existing._count.articles} associated article(s). Reassign or delete them first.`,
          },
        });
        return;
      }

      await prisma.category.delete({ where: { id } });

      // Invalidate caches
      await invalidateByTags(['categories', 'search', `category:${id}`]);
      revalidateFrontend();

      audit(req, 'category.delete', { entity: { type: 'category', id, label: existing.name } });
      res.json({ message: 'Category deleted successfully' });
    } catch (err) {
      console.error('[categories] DELETE /:id error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to delete category' },
      });
    }
  },
);

export default router;

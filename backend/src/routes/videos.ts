import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthenticatedRequest } from '../lib/auth';
import { requirePermission } from '../lib/permissions';
import { invalidateByTags } from '../lib/cache';
import { revalidateFrontend } from '../lib/revalidate';
import { generateUniqueSlug } from '../lib/slug';
import { audit } from '../lib/audit';
import { parsePagination, paginatedResponse, parseSearch } from '../lib/pagination';
import { sanitizeHtml } from '../lib/sanitize';

const router = Router();

// videoUrl ends up as an iframe src on the public site — restrict to http(s)
// so schemes like javascript:/data: can never be stored and executed.
const httpUrl = z.string().url().refine((u) => /^https?:\/\//i.test(u), 'Only http(s) URLs allowed');

const createSchema = z.object({
  title: z.string().min(1).max(300),
  description: z.string().max(200000).optional(),
  metaTitle: z.string().max(500).optional().nullable(),
  metaDescription: z.string().max(5000).optional().nullable(),
  metaKeywords: z.string().max(500).optional().nullable(),
  videoUrl: httpUrl,
  thumbnailUrl: httpUrl.optional().or(z.literal('')),
  platform: z.enum(['youtube', 'vimeo', 'dailymotion', 'other']).optional(),
  active: z.boolean().optional(),
  order: z.number().optional(),
  categoryId: z.string().max(30).optional().nullable(),
  articleCategoryId: z.string().max(30).optional().nullable(),
  tagIds: z.array(z.string().max(30)).max(20).optional(),
});

function parseVideoUrl(url: string): { platform: string; embedUrl: string; thumbnailUrl: string | null } {
  const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch) {
    return { platform: 'youtube', embedUrl: `https://www.youtube.com/embed/${ytMatch[1]}`, thumbnailUrl: `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg` };
  }
  const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);
  if (vimeoMatch) {
    return { platform: 'vimeo', embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}`, thumbnailUrl: null };
  }
  const dmMatch = url.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/);
  if (dmMatch) {
    return { platform: 'dailymotion', embedUrl: `https://www.dailymotion.com/embed/video/${dmMatch[1]}`, thumbnailUrl: `https://www.dailymotion.com/thumbnail/video/${dmMatch[1]}` };
  }
  return { platform: 'other', embedUrl: url, thumbnailUrl: null };
}

// ─── Video Categories ────────────────────────────────────────────────────────

const catSchema = z.object({ name: z.string().min(1).max(200), slug: z.string().min(1).max(200) });

// GET /categories — list video categories
router.get('/categories', async (_req: Request, res: Response) => {
  try {
    const cats = await prisma.videoCat.findMany({ orderBy: { name: 'asc' } });
    res.json(cats);
  } catch (err) {
    console.error('[videos] GET /categories error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch video categories' } });
  }
});

// POST /categories — create video category
router.post('/categories', requireAuth, requirePermission('videos', 'create'), async (req: AuthenticatedRequest, res: Response) => {
  const parsed = catSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors } });
    return;
  }
  try {
    const cat = await prisma.videoCat.create({ data: parsed.data });
    await invalidateByTags(['search', 'videos']);
    audit(req, 'videoCategory.create', { entity: { type: 'video_category', id: cat.id, label: cat.name } });
    res.status(201).json(cat);
  } catch (err) {
    console.error('[videos] POST /categories error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to create video category' } });
  }
});

// DELETE /categories/:id
router.delete('/categories/:id', requireAuth, requirePermission('videos', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const catId = req.params.id as string;
    const catExisting = await prisma.videoCat.findUnique({ where: { id: catId } });
    if (!catExisting) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Video category not found' } }); return; }
    await prisma.videoCat.delete({ where: { id: catId } });
    await invalidateByTags(['search', 'videos']);
    audit(req, 'videoCategory.delete', { entity: { type: 'video_category', id: catId, label: catExisting.name } });
    res.json({ message: 'Video category deleted' });
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to delete video category' } });
  }
});

// ─── Video Posts ─────────────────────────────────────────────────────────────

const videoInclude = {
  category: true,
  articleCategory: true,
  tags: { include: { tag: true } },
} as const;

// GET / — List videos (public: only active; admin: all)
router.get('/', async (req: Request, res: Response) => {
  try {
    const isAdmin = req.headers.authorization?.startsWith('Bearer ');
    const where: Record<string, unknown> = isAdmin ? {} : { active: true };

    const pagination = parsePagination(req);
    const search = parseSearch(req);
    const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined;
    const articleCategoryId = typeof req.query.articleCategoryId === 'string' ? req.query.articleCategoryId : undefined;
    const tagId = typeof req.query.tagId === 'string' ? req.query.tagId : undefined;
    const activeParam = req.query.active;

    if (search) {
      where.OR = [
        { title: { contains: search } },
        { description: { contains: search } },
      ];
    }
    if (categoryId) where.categoryId = categoryId;
    if (articleCategoryId) where.articleCategoryId = articleCategoryId;
    if (tagId) where.tags = { some: { tagId } };
    if (isAdmin && (activeParam === 'true' || activeParam === 'false')) {
      where.active = activeParam === 'true';
    }

    if (pagination) {
      const [videos, total] = await Promise.all([
        prisma.videoPost.findMany({
          where,
          include: videoInclude,
          orderBy: [{ order: 'asc' }, { publishedAt: 'desc' }],
          skip: pagination.skip,
          take: pagination.take,
        }),
        prisma.videoPost.count({ where }),
      ]);
      res.json(paginatedResponse(videos, total, pagination));
      return;
    }

    const videos = await prisma.videoPost.findMany({
      where,
      include: videoInclude,
      orderBy: [{ order: 'asc' }, { publishedAt: 'desc' }],
    });
    res.json(videos);
  } catch (err) {
    console.error('[videos] GET / error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch videos' } });
  }
});

// GET /:id — Get single video (supports both ID and slug)
router.get('/:idOrSlug', async (req: Request, res: Response) => {
  try {
    const param = req.params.idOrSlug as string;
    // Try by slug first, then by ID
    let video = await prisma.videoPost.findUnique({ where: { slug: param }, include: videoInclude });
    if (!video) {
      video = await prisma.videoPost.findUnique({ where: { id: param }, include: videoInclude });
    }
    if (!video) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Video not found' } }); return; }
    res.json(video);
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch video' } });
  }
});

// POST / — Create video
router.post('/', requireAuth, requirePermission('videos', 'create'), async (req: AuthenticatedRequest, res: Response) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors } });
    return;
  }
  try {
    if (parsed.data.articleCategoryId) {
      const cat = await prisma.category.findUnique({ where: { id: parsed.data.articleCategoryId }, select: { id: true } });
      if (!cat) {
        res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'Category not found' } });
        return;
      }
    }
    const { platform: detectedPlatform, thumbnailUrl: autoThumb } = parseVideoUrl(parsed.data.videoUrl);
    const slug = await generateUniqueSlug(parsed.data.title, 'videoPost');
    const video = await prisma.videoPost.create({
      data: {
        title: parsed.data.title,
        slug,
        description: parsed.data.description ? sanitizeHtml(parsed.data.description) : null,
        metaTitle: parsed.data.metaTitle || null,
        metaDescription: parsed.data.metaDescription || null,
        metaKeywords: parsed.data.metaKeywords || null,
        videoUrl: parsed.data.videoUrl,
        thumbnailUrl: parsed.data.thumbnailUrl || autoThumb || undefined,
        platform: parsed.data.platform || detectedPlatform,
        active: parsed.data.active,
        order: parsed.data.order,
        categoryId: parsed.data.categoryId || null,
        articleCategoryId: parsed.data.articleCategoryId || null,
        ...(parsed.data.tagIds?.length
          ? { tags: { create: parsed.data.tagIds.map((tagId) => ({ tagId })) } }
          : {}),
      },
      include: videoInclude,
    });
    await invalidateByTags(['search', 'videos']);
    revalidateFrontend();
    audit(req, 'video.create', { entity: { type: 'video', id: video.id, label: video.title } });
    res.status(201).json(video);
  } catch (err) {
    console.error('[videos] POST / error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to create video' } });
  }
});

// PUT /:id — Update video
router.put('/:id', requireAuth, requirePermission('videos', 'edit'), async (req: AuthenticatedRequest, res: Response) => {
  const parsed = createSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data' } });
    return;
  }
  try {
    const data: Record<string, unknown> = { ...parsed.data };
    if (typeof data.description === 'string') {
      data.description = data.description ? sanitizeHtml(data.description) : null;
    }
    if (data.videoUrl) {
      const { platform: detectedPlatform, thumbnailUrl: autoThumb } = parseVideoUrl(data.videoUrl as string);
      if (!data.platform) data.platform = detectedPlatform;
      if (!data.thumbnailUrl && autoThumb) data.thumbnailUrl = autoThumb;
    }
    if (data.articleCategoryId) {
      const cat = await prisma.category.findUnique({ where: { id: data.articleCategoryId as string }, select: { id: true } });
      if (!cat) {
        res.status(400).json({ error: { code: 'INVALID_CATEGORY', message: 'Category not found' } });
        return;
      }
    }
    if (data.categoryId === '') data.categoryId = null;
    if (data.articleCategoryId === '') data.articleCategoryId = null;
    const tagIds = Array.isArray(data.tagIds) ? (data.tagIds as string[]) : undefined;
    delete data.tagIds;
    if (tagIds) {
      await prisma.videoTag.deleteMany({ where: { videoId: req.params.id as string } });
    }
    const video = await prisma.videoPost.update({
      where: { id: req.params.id as string },
      data: {
        ...(data as Parameters<typeof prisma.videoPost.update>[0]['data']),
        ...(tagIds?.length
          ? { tags: { create: tagIds.map((tagId) => ({ tagId })) } }
          : {}),
      },
      include: videoInclude,
    });
    await invalidateByTags(['search', 'videos']);
    revalidateFrontend();
    audit(req, 'video.update', { entity: { type: 'video', id: video.id, label: video.title } });
    res.json(video);
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to update video' } });
  }
});

// DELETE /:id
router.delete('/:id', requireAuth, requirePermission('videos', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const videoId = req.params.id as string;
    const videoExisting = await prisma.videoPost.findUnique({ where: { id: videoId } });
    if (!videoExisting) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Video not found' } }); return; }
    await prisma.videoPost.delete({ where: { id: videoId } });
    await invalidateByTags(['search', 'videos']);
    revalidateFrontend();
    audit(req, 'video.delete', { entity: { type: 'video', id: videoId, label: videoExisting.title } });
    res.json({ message: 'Video deleted' });
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to delete video' } });
  }
});

export { parseVideoUrl };
export default router;

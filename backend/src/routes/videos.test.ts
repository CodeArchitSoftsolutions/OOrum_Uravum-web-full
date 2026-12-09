import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// ─── Mocks ───────────────────────────────────────────────────────────────────

const mockVideoFindMany = vi.fn();
const mockVideoCount = vi.fn();
const mockVideoFindUnique = vi.fn();
const mockVideoCreate = vi.fn();
const mockVideoUpdate = vi.fn();
const mockVideoDelete = vi.fn();
const mockVideoCatFindMany = vi.fn();
const mockCategoryFindUnique = vi.fn();
const mockVideoTagDeleteMany = vi.fn();

vi.mock('../lib/prisma', () => ({
  prisma: {
    videoPost: {
      findMany: (...args: any[]) => mockVideoFindMany(...args),
      count: (...args: any[]) => mockVideoCount(...args),
      findUnique: (...args: any[]) => mockVideoFindUnique(...args),
      create: (...args: any[]) => mockVideoCreate(...args),
      update: (...args: any[]) => mockVideoUpdate(...args),
      delete: (...args: any[]) => mockVideoDelete(...args),
    },
    videoCat: { findMany: (...args: any[]) => mockVideoCatFindMany(...args) },
    category: { findUnique: (...args: any[]) => mockCategoryFindUnique(...args) },
    videoTag: { deleteMany: (...args: any[]) => mockVideoTagDeleteMany(...args) },
  },
}));

vi.mock('../lib/auth', () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Missing or invalid Authorization header' },
      });
    }
    const testUser = req.headers['x-test-user'];
    req.user = testUser ? JSON.parse(testUser) : { userId: 'user-1', email: 'admin@test.com', role: 'ADMIN' };
    next();
  },
}));

vi.mock('../lib/cache', () => ({ invalidateByTags: vi.fn() }));
vi.mock('../lib/revalidate', () => ({ revalidateFrontend: vi.fn() }));
vi.mock('../lib/slug', () => ({ generateUniqueSlug: vi.fn().mockResolvedValue('test-video-slug') }));
vi.mock('../lib/audit', () => ({ audit: vi.fn() }));

// ─── Test App Setup ──────────────────────────────────────────────────────────

import videosRouter from './videos';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/videos', videosRouter);
  return app;
}

const app = createApp();
const auth = { Authorization: 'Bearer test-token' };

const baseVideo = {
  id: 'vid-1',
  title: 'Test Video',
  slug: 'test-video',
  description: null,
  videoUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
  thumbnailUrl: null,
  platform: 'youtube',
  active: true,
  order: 0,
  categoryId: null,
  articleCategoryId: 'cat-1',
  publishedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  category: null,
  articleCategory: { id: 'cat-1', name: 'News', slug: 'news' },
  tags: [{ tag: { id: 'tag-1', name: 'Tamil', slug: 'tamil' } }],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockVideoFindMany.mockResolvedValue([baseVideo]);
  mockVideoCount.mockResolvedValue(1);
  mockVideoFindUnique.mockResolvedValue(baseVideo);
  mockVideoCreate.mockResolvedValue(baseVideo);
  mockVideoUpdate.mockResolvedValue(baseVideo);
  mockCategoryFindUnique.mockResolvedValue({ id: 'cat-1' });
});

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('GET /api/videos — taxonomy filters', () => {
  it('filters by articleCategoryId', async () => {
    await request(app).get('/api/videos?articleCategoryId=cat-1');
    expect(mockVideoFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ articleCategoryId: 'cat-1', active: true }) }),
    );
  });

  it('filters by tagId via tags relation', async () => {
    await request(app).get('/api/videos?tagId=tag-1');
    expect(mockVideoFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tags: { some: { tagId: 'tag-1' } } }) }),
    );
  });

  it('includes articleCategory and tags in response shape', async () => {
    const res = await request(app).get('/api/videos');
    expect(res.status).toBe(200);
    expect(mockVideoFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          articleCategory: true,
          tags: { include: { tag: true } },
        }),
      }),
    );
  });
});

describe('POST /api/videos — create with taxonomy', () => {
  const validBody = {
    title: 'New Video',
    videoUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
    articleCategoryId: 'cat-1',
    tagIds: ['tag-1', 'tag-2'],
  };

  it('creates video with articleCategoryId and tag relations', async () => {
    const res = await request(app).post('/api/videos').set(auth).send(validBody);
    expect(res.status).toBe(201);
    const createArg = mockVideoCreate.mock.calls[0][0];
    expect(createArg.data.articleCategoryId).toBe('cat-1');
    expect(createArg.data.tags.create).toEqual([{ tagId: 'tag-1' }, { tagId: 'tag-2' }]);
  });

  it('rejects nonexistent articleCategoryId with 400', async () => {
    mockCategoryFindUnique.mockResolvedValue(null);
    const res = await request(app).post('/api/videos').set(auth).send(validBody);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CATEGORY');
    expect(mockVideoCreate).not.toHaveBeenCalled();
  });

  it('requires auth', async () => {
    const res = await request(app).post('/api/videos').send(validBody);
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/videos/:id — update taxonomy', () => {
  it('replaces tags when tagIds provided', async () => {
    const res = await request(app)
      .put('/api/videos/vid-1')
      .set(auth)
      .send({ tagIds: ['tag-9'], articleCategoryId: 'cat-2' });
    expect(res.status).toBe(200);
    expect(mockVideoTagDeleteMany).toHaveBeenCalledWith({ where: { videoId: 'vid-1' } });
    const updateArg = mockVideoUpdate.mock.calls[0][0];
    expect(updateArg.data.tags.create).toEqual([{ tagId: 'tag-9' }]);
    expect(updateArg.data.articleCategoryId).toBe('cat-2');
    expect(updateArg.data.tagIds).toBeUndefined();
  });

  it('leaves tags untouched when tagIds omitted', async () => {
    await request(app).put('/api/videos/vid-1').set(auth).send({ title: 'Renamed' });
    expect(mockVideoTagDeleteMany).not.toHaveBeenCalled();
    const updateArg = mockVideoUpdate.mock.calls[0][0];
    expect(updateArg.data.tags).toBeUndefined();
  });

  it('clears tags when tagIds is empty array', async () => {
    await request(app).put('/api/videos/vid-1').set(auth).send({ tagIds: [] });
    expect(mockVideoTagDeleteMany).toHaveBeenCalled();
    const updateArg = mockVideoUpdate.mock.calls[0][0];
    expect(updateArg.data.tags).toBeUndefined();
  });
});

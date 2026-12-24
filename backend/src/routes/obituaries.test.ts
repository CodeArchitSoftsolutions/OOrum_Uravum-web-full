import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import sharp from 'sharp';

// ─── Mocks ───────────────────────────────────────────────────────────────────

const mockObituaryFindMany = vi.fn();
const mockObituaryCount = vi.fn();
const mockObituaryFindUnique = vi.fn();
const mockObituaryFindFirst = vi.fn();
const mockObituaryCreate = vi.fn();
const mockObituaryUpdate = vi.fn();
const mockObituaryDelete = vi.fn();

vi.mock('../lib/prisma', () => ({
  prisma: {
    obituary: {
      findMany: (...args: any[]) => mockObituaryFindMany(...args),
      count: (...args: any[]) => mockObituaryCount(...args),
      findUnique: (...args: any[]) => mockObituaryFindUnique(...args),
      findFirst: (...args: any[]) => mockObituaryFindFirst(...args),
      create: (...args: any[]) => mockObituaryCreate(...args),
      update: (...args: any[]) => mockObituaryUpdate(...args),
      delete: (...args: any[]) => mockObituaryDelete(...args),
    },
  },
}));

// Disable rate limiting in tests
vi.mock('express-rate-limit', () => ({
  default: () => (_req: any, _res: any, next: any) => next(),
}));

// Mock cache
const mockInvalidateByTags = vi.fn();

vi.mock('../lib/cache', () => ({
  invalidateByTags: (...args: any[]) => mockInvalidateByTags(...args),
}));

vi.mock('../lib/notify', () => ({
  createAdminNotification: vi.fn(),
}));

// Mock auth middleware
vi.mock('../lib/auth', () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Missing or invalid Authorization header' },
      });
    }
    if (authHeader === 'Bearer invalid-token') {
      return res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token' },
      });
    }
    const testUser = req.headers['x-test-user'];
    if (testUser) {
      req.user = JSON.parse(testUser);
    } else {
      req.user = { userId: 'user-1', email: 'author@test.com', role: 'AUTHOR' };
    }
    next();
  },
  requireRole: (...roles: string[]) => (req: any, res: any, next: any) => {
    if (!req.user) {
      return res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
      });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'Insufficient permissions' },
      });
    }
    next();
  },
  // Used by GET /:id/image to authorize CMS previews of non-approved photos
  verifyToken: (token: string) =>
    token === 'cms-token'
      ? { userId: 'cms-1', email: 'editor@test.com', role: 'EDITOR' }
      : null,
  AuthenticatedRequest: {},
}));

// Mock public-site user auth (used by POST /submit and image owner checks)
vi.mock('../lib/frontendUserAuth', () => ({
  resolveFrontendUser: async (req: any) =>
    req.headers.authorization === 'Bearer owner-token'
      ? { id: 'fu-1', name: 'Owner', email: 'author@test.com', phone: null, address: null, avatarUrl: null }
      : null,
  requireFrontendUser: (req: any, res: any, next: any) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Login is required to perform this action' },
      });
    }
    if (authHeader === 'Bearer invalid-token') {
      return res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token' },
      });
    }
    req.frontendUser = {
      id: 'fu-1',
      name: 'Signed-in Test User',
      email: 'author@test.com',
      phone: null,
      address: null,
      avatarUrl: null,
    };
    next();
  },
}));

// ─── Test App Setup ──────────────────────────────────────────────────────────

import obituariesRouter from './obituaries';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/obituaries', obituariesRouter);
  return app;
}

// ─── Fixtures ────────────────────────────────────────────────────────────────

const now = new Date();

const sampleObituary = {
  id: 'obit-1',
  name: 'திரு. முருகன்',
  content: 'அன்னாரின் இழப்பு ஈடு செய்ய முடியாதது.',
  sourceUrl: null,
  publishedAt: now,
  createdAt: now,
};

const sampleObituary2 = {
  id: 'obit-2',
  name: 'திருமதி. லட்சுமி',
  content: 'அமைதியாக இறைவனடி சேர்ந்தார்.',
  sourceUrl: null,
  publishedAt: now,
  createdAt: now,
};

const editorUser = JSON.stringify({ userId: 'user-2', email: 'editor@test.com', role: 'EDITOR' });
const adminUser = JSON.stringify({ userId: 'user-3', email: 'admin@test.com', role: 'ADMIN' });
const authorUser = JSON.stringify({
  userId: 'user-1',
  email: 'author@test.com',
  name: 'Signed-in Test User',
  role: 'AUTHOR',
});

// ─── Tests ───────────────────────────────────────────────────────────────────

// Upload routes now verify the real image bytes (sharp), so fixtures must be
// genuine images — a text buffer is correctly rejected with 400.
let pngBytes: Buffer;
let jpegBytes: Buffer;

beforeAll(async () => {
  const base = sharp({
    create: { width: 4, height: 4, channels: 3, background: { r: 200, g: 30, b: 30 } },
  });
  pngBytes = await base.clone().png().toBuffer();
  jpegBytes = await base.clone().jpeg().toBuffer();
});

beforeEach(() => {
  vi.clearAllMocks();
  mockInvalidateByTags.mockResolvedValue(undefined);
  mockObituaryFindUnique.mockResolvedValue(null);
});

// ─── GET / — List obituaries ─────────────────────────────────────────────────

describe('GET /api/obituaries', () => {
  it('returns paginated obituary list', async () => {
    mockObituaryFindMany.mockResolvedValue([sampleObituary, sampleObituary2]);
    mockObituaryCount.mockResolvedValue(2);

    const app = createApp();
    const res = await request(app).get('/api/obituaries');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.total).toBe(2);
    expect(res.body.page).toBe(1);
    expect(res.body.data[0].name).toBe('திரு. முருகன்');
    expect(mockObituaryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'APPROVED' } }),
    );
  });

  it('lets Admins filter submissions by review status', async () => {
    mockObituaryFindMany.mockResolvedValue([]);
    mockObituaryCount.mockResolvedValue(0);

    const app = createApp();
    const res = await request(app)
      .get('/api/obituaries?status=PENDING')
      .set('Authorization', 'Bearer test')
      .set('x-test-user', adminUser);

    expect(res.status).toBe(200);
    expect(mockObituaryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'PENDING' } }),
    );
  });

  it('lets reviewers list only obituaries submitted by frontend users', async () => {
    mockObituaryFindMany.mockResolvedValue([]);
    mockObituaryCount.mockResolvedValue(0);

    const app = createApp();
    const res = await request(app)
      .get('/api/obituaries?source=frontend&status=PENDING')
      .set('Authorization', 'Bearer test')
      .set('x-test-user', adminUser);

    expect(res.status).toBe(200);
    expect(mockObituaryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'PENDING',
          AND: [{
            OR: [
              { frontendUserId: { not: null } },
              { createdById: null, submitterEmail: { not: null } },
            ],
          }],
        },
      }),
    );
    expect(mockObituaryCount).toHaveBeenCalledWith({
      where: {
        status: 'PENDING',
        AND: [{
          OR: [
            { frontendUserId: { not: null } },
            { createdById: null, submitterEmail: { not: null } },
          ],
        }],
      },
    });
  });

  it('does not expose pending submissions to Authors', async () => {
    mockObituaryFindMany.mockResolvedValue([]);
    mockObituaryCount.mockResolvedValue(0);

    const app = createApp();
    const res = await request(app)
      .get('/api/obituaries?status=PENDING')
      .set('Authorization', 'Bearer test')
      .set('x-test-user', authorUser);

    expect(res.status).toBe(200);
    expect(mockObituaryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'APPROVED' } }),
    );
  });

  it('does not expose frontend submission filters to users without review permission', async () => {
    mockObituaryFindMany.mockResolvedValue([]);
    mockObituaryCount.mockResolvedValue(0);

    const app = createApp();
    const res = await request(app)
      .get('/api/obituaries?source=frontend&status=PENDING')
      .set('Authorization', 'Bearer test')
      .set('x-test-user', authorUser);

    expect(res.status).toBe(200);
    expect(mockObituaryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'APPROVED' } }),
    );
  });

  it('orders results by date of death descending with undated entries last', async () => {
    mockObituaryFindMany.mockResolvedValue([]);
    mockObituaryCount.mockResolvedValue(0);

    const app = createApp();
    await request(app).get('/api/obituaries');

    expect(mockObituaryFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          { dateOfDeath: { sort: 'desc', nulls: 'last' } },
          { publishedAt: 'desc' },
        ],
      }),
    );
  });

  it('returns only public fields to unauthenticated callers', async () => {
    mockObituaryFindMany.mockResolvedValue([]);
    mockObituaryCount.mockResolvedValue(0);

    const app = createApp();
    await request(app).get('/api/obituaries');

    const select = mockObituaryFindMany.mock.calls[0][0].select;
    expect(select).toMatchObject({
      id: true, name: true, slug: true, content: true,
      imageUrl: true, imageMimeType: true, publishedAt: true, createdAt: true,
      otherNames: true, dateOfBirth: true, dateOfDeath: true,
      placeOfBirth: true, lastResidentialAddress: true,
    });
    for (const privateField of [
      'sourceUrl', 'status', 'submitterName', 'submitterEmail',
      'firstName', 'middleName', 'surname', 'fatherName', 'motherName',
      'maritalStatus', 'spouseName', 'brothersNames', 'sistersNames',
      'fatherInLawName', 'motherInLawName', 'sonsNames', 'daughtersNames',
      'sonsInLawNames', 'daughtersInLawNames', 'grandchildrenNames',
      'occupations', 'hobbiesInterests', 'communityActivities',
      'otherDetails', 'lifeStory', 'createdBy', 'reviewedBy',
    ]) {
      expect(select[privateField]).toBeUndefined();
    }
  });

  it('returns full fields to CMS staff with obituaries access', async () => {
    mockObituaryFindMany.mockResolvedValue([]);
    mockObituaryCount.mockResolvedValue(0);

    const app = createApp();
    await request(app)
      .get('/api/obituaries')
      .set('Authorization', 'Bearer test')
      .set('x-test-user', adminUser);

    const select = mockObituaryFindMany.mock.calls[0][0].select;
    expect(select.fatherName).toBe(true);
    expect(select.lifeStory).toBe(true);
    expect(select.submitterEmail).toBe(true);
    expect(select.createdBy).toBeDefined();
  });
});

describe('GET /api/obituaries/slug/:slug', () => {
  it('returns only public fields for approved obituaries', async () => {
    mockObituaryFindFirst.mockResolvedValue({ ...sampleObituary, slug: 'murugan' });

    const app = createApp();
    const res = await request(app).get('/api/obituaries/slug/murugan');

    expect(res.status).toBe(200);
    expect(mockObituaryFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { slug: 'murugan', status: 'APPROVED' },
      }),
    );
    const select = mockObituaryFindFirst.mock.calls[0][0].select;
    expect(select.content).toBe(true);
    expect(select.dateOfDeath).toBe(true);
    expect(select.fatherName).toBeUndefined();
    expect(select.lifeStory).toBeUndefined();
    expect(select.submitterEmail).toBeUndefined();
    expect(select.status).toBeUndefined();
  });

  it('returns 404 when the obituary is not approved or missing', async () => {
    mockObituaryFindFirst.mockResolvedValue(null);

    const app = createApp();
    const res = await request(app).get('/api/obituaries/slug/missing');

    expect(res.status).toBe(404);
  });
});

describe('POST /api/obituaries/submit', () => {
  it('requires login (401 without a user token)', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries/submit')
      .field('firstName', 'Test Person')
      .field('dateOfDeath', '2020-01-01');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    expect(mockObituaryCreate).not.toHaveBeenCalled();
  });

  it('stores the submitted photo and keeps the obituary pending review', async () => {
    mockObituaryCreate.mockResolvedValue({
      ...sampleObituary,
      status: 'PENDING',
    });

    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries/submit')
      .set('Authorization', 'Bearer user-token')
      .field('firstName', 'Test Person')
      .field('dateOfDeath', '2020-01-01')
      .field('lifeStory', 'A life story')
      .field('submitterName', 'Forged Name')
      .field('submitterEmail', 'forged@example.com')
      .attach('photo', pngBytes, 'portrait.png');

    expect(res.status).toBe(201);
    expect(res.body.obituary.status).toBe('PENDING');
    expect(mockObituaryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'PENDING',
          submitterName: 'Signed-in Test User',
          submitterEmail: 'author@test.com',
          firstName: 'Test Person',
          lifeStory: 'A life story',
          imageMimeType: 'image/png',
          imageData: expect.any(Uint8Array),
        }),
      }),
    );
  });

  it('uses the verified signed-in user and ignores submitted identity fields', async () => {
    mockObituaryCreate.mockResolvedValue({
      ...sampleObituary,
      status: 'PENDING',
    });

    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries/submit')
      .set('Authorization', 'Bearer test-token')
      .field('firstName', 'Test Person')
      .field('dateOfDeath', '2020-01-01')
      .field('submitterName', 'Forged Name')
      .field('submitterEmail', 'forged@example.com');

    expect(res.status).toBe(201);
    expect(mockObituaryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          submitterName: 'Signed-in Test User',
          submitterEmail: 'author@test.com',
        }),
      }),
    );
  });

  it('rejects an invalid supplied token', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries/submit')
      .set('Authorization', 'Bearer invalid-token')
      .field('firstName', 'Test Person')
      .field('dateOfDeath', '2020-01-01');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    expect(mockObituaryCreate).not.toHaveBeenCalled();
  });
});

// ─── POST / — Create obituary ────────────────────────────────────────────────

describe('POST /api/obituaries', () => {
  const validBody = { name: 'புதிய நினைவஞ்சலி', content: 'நினைவஞ்சலி உள்ளடக்கம்' };

  it('requires authentication (401 without token)', async () => {
    const app = createApp();
    const res = await request(app).post('/api/obituaries').send(validBody);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('allows Author role to create obituary', async () => {
    mockObituaryCreate.mockResolvedValue(sampleObituary);

    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', authorUser)
      .field('name', validBody.name)
      .field('content', validBody.content);

    expect(res.status).toBe(201);
    expect(mockObituaryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PENDING' }),
      }),
    );
  });

  it('allows Editor role to create obituary', async () => {
    mockObituaryCreate.mockResolvedValue(sampleObituary);

    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', validBody.name)
      .field('content', validBody.content);

    expect(res.status).toBe(201);
  });

  it('allows Admin role to create obituary', async () => {
    mockObituaryCreate.mockResolvedValue(sampleObituary);

    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', adminUser)
      .field('name', validBody.name)
      .field('content', validBody.content);

    expect(res.status).toBe(201);
  });

  it('validates request body (400 on missing name)', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('content', 'some content');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('stores image-library URLs on admin-created obituaries', async () => {
    mockObituaryCreate.mockResolvedValue(sampleObituary);
    const imageUrl = 'https://media.example.com/obituary.jpg';

    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test')
      .set('x-test-user', editorUser)
      .field('name', validBody.name)
      .field('content', validBody.content)
      .field('imageUrl', imageUrl);

    expect(res.status).toBe(201);
    expect(mockObituaryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ imageUrl }),
      }),
    );
  });

  it('validates request body (400 on missing content)', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', 'Test Name');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects dates of death in the future', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', validBody.name)
      .field('content', validBody.content)
      .field('dateOfDeath', '2999-01-01');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(mockObituaryCreate).not.toHaveBeenCalled();
  });

  it('creates obituary with image upload', async () => {
    mockObituaryCreate.mockResolvedValue(sampleObituary);

    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', validBody.name)
      .field('content', validBody.content)
      .attach('image', jpegBytes, 'photo.jpg');

    expect(res.status).toBe(201);
    expect(mockObituaryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: validBody.name,
          content: validBody.content,
          imageData: expect.any(Uint8Array),
        }),
      }),
    );
  });

  it('persists full obituary details and an uploaded image for dashboard creation', async () => {
    mockObituaryCreate.mockResolvedValue(sampleObituary);
    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', 'First Middle Last')
      .field('content', 'Admin-written publication content')
      .field('firstName', 'First')
      .field('middleName', 'Middle')
      .field('surname', 'Last')
      .field('dateOfDeath', '2020-01-01')
      .field('lifeStory', 'Life story submitted with the details')
      .attach('image', pngBytes, 'portrait.png');

    expect(res.status).toBe(201);
    expect(mockObituaryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'First Middle Last',
          content: 'Admin-written publication content',
          firstName: 'First',
          middleName: 'Middle',
          surname: 'Last',
          dateOfDeath: new Date('2020-01-01'),
          lifeStory: 'Life story submitted with the details',
          imageMimeType: 'image/png',
          imageData: expect.any(Uint8Array),
        }),
      }),
    );
  });

  it('creates obituary with optional publishedAt', async () => {
    mockObituaryCreate.mockResolvedValue(sampleObituary);
    const publishedAt = '2025-01-15T10:00:00.000Z';

    const app = createApp();
    const res = await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', validBody.name)
      .field('content', validBody.content)
      .field('publishedAt', publishedAt);

    expect(res.status).toBe(201);
    expect(mockObituaryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          publishedAt: new Date(publishedAt),
        }),
      }),
    );
  });

  it('invalidates obituary cache on create', async () => {
    mockObituaryCreate.mockResolvedValue(sampleObituary);

    const app = createApp();
    await request(app)
      .post('/api/obituaries')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', validBody.name)
      .field('content', validBody.content);

    expect(mockInvalidateByTags).toHaveBeenCalledWith(['obituaries', 'search']);
  });
});

// ─── PUT /:id — Update obituary ──────────────────────────────────────────────

describe('PUT /api/obituaries/:id', () => {
  it('requires authentication (401 without token)', async () => {
    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .field('name', 'Updated Name');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('allows Author role to update obituary', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    mockObituaryUpdate.mockResolvedValue({ ...sampleObituary, name: 'Updated' });

    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', authorUser)
      .field('name', 'Updated');

    expect(res.status).toBe(200);
  });

  it('returns 404 when obituary does not exist', async () => {
    mockObituaryFindUnique.mockResolvedValue(null);

    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/nonexistent')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', 'Updated');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('prevents Authors from approving or rejecting submissions', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test')
      .set('x-test-user', authorUser)
      .send({ status: 'APPROVED' });

    expect(res.status).toBe(403);
    expect(mockObituaryUpdate).not.toHaveBeenCalled();
  });

  it('publishes the obituary at approval time', async () => {
    mockObituaryFindUnique.mockResolvedValue({ ...sampleObituary, status: 'PENDING' });
    mockObituaryUpdate.mockResolvedValue({ ...sampleObituary, status: 'APPROVED' });

    const app = createApp();
    const beforeApproval = Date.now();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test')
      .set('x-test-user', adminUser)
      .send({ status: 'APPROVED' });

    expect(res.status).toBe(200);
    const updateData = mockObituaryUpdate.mock.calls[0][0].data;
    expect(updateData.status).toBe('APPROVED');
    expect(updateData.publishedAt.getTime()).toBeGreaterThanOrEqual(beforeApproval);
  });

  it('updates obituary name and content', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    const updated = { ...sampleObituary, name: 'Updated Name', content: 'Updated content' };
    mockObituaryUpdate.mockResolvedValue(updated);

    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', 'Updated Name')
      .field('content', 'Updated content');

    expect(res.status).toBe(200);
    expect(mockObituaryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'obit-1' },
        data: expect.objectContaining({
          name: 'Updated Name',
          content: 'Updated content',
        }),
      }),
    );
  });

  it('saves editorial content and complete submission details before approval', async () => {
    mockObituaryFindUnique.mockResolvedValue({ ...sampleObituary, status: 'PENDING' });
    mockObituaryUpdate.mockResolvedValue({ ...sampleObituary, status: 'APPROVED' });

    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', adminUser)
      .field('name', 'First Last')
      .field('content', 'Approved publication content')
      .field('firstName', 'First')
      .field('surname', 'Last')
      .field('dateOfDeath', '2020-01-01')
      .field('lifeStory', 'Original submitted story')
      .field('status', 'APPROVED');

    expect(res.status).toBe(200);
    expect(mockObituaryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'First Last',
          content: 'Approved publication content',
          firstName: 'First',
          surname: 'Last',
          dateOfDeath: new Date('2020-01-01'),
          lifeStory: 'Original submitted story',
          status: 'APPROVED',
        }),
      }),
    );
  });

  it('updates obituary with new image', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    mockObituaryUpdate.mockResolvedValue(sampleObituary);

    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', 'Updated')
      .attach('image', jpegBytes, 'new-photo.jpg');

    expect(res.status).toBe(200);
    expect(mockObituaryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          imageData: expect.any(Uint8Array),
        }),
      }),
    );
  });

  it('updates obituary publishedAt', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    mockObituaryUpdate.mockResolvedValue(sampleObituary);
    const publishedAt = '2025-06-01T12:00:00.000Z';

    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('publishedAt', publishedAt);

    expect(res.status).toBe(200);
    expect(mockObituaryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          publishedAt: new Date(publishedAt),
        }),
      }),
    );
  });

  it('updates submitter and source fields', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    mockObituaryUpdate.mockResolvedValue(sampleObituary);

    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('submitterName', 'K. Subramaniam')
      .field('submitterEmail', 'k.sub@example.com')
      .field('sourceUrl', 'https://example.com/notice');

    expect(res.status).toBe(200);
    expect(mockObituaryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          submitterName: 'K. Subramaniam',
          submitterEmail: 'k.sub@example.com',
          sourceUrl: 'https://example.com/notice',
        }),
      }),
    );
  });

  it('clears submitter and source fields when sent empty', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    mockObituaryUpdate.mockResolvedValue(sampleObituary);

    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('submitterName', '')
      .field('submitterEmail', '')
      .field('sourceUrl', '');

    expect(res.status).toBe(200);
    expect(mockObituaryUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          submitterName: null,
          submitterEmail: null,
          sourceUrl: null,
        }),
      }),
    );
  });

  it('rejects an invalid source URL', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);

    const app = createApp();
    const res = await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('sourceUrl', 'not-a-url');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(mockObituaryUpdate).not.toHaveBeenCalled();
  });

  it('invalidates obituary cache on update', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    mockObituaryUpdate.mockResolvedValue(sampleObituary);

    const app = createApp();
    await request(app)
      .put('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser)
      .field('name', 'Updated');

    expect(mockInvalidateByTags).toHaveBeenCalledWith(['obituaries', 'search', 'obituary:obit-1']);
  });
});

// ─── DELETE /:id — Delete obituary ───────────────────────────────────────────

describe('DELETE /api/obituaries/:id', () => {
  it('requires authentication (401 without token)', async () => {
    const app = createApp();
    const res = await request(app).delete('/api/obituaries/obit-1');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('requires Editor+ role (403 for Author)', async () => {
    const app = createApp();
    const res = await request(app)
      .delete('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', authorUser);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('returns 404 when obituary does not exist', async () => {
    mockObituaryFindUnique.mockResolvedValue(null);

    const app = createApp();
    const res = await request(app)
      .delete('/api/obituaries/nonexistent')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('deletes obituary with Editor role', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    mockObituaryDelete.mockResolvedValue(sampleObituary);

    const app = createApp();
    const res = await request(app)
      .delete('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Obituary deleted');
    expect(mockObituaryDelete).toHaveBeenCalledWith({ where: { id: 'obit-1' } });
  });

  it('deletes obituary with Admin role', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    mockObituaryDelete.mockResolvedValue(sampleObituary);

    const app = createApp();
    const res = await request(app)
      .delete('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', adminUser);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Obituary deleted');
  });

  it('invalidates obituary cache on delete', async () => {
    mockObituaryFindUnique.mockResolvedValue(sampleObituary);
    mockObituaryDelete.mockResolvedValue(sampleObituary);

    const app = createApp();
    await request(app)
      .delete('/api/obituaries/obit-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(mockInvalidateByTags).toHaveBeenCalledWith(['obituaries', 'search', 'obituary:obit-1']);
  });
});

// ─── GET /:id/image — visibility rules ───────────────────────────────────────

describe('GET /api/obituaries/:id/image', () => {
  const imageBytes = Buffer.from('fake-image-data');
  const baseObituary = {
    imageData: imageBytes,
    imageMimeType: 'image/png',
    status: 'APPROVED',
    frontendUserId: 'fu-1',
    submitterEmail: 'author@test.com',
  };

  it('serves the image for an APPROVED obituary without auth', async () => {
    mockObituaryFindUnique.mockResolvedValue(baseObituary);

    const app = createApp();
    const res = await request(app).get('/api/obituaries/obit-1/image');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
  });

  it('returns 404 for a PENDING obituary to anonymous callers', async () => {
    mockObituaryFindUnique.mockResolvedValue({ ...baseObituary, status: 'PENDING' });

    const app = createApp();
    const res = await request(app).get('/api/obituaries/obit-1/image');

    expect(res.status).toBe(404);
  });

  it('serves a PENDING obituary image to its owner', async () => {
    mockObituaryFindUnique.mockResolvedValue({ ...baseObituary, status: 'PENDING' });

    const app = createApp();
    const res = await request(app)
      .get('/api/obituaries/obit-1/image')
      .set('Authorization', 'Bearer owner-token');

    expect(res.status).toBe(200);
  });

  it('serves a PENDING obituary image to CMS staff', async () => {
    mockObituaryFindUnique.mockResolvedValue({ ...baseObituary, status: 'PENDING' });

    const app = createApp();
    const res = await request(app)
      .get('/api/obituaries/obit-1/image')
      .set('Authorization', 'Bearer cms-token');

    expect(res.status).toBe(200);
  });

  it('returns 404 for a PENDING obituary to unrelated users', async () => {
    mockObituaryFindUnique.mockResolvedValue({ ...baseObituary, status: 'REJECTED' });

    const app = createApp();
    const res = await request(app)
      .get('/api/obituaries/obit-1/image')
      .set('Authorization', 'Bearer stranger-token');

    expect(res.status).toBe(404);
  });
});

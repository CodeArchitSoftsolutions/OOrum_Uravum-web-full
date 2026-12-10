import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// ─── Mocks ───────────────────────────────────────────────────────────────────

const mockObituaryFindFirst = vi.fn();
const mockObituaryFindUnique = vi.fn();
const mockTributeCreate = vi.fn();
const mockTributeFindMany = vi.fn();
const mockTributeCount = vi.fn();
const mockTributeFindUnique = vi.fn();
const mockTributeUpdate = vi.fn();
const mockTributeDelete = vi.fn();

vi.mock('../lib/prisma', () => ({
  prisma: {
    obituary: {
      findFirst: (...args: any[]) => mockObituaryFindFirst(...args),
      findUnique: (...args: any[]) => mockObituaryFindUnique(...args),
    },
    obituaryTribute: {
      create: (...args: any[]) => mockTributeCreate(...args),
      findMany: (...args: any[]) => mockTributeFindMany(...args),
      count: (...args: any[]) => mockTributeCount(...args),
      findUnique: (...args: any[]) => mockTributeFindUnique(...args),
      update: (...args: any[]) => mockTributeUpdate(...args),
      delete: (...args: any[]) => mockTributeDelete(...args),
    },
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
    req.user = testUser ? JSON.parse(testUser) : { userId: 'user-1', email: 'editor@test.com', role: 'EDITOR' };
    next();
  },
}));

vi.mock('../lib/frontendUserAuth', () => ({
  requireFrontendUser: (req: any, res: any, next: any) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Login is required to perform this action' },
      });
    }
    req.frontendUser = {
      id: 'fu-1',
      name: 'Site Visitor',
      email: 'visitor@example.com',
      phone: null,
      address: null,
      avatarUrl: null,
    };
    next();
  },
}));

vi.mock('../lib/notify', () => ({ createAdminNotification: vi.fn() }));
vi.mock('../lib/audit', () => ({ audit: vi.fn() }));

// ─── Test App Setup ──────────────────────────────────────────────────────────

import tributesRouter from './tributes';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/tributes', tributesRouter);
  return app;
}

// ─── Fixtures ────────────────────────────────────────────────────────────────

const now = new Date();
const editorUser = JSON.stringify({ userId: 'user-1', email: 'editor@test.com', role: 'EDITOR' });
const authorUser = JSON.stringify({ userId: 'user-2', email: 'author@test.com', role: 'AUTHOR' });

const sampleTribute = {
  id: 'trb-1',
  obituaryId: 'obit-1',
  frontendUserId: 'fu-1',
  displayName: 'Site Visitor',
  content: 'Rest in peace',
  sticker: '🕯️',
  status: 'PENDING',
  createdAt: now,
};

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── POST / — Submit tribute (requires login) ────────────────────────────────

describe('POST /api/tributes', () => {
  const validBody = { obituaryId: 'obit-1', content: 'Rest in peace', sticker: '🕯️' };
  const auth = (r: request.Test) => r.set('Authorization', 'Bearer user-token');

  it('publishes a clean tribute immediately with the signed-in identity', async () => {
    mockObituaryFindFirst.mockResolvedValue({ id: 'obit-1' });
    mockTributeCreate.mockResolvedValue({
      id: 'trb-1',
      displayName: 'Site Visitor',
      content: 'Rest in peace',
      sticker: '🕯️',
      createdAt: now,
      status: 'APPROVED',
    });

    const app = createApp();
    const res = await auth(request(app).post('/api/tributes')).send(validBody);

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('APPROVED');
    expect(res.body.displayName).toBe('Site Visitor');
    expect(mockObituaryFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'obit-1', status: 'APPROVED' } }),
    );
    expect(mockTributeCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'APPROVED',
          displayName: 'Site Visitor',
          frontendUserId: 'fu-1',
          obituaryId: 'obit-1',
        }),
      }),
    );
  });

  it('allows a sticker-only tribute', async () => {
    mockObituaryFindFirst.mockResolvedValue({ id: 'obit-1' });
    mockTributeCreate.mockResolvedValue({ id: 'trb-1', status: 'APPROVED' });

    const app = createApp();
    const res = await auth(request(app).post('/api/tributes'))
      .send({ obituaryId: 'obit-1', sticker: '🌹' });

    expect(res.status).toBe(201);
  });

  it('rejects a tribute with neither message nor sticker', async () => {
    const app = createApp();
    const res = await auth(request(app).post('/api/tributes'))
      .send({ obituaryId: 'obit-1' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(mockTributeCreate).not.toHaveBeenCalled();
  });

  it('rejects a non-whitelisted sticker', async () => {
    const app = createApp();
    const res = await auth(request(app).post('/api/tributes'))
      .send({ obituaryId: 'obit-1', sticker: '💣' });

    expect(res.status).toBe(400);
    expect(mockTributeCreate).not.toHaveBeenCalled();
  });

  it('returns 404 when the obituary is not APPROVED', async () => {
    mockObituaryFindFirst.mockResolvedValue(null);

    const app = createApp();
    const res = await auth(request(app).post('/api/tributes')).send(validBody);

    expect(res.status).toBe(404);
    expect(mockTributeCreate).not.toHaveBeenCalled();
  });

  it('flags tribute containing prohibited keywords', async () => {
    mockObituaryFindFirst.mockResolvedValue({ id: 'obit-1' });
    mockTributeCreate.mockResolvedValue({ id: 'trb-1', status: 'FLAGGED' });

    const app = createApp();
    const res = await auth(request(app).post('/api/tributes'))
      .send({ ...validBody, content: 'This is spam' });

    expect(res.status).toBe(201);
    expect(mockTributeCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'FLAGGED' }),
      }),
    );
  });

  it('returns 401 without a user token', async () => {
    const app = createApp();
    const res = await request(app).post('/api/tributes').send(validBody);

    expect(res.status).toBe(401);
    expect(mockTributeCreate).not.toHaveBeenCalled();
  });
});

// ─── GET /obituary/:obituaryId — Approved tributes, paginated ────────────────

describe('GET /api/tributes/obituary/:obituaryId', () => {
  it('returns only APPROVED tributes for an approved obituary', async () => {
    mockObituaryFindFirst.mockResolvedValue({ id: 'obit-1' });
    // Prisma applies publicTributeSelect — the mock returns only those fields
    mockTributeFindMany.mockResolvedValue([{
      id: 'trb-1', displayName: 'Site Visitor', content: 'Rest in peace',
      sticker: '🕯️', createdAt: now,
    }]);
    mockTributeCount.mockResolvedValue(1);

    const app = createApp();
    const res = await request(app).get('/api/tributes/obituary/obit-1');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('data');
    expect(res.body).toHaveProperty('total', 1);
    expect(res.body).toHaveProperty('totalPages', 1);
    expect(mockTributeFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { obituaryId: 'obit-1', status: 'APPROVED' },
        orderBy: { createdAt: 'desc' },
      }),
    );
    // Public payload must not leak status/frontendUserId
    expect(res.body.data[0]).not.toHaveProperty('status');
    expect(res.body.data[0]).not.toHaveProperty('frontendUserId');
  });

  it('returns 404 for a non-approved obituary', async () => {
    mockObituaryFindFirst.mockResolvedValue(null);

    const app = createApp();
    const res = await request(app).get('/api/tributes/obituary/obit-1');

    expect(res.status).toBe(404);
  });
});

// ─── GET /admin — CMS moderation list ────────────────────────────────────────

describe('GET /api/tributes/admin', () => {
  const tributeWithRelations = {
    ...sampleTribute,
    obituary: { id: 'obit-1', name: 'Test Obituary', slug: 'test-obituary', status: 'APPROVED' },
    frontendUser: { id: 'fu-1', name: 'Site Visitor', email: 'visitor@example.com' },
  };

  it('returns paginated tributes with obituary context for Editor', async () => {
    mockTributeFindMany.mockResolvedValue([tributeWithRelations]);
    mockTributeCount.mockResolvedValue(1);

    const app = createApp();
    const res = await request(app)
      .get('/api/tributes/admin')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(res.status).toBe(200);
    expect(res.body.data[0].obituary.name).toBe('Test Obituary');
    expect(res.body.data[0].frontendUser.email).toBe('visitor@example.com');
  });

  it('filters by obituaryId and status', async () => {
    mockTributeFindMany.mockResolvedValue([]);
    mockTributeCount.mockResolvedValue(0);

    const app = createApp();
    const res = await request(app)
      .get('/api/tributes/admin?obituaryId=obit-1&status=PENDING')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(res.status).toBe(200);
    expect(mockTributeFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { obituaryId: 'obit-1', status: 'PENDING' },
      }),
    );
  });

  it('ignores invalid status values', async () => {
    mockTributeFindMany.mockResolvedValue([]);
    mockTributeCount.mockResolvedValue(0);

    const app = createApp();
    const res = await request(app)
      .get('/api/tributes/admin?status=INVALID')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(res.status).toBe(200);
    expect(mockTributeFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });

  it('returns 401 without auth', async () => {
    const app = createApp();
    const res = await request(app).get('/api/tributes/admin');

    expect(res.status).toBe(401);
  });
});

// ─── PUT /:id/approve & /:id/reject ──────────────────────────────────────────

describe('PUT /api/tributes/:id/approve', () => {
  it('approves a tribute for Editor', async () => {
    mockTributeFindUnique.mockResolvedValue(sampleTribute);
    mockTributeUpdate.mockResolvedValue({ ...sampleTribute, status: 'APPROVED' });

    const app = createApp();
    const res = await request(app)
      .put('/api/tributes/trb-1/approve')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(res.status).toBe(200);
    expect(mockTributeUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'APPROVED' } }),
    );
  });

  it('returns 404 for non-existent tribute', async () => {
    mockTributeFindUnique.mockResolvedValue(null);

    const app = createApp();
    const res = await request(app)
      .put('/api/tributes/nope/approve')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(res.status).toBe(404);
  });
});

describe('PUT /api/tributes/:id/reject', () => {
  it('rejects a tribute for Editor', async () => {
    mockTributeFindUnique.mockResolvedValue(sampleTribute);
    mockTributeUpdate.mockResolvedValue({ ...sampleTribute, status: 'REJECTED' });

    const app = createApp();
    const res = await request(app)
      .put('/api/tributes/trb-1/reject')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(res.status).toBe(200);
    expect(mockTributeUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'REJECTED' } }),
    );
  });
});

// ─── DELETE /:id ──────────────────────────────────────────────────────────────

describe('DELETE /api/tributes/:id', () => {
  it('deletes a tribute for Editor', async () => {
    mockTributeFindUnique.mockResolvedValue(sampleTribute);
    mockTributeDelete.mockResolvedValue(sampleTribute);

    const app = createApp();
    const res = await request(app)
      .delete('/api/tributes/trb-1')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(res.status).toBe(200);
    expect(mockTributeDelete).toHaveBeenCalledWith({ where: { id: 'trb-1' } });
  });

  it('returns 404 for non-existent tribute', async () => {
    mockTributeFindUnique.mockResolvedValue(null);

    const app = createApp();
    const res = await request(app)
      .delete('/api/tributes/nope')
      .set('Authorization', 'Bearer test-token')
      .set('x-test-user', editorUser);

    expect(res.status).toBe(404);
  });
});

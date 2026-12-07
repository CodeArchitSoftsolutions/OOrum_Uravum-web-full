import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const mockFindMany = vi.fn();
const mockUpsert = vi.fn();
const mockTransaction = vi.fn();

vi.mock('../lib/prisma', () => ({
  prisma: {
    siteSetting: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
      upsert: (...args: unknown[]) => mockUpsert(...args),
    },
    $transaction: (...args: unknown[]) => mockTransaction(...args),
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
  },
}));

const mockGetCached = vi.fn();
const mockSetCached = vi.fn();
const mockInvalidateByPattern = vi.fn();

vi.mock('../lib/cache', () => ({
  getCached: (...args: unknown[]) => mockGetCached(...args),
  setCached: (...args: unknown[]) => mockSetCached(...args),
  invalidateByPattern: (...args: unknown[]) => mockInvalidateByPattern(...args),
  SETTINGS_TTL: 300,
}));

vi.mock('../lib/auth', () => ({
  requireAuth: (req: { user?: unknown; headers?: Record<string, string> }, _res: unknown, next: () => void) => {
    const testUser = req.headers?.['x-test-user'];
    req.user = testUser
      ? JSON.parse(testUser)
      : { userId: 'test-admin', email: 'admin@test', role: 'ADMIN' };
    next();
  },
}));

const mockRevalidateFrontend = vi.fn();

vi.mock('../lib/revalidate', () => ({
  revalidateFrontend: (...args: unknown[]) => mockRevalidateFrontend(...args),
}));

import settingsRouter from './settings';
import { invalidatePermissions } from '../lib/permissions';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/settings', settingsRouter);
  return app;
}

describe('settings routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCached.mockResolvedValue(null);
    mockSetCached.mockResolvedValue(undefined);
    mockInvalidateByPattern.mockResolvedValue(undefined);
    mockRevalidateFrontend.mockResolvedValue(undefined);
    mockUpsert.mockImplementation(({ where, update }) => Promise.resolve({
      key: where.key,
      value: update.value,
    }));
    mockTransaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
  });

  it('exposes the public analytics measurement ID without exposing unrelated secrets', async () => {
    const rows = [
      { key: 'analyticsId', value: 'G-ABCDEF1234' },
      { key: 'jwtSecret', value: 'never-public' },
    ];
    mockFindMany.mockImplementation((args: { where?: { key?: { in?: string[] } } }) => (
      Promise.resolve(rows.filter((row) => args.where?.key?.in?.includes(row.key)))
    ));

    const response = await request(createApp()).get('/api/settings/public');

    expect(response.status).toBe(200);
    expect(response.body.analyticsId).toBe('G-ABCDEF1234');
    expect(response.body.jwtSecret).toBeUndefined();
  });

  it('saves a settings draft in one transaction and revalidates the frontend', async () => {
    mockFindMany.mockResolvedValue([
      { key: 'siteTitle', value: 'Updated site' },
      { key: 'themeColors', value: '{"primaryDark":"#285430"}' },
    ]);

    const response = await request(createApp())
      .put('/api/settings')
      .send({
        settings: {
          siteTitle: 'Updated site',
          themeColors: '{"primaryDark":"#285430"}',
        },
      });

    expect(response.status).toBe(200);
    expect(mockTransaction).toHaveBeenCalledOnce();
    expect(mockTransaction.mock.calls[0][0]).toHaveLength(2);
    expect(mockInvalidateByPattern).toHaveBeenCalledWith('settings:*');
    expect(mockRevalidateFrontend).toHaveBeenCalledOnce();
  });
});

// ─── Sensitive-key protection ────────────────────────────────────────────────
// Credential-looking keys are ADMIN-only for read and write, even when the
// caller's role has settings page access.

const EDITOR_WITH_SETTINGS = JSON.stringify({
  userId: 'ed-1', email: 'ed@test', role: 'EDITOR',
});
const MATRIX_EDITOR_SETTINGS = JSON.stringify({
  EDITOR: {
    settings: { access: true, actions: ['view', 'create', 'edit', 'delete', 'publish'] },
  },
});

// mockFindMany serves two consumers: the permission matrix loader
// (key in [rolePermissions, customRoles]) and the route's own queries.
function mockSettingsRows(rows: Array<{ key: string; value: string }>) {
  mockFindMany.mockImplementation((args: { where?: { key?: { in?: string[] } } }) => {
    const keys = args?.where?.key?.in;
    if (keys?.includes('rolePermissions')) {
      return Promise.resolve([{ key: 'rolePermissions', value: MATRIX_EDITOR_SETTINGS }]);
    }
    if (keys) {
      return Promise.resolve(rows.filter((row) => keys.includes(row.key)));
    }
    return Promise.resolve(rows);
  });
}

describe('sensitive settings keys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidatePermissions();
    mockGetCached.mockResolvedValue(null);
    mockSetCached.mockResolvedValue(undefined);
    mockInvalidateByPattern.mockResolvedValue(undefined);
    mockRevalidateFrontend.mockResolvedValue(undefined);
    mockUpsert.mockImplementation(({ where, update }) => Promise.resolve({
      key: where.key,
      value: update.value,
    }));
    mockTransaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
  });

  it('denies scoped read of a secret key to a non-admin with settings access', async () => {
    mockSettingsRows([
      { key: 'jwtSecret', value: 'super-secret' },
      { key: 'siteTitle', value: 'Site' },
    ]);

    const res = await request(createApp())
      .get('/api/settings?keys=jwtSecret')
      .set('x-test-user', EDITOR_WITH_SETTINGS);

    expect(res.status).toBe(403);
  });

  it('strips secret keys from the unscoped read for non-admins', async () => {
    mockSettingsRows([
      { key: 'jwtSecret', value: 'super-secret' },
      { key: 'siteTitle', value: 'Site' },
    ]);

    const res = await request(createApp())
      .get('/api/settings')
      .set('x-test-user', EDITOR_WITH_SETTINGS);

    expect(res.status).toBe(200);
    const keys = res.body.map((r: { key: string }) => r.key);
    expect(keys).toContain('siteTitle');
    expect(keys).not.toContain('jwtSecret');
  });

  it('denies writes to secret keys for non-admins', async () => {
    mockSettingsRows([{ key: 'siteTitle', value: 'Site' }]);

    const res = await request(createApp())
      .put('/api/settings')
      .set('x-test-user', EDITOR_WITH_SETTINGS)
      .send({ key: 'jwtSecret', value: 'attacker-controlled' });

    expect(res.status).toBe(403);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('still allows non-admin writes to ordinary keys', async () => {
    mockSettingsRows([{ key: 'siteTitle', value: 'Site' }]);

    const res = await request(createApp())
      .put('/api/settings')
      .set('x-test-user', EDITOR_WITH_SETTINGS)
      .send({ siteTitle: 'New Title' });

    expect(res.status).toBe(200);
    expect(mockTransaction).toHaveBeenCalledOnce();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import type { AuthenticatedRequest } from './auth';

const mockFindMany = vi.fn();

vi.mock('./prisma', () => ({
  prisma: {
    siteSetting: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
    },
  },
}));

import {
  resolvePagePermission,
  hasAction,
  hasAccess,
  getRolePermissions,
  isValidRole,
  requirePermission,
  invalidatePermissions,
} from './permissions';

function reqWith(role?: string): AuthenticatedRequest {
  return { user: role ? { userId: 'u1', email: 'u@t', role } : undefined } as AuthenticatedRequest;
}

function res(): Response & { statusCode?: number; body?: unknown } {
  const r = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) { this.statusCode = code; return this; },
    json(payload: unknown) { this.body = payload; return this; },
  };
  return r as unknown as Response & { statusCode?: number; body?: unknown };
}

describe('permissions lib', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidatePermissions();
    mockFindMany.mockResolvedValue([]);
  });

  it('ADMIN always has full access without touching the DB', async () => {
    const perm = await resolvePagePermission('ADMIN', 'settings');
    expect(perm.access).toBe(true);
    expect(perm.actions).toContain('delete');
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it('falls back to built-in defaults when no setting is stored', async () => {
    expect(await hasAccess('EDITOR', 'articles')).toBe(true);
    expect(await hasAction('EDITOR', 'articles', 'delete')).toBe(true);
    expect(await hasAccess('AUTHOR', 'categories')).toBe(false);
    expect(await hasAction('AUTHOR', 'articles', 'create')).toBe(true);
    expect(await hasAction('AUTHOR', 'articles', 'publish')).toBe(false);
    expect(await hasAccess('AUTHOR', 'users')).toBe(false);
  });

  it('stored matrix overrides defaults', async () => {
    mockFindMany.mockResolvedValue([
      {
        key: 'rolePermissions',
        value: JSON.stringify({
          AUTHOR: { articles: { access: true, actions: ['view'] } },
        }),
      },
    ]);
    // AUTHOR articles now view-only
    expect(await hasAction('AUTHOR', 'articles', 'create')).toBe(false);
    expect(await hasAccess('AUTHOR', 'articles')).toBe(true);
    // untouched pages fall back to defaults
    expect(await hasAccess('AUTHOR', 'media')).toBe(true);
    // EDITOR unaffected
    expect(await hasAccess('EDITOR', 'articles')).toBe(true);
  });

  it('unknown/custom roles deny by default', async () => {
    expect(await hasAccess('SOME_CUSTOM', 'articles')).toBe(false);
    mockFindMany.mockResolvedValue([
      {
        key: 'rolePermissions',
        value: JSON.stringify({
          SOME_CUSTOM: { articles: { access: true, actions: ['view', 'create'] } },
        }),
      },
    ]);
    invalidatePermissions();
    expect(await hasAccess('SOME_CUSTOM', 'articles')).toBe(true);
    expect(await hasAction('SOME_CUSTOM', 'articles', 'delete')).toBe(false);
    expect(await hasAccess('SOME_CUSTOM', 'users')).toBe(false);
  });

  it('handles legacy array-format stored permissions', async () => {
    mockFindMany.mockResolvedValue([
      { key: 'rolePermissions', value: JSON.stringify({ EDITOR: ['articles', 'dashboard'] }) },
    ]);
    expect(await hasAccess('EDITOR', 'articles')).toBe(true);
    expect(await hasAccess('EDITOR', 'categories')).toBe(false);
    expect(await hasAction('EDITOR', 'articles', 'delete')).toBe(true); // legacy grants all actions
  });

  it('corrupt setting JSON falls back to defaults', async () => {
    mockFindMany.mockResolvedValue([{ key: 'rolePermissions', value: '{not json' }]);
    expect(await hasAccess('EDITOR', 'articles')).toBe(true);
  });

  it('isValidRole accepts built-ins and configured custom roles', async () => {
    expect(await isValidRole('ADMIN')).toBe(true);
    expect(await isValidRole('EDITOR')).toBe(true);
    expect(await isValidRole('NOPE')).toBe(false);
    mockFindMany.mockResolvedValue([
      { key: 'customRoles', value: JSON.stringify([{ name: 'REVIEWER', label: 'Reviewer' }]) },
    ]);
    invalidatePermissions();
    expect(await isValidRole('REVIEWER')).toBe(true);
  });

  it('getRolePermissions returns a full page map', async () => {
    const map = await getRolePermissions('AUTHOR');
    expect(Object.keys(map)).toHaveLength(15);
    expect(map.articles.access).toBe(true);
    expect(map.users.access).toBe(false);
  });

  it('requirePermission: 401 without user, 403 without access, next() when allowed', async () => {
    const mw = requirePermission('articles', 'delete');
    const r1 = res();
    const next1 = vi.fn();
    await mw(reqWith(undefined), r1, next1);
    expect(r1.statusCode).toBe(401);
    expect(next1).not.toHaveBeenCalled();

    const r2 = res();
    const next2 = vi.fn();
    await mw(reqWith('AUTHOR'), r2, next2); // AUTHOR lacks articles.delete
    expect(r2.statusCode).toBe(403);
    expect(next2).not.toHaveBeenCalled();

    const r3 = res();
    const next3 = vi.fn();
    await mw(reqWith('EDITOR'), r3, next3);
    expect(next3).toHaveBeenCalledOnce();
  });
});

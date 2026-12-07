import type { Response, NextFunction } from 'express';
import { prisma } from './prisma';
import type { AuthenticatedRequest } from './auth';
import { audit } from './audit';

// ─── Model ───────────────────────────────────────────────────────────────────
// Mirrors publisher-dashboard/src/lib/permissions.ts — keep the two in sync.
// The CMS uses this for UI visibility; the backend enforces it on every API call.

export const PAGE_IDS = [
  'dashboard', 'articles', 'categories', 'tags', 'users', 'media', 'comments',
  'obituaries', 'familyAudit', 'videos', 'advertisements', 'homeLayout',
  'settings', 'roles', 'auditLog',
] as const;
export type PageId = (typeof PAGE_IDS)[number];

export const ACTIONS = ['view', 'create', 'edit', 'delete', 'publish'] as const;
export type Action = (typeof ACTIONS)[number];

export const BUILT_IN_ROLES = ['ADMIN', 'EDITOR', 'AUTHOR'] as const;

export interface PagePermission {
  access: boolean;
  actions: Action[];
}
export type RolePermissions = Record<string, Record<string, PagePermission>>;
// Legacy stored format: role -> array of page ids
export type LegacyRolePermissions = Record<string, string[]>;

export interface CustomRole {
  name: string;
  label: string;
  description: string;
  color: string;
}

const ALL_ACTIONS: Action[] = [...ACTIONS];

const EDITOR_PAGES = ['dashboard', 'articles', 'categories', 'tags', 'media', 'comments', 'obituaries', 'videos'];
const AUTHOR_PAGES = ['dashboard', 'articles', 'media', 'obituaries', 'videos'];

// Fallback used when no rolePermissions setting exists yet (fresh deploy).
// Mirrors DEFAULT_PERMISSIONS in the CMS so behaviour is identical pre-config.
export const DEFAULT_ROLE_PERMISSIONS: RolePermissions = {
  ADMIN: Object.fromEntries(PAGE_IDS.map((p) => [p, { access: true, actions: ALL_ACTIONS }])),
  EDITOR: Object.fromEntries(PAGE_IDS.map((p) => [
    p,
    { access: EDITOR_PAGES.includes(p), actions: EDITOR_PAGES.includes(p) ? ALL_ACTIONS : [] },
  ])),
  AUTHOR: Object.fromEntries(PAGE_IDS.map((p) => [
    p,
    { access: AUTHOR_PAGES.includes(p), actions: AUTHOR_PAGES.includes(p) ? ['view', 'create', 'edit'] as Action[] : [] },
  ])),
};

function normalizeLegacy(legacy: LegacyRolePermissions): RolePermissions {
  const result: RolePermissions = {};
  for (const [role, pageIds] of Object.entries(legacy)) {
    result[role] = {};
    for (const page of PAGE_IDS) {
      const hasAccess = pageIds.includes(page);
      result[role][page] = { access: hasAccess, actions: hasAccess ? ALL_ACTIONS : [] };
    }
  }
  return result;
}

// ─── Settings-backed matrix (cached) ─────────────────────────────────────────

interface PermissionState {
  matrix: RolePermissions | null;
  customRoles: CustomRole[];
  expiresAt: number;
}

const CACHE_TTL_MS = 60_000;
let state: PermissionState = { matrix: null, customRoles: [], expiresAt: 0 };
let inflight: Promise<void> | null = null;

export function invalidatePermissions(): void {
  state = { matrix: null, customRoles: [], expiresAt: 0 };
}

async function loadState(force = false): Promise<void> {
  if (!force && state.expiresAt > Date.now()) return;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      let rows: Array<{ key: string; value: string }> = [];
      try {
        rows = (await prisma.siteSetting.findMany({
          where: { key: { in: ['rolePermissions', 'customRoles'] } },
          select: { key: true, value: true },
        })) ?? [];
      } catch (err) {
        // Settings read failure must not take down every guarded route —
        // fall back to built-in defaults for this cycle.
        console.error('[permissions] settings read failed, using defaults:', err);
      }
      const byKey = new Map(rows.map((r) => [r.key, r.value]));

      let matrix: RolePermissions | null = null;
      const rawPerms = byKey.get('rolePermissions');
      if (rawPerms) {
        try {
          const parsed = JSON.parse(rawPerms);
          matrix = Array.isArray(Object.values(parsed)[0])
            ? normalizeLegacy(parsed as LegacyRolePermissions)
            : (parsed as RolePermissions);
        } catch {
          matrix = null; // corrupt setting -> fall back to defaults
        }
      }

      let customRoles: CustomRole[] = [];
      const rawRoles = byKey.get('customRoles');
      if (rawRoles) {
        try {
          const parsed = JSON.parse(rawRoles);
          if (Array.isArray(parsed)) customRoles = parsed;
        } catch { /* keep empty */ }
      }

      state = { matrix, customRoles, expiresAt: Date.now() + CACHE_TTL_MS };
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

// ─── Resolution ──────────────────────────────────────────────────────────────

function isAdmin(role: string): boolean {
  return role === 'ADMIN';
}

/**
 * Effective permission for a role on a page.
 * ADMIN always has full access. Stored matrix wins; missing entries fall back
 * to built-in defaults; unknown roles/pages deny.
 */
export async function resolvePagePermission(role: string, pageId: PageId): Promise<PagePermission> {
  if (isAdmin(role)) return { access: true, actions: ALL_ACTIONS };
  await loadState();
  const stored = state.matrix?.[role]?.[pageId];
  if (stored) return stored;
  const fallback = DEFAULT_ROLE_PERMISSIONS[role]?.[pageId];
  return fallback ?? { access: false, actions: [] };
}

export async function hasAccess(role: string, pageId: PageId): Promise<boolean> {
  return (await resolvePagePermission(role, pageId)).access;
}

export async function hasAction(role: string, pageId: PageId, action: Action): Promise<boolean> {
  const perm = await resolvePagePermission(role, pageId);
  return perm.access && perm.actions.includes(action);
}

/** Full normalized page map for one role — used by /settings/my-permissions. */
export async function getRolePermissions(role: string): Promise<Record<string, PagePermission>> {
  const result: Record<string, PagePermission> = {};
  for (const page of PAGE_IDS) {
    result[page] = await resolvePagePermission(role, page);
  }
  return result;
}

/** Role name validation: built-in or defined in customRoles setting. */
export async function isValidRole(role: string): Promise<boolean> {
  if ((BUILT_IN_ROLES as readonly string[]).includes(role)) return true;
  await loadState();
  return state.customRoles.some((r) => r.name === role);
}

// ─── Middleware ──────────────────────────────────────────────────────────────

function deny(res: Response, message = 'Insufficient permissions'): void {
  res.status(403).json({ error: { code: 'FORBIDDEN', message } });
}

/**
 * Require page access (and optionally a specific action) for the caller's role.
 * Use after requireAuth. ADMIN bypasses everything.
 */
export function requirePermission(pageId: PageId, action?: Action) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
      return;
    }
    try {
      const ok = action
        ? await hasAction(req.user.role, pageId, action)
        : await hasAccess(req.user.role, pageId);
      if (!ok) {
        audit(req, 'authz.denied', {
          metadata: { page: pageId, action: action ?? 'access', role: req.user.role },
        });
        deny(res);
        return;
      }
      next();
    } catch (err) {
      console.error('[permissions] check failed:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Permission check failed' } });
    }
  };
}

/** Require access to at least one of the given pages (any action level). */
export function requireAnyPageAccess(...pageIds: PageId[]) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
      return;
    }
    try {
      for (const pageId of pageIds) {
        if (await hasAccess(req.user.role, pageId)) {
          next();
          return;
        }
      }
      audit(req, 'authz.denied', {
        metadata: { pages: pageIds.join(','), role: req.user.role },
      });
      deny(res);
    } catch (err) {
      console.error('[permissions] check failed:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Permission check failed' } });
    }
  };
}

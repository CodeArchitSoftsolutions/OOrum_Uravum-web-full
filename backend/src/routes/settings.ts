import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthenticatedRequest } from '../lib/auth';
import { getRolePermissions, hasAccess, hasAction, invalidatePermissions, type PageId } from '../lib/permissions';
import { audit } from '../lib/audit';
import { getCached, setCached, invalidateByPattern, SETTINGS_TTL } from '../lib/cache';
import { revalidateFrontend } from '../lib/revalidate';

const router = Router();

const SETTINGS_CACHE_KEY = 'settings:all';
const PUBLIC_SETTINGS_CACHE_KEY = 'settings:public';

// Google Analytics measurement IDs are public identifiers, not credentials.
// Never add authentication keys or other secrets to this public allowlist.
const PUBLIC_SETTING_KEYS = [
  'siteTitle',
  'siteDescription',
  'siteTagline',
  'analyticsId',
  'socialLinks',
  'homeLayout',
  'heroConfig',
  'headerLogo',
  'footerLogo',
  'themeColors',
  'videoHeroConfig',
  'featuredHubConfig',
  'visitorMonitoring',
  'contactPage',
  'headerTicker',
  'adRotationSeconds',
];

// ─── Zod Schema ──────────────────────────────────────────────────────────────

const updateSettingsSchema = z.object({
  siteTitle: z.string().min(1).optional(),
  siteDescription: z.string().optional(),
  siteTagline: z.string().optional(),
  socialLinks: z.record(z.string(), z.string()).optional(),
  analyticsId: z.string().optional(),
  // Generic key/value for custom settings like homeLayout
  key: z.string().optional(),
  value: z.string().optional(),
  settings: z.record(z.string(), z.string()).optional(),
});

// ─── GET /public — Get non-sensitive settings (no auth) ──────────────────────

router.get('/public', async (_req, res: Response) => {
  try {
    const cached = await getCached<Record<string, string>>(PUBLIC_SETTINGS_CACHE_KEY);
    if (cached) {
      res.json(cached);
      return;
    }

    const rows = await prisma.siteSetting.findMany({
      where: { key: { in: PUBLIC_SETTING_KEYS } },
    });
    const settings: Record<string, string> = {};
    for (const row of rows) {
      settings[row.key] = row.value;
    }

    await setCached(PUBLIC_SETTINGS_CACHE_KEY, settings, SETTINGS_TTL);

    res.json(settings);
  } catch (err) {
    console.error('[settings] GET /public error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch public settings' },
    });
  }
});

// ─── GET /my-permissions — caller's own role permission map (any CMS user) ───

router.get('/my-permissions', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const role = req.user!.role;
    const permissions = await getRolePermissions(role);
    res.json({ role, permissions });
  } catch (err) {
    console.error('[settings] GET /my-permissions error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch permissions' },
    });
  }
});

// ─── GET / — Get settings ────────────────────────────────────────────────────
// Unscoped (all keys): requires 'settings' or 'roles' page access — the full
// dump can contain sensitive values. Scoped (?keys=a,b): each requested key is
// checked against the pages allowed to read it, so e.g. the users page can read
// customRoles without gaining access to unrelated settings.

// Keys that belong to the homepage layout editor.
const HOME_LAYOUT_KEYS = new Set(['homeLayout', 'heroConfig', 'videoHeroConfig', 'featuredHubConfig']);

// Read access per key: caller needs access to at least one listed page.
// Anything not listed defaults to 'settings' — never expose unknown keys
// (e.g. secrets) to roles that only manage users/layout/roles.
function readPagesForKey(key: string): PageId[] {
  if (key === 'rolePermissions') return ['roles'];
  if (key === 'customRoles') return ['roles', 'users'];
  if (HOME_LAYOUT_KEYS.has(key)) return ['homeLayout', 'settings'];
  return ['settings'];
}

// Credential-looking keys are ADMIN-only for read AND write, regardless of
// page permissions — a settings.edit grant must not expose jwtSecret etc.
const SENSITIVE_KEY_PATTERN = /secret|password|passwd|token|credential|private|api[-_]?key/i;
const isSensitiveKey = (key: string): boolean => SENSITIVE_KEY_PATTERN.test(key);

const MAX_SETTING_KEYS_PER_WRITE = 50;

function stripSensitive(rows: Array<{ key: string; value: string }>, role: string) {
  return role === 'ADMIN' ? rows : rows.filter((r) => !isSensitiveKey(r.key));
}

router.get('/', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const keysParam = req.query.keys;
    const requested = typeof keysParam === 'string' && keysParam.trim()
      ? [...new Set(keysParam.split(',').map((k) => k.trim()).filter(Boolean))].slice(0, 50)
      : null;

    if (requested) {
      const role = req.user!.role;
      for (const key of requested) {
        if (isSensitiveKey(key) && role !== 'ADMIN') {
          res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } });
          return;
        }
        const pages = readPagesForKey(key);
        let allowed = false;
        for (const page of pages) {
          if (await hasAccess(role, page)) { allowed = true; break; }
        }
        if (!allowed) {
          res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } });
          return;
        }
      }
      const rows = await prisma.siteSetting.findMany({
        where: { key: { in: requested } },
      });
      res.json(stripSensitive(rows.map((row) => ({ key: row.key, value: row.value })), role));
      return;
    }

    // Unscoped read — keep the existing page gate.
    const role = req.user!.role;
    let allowed = false;
    for (const page of ['settings', 'roles'] as PageId[]) {
      if (await hasAccess(role, page)) { allowed = true; break; }
    }
    if (!allowed) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } });
      return;
    }

    const rows = await prisma.siteSetting.findMany();
    res.json(stripSensitive(rows.map((row) => ({ key: row.key, value: row.value })), role));
  } catch (err) {
    console.error('[settings] GET / error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch settings' },
    });
  }
});

// ─── PUT / — Update settings (permission-scoped per key) ─────────────────────
// rolePermissions/customRoles require 'roles' edit; homeLayout requires
// 'homeLayout' edit; everything else requires 'settings' edit. A request that
// touches multiple categories must satisfy ALL of them.

const ROLE_MANAGED_KEYS = new Set(['rolePermissions', 'customRoles']);

// Write-side page mapping must mirror readPagesForKey / the CMS pages that
// manage these keys.
function writePageForKey(key: string): 'roles' | 'homeLayout' | 'settings' {
  if (ROLE_MANAGED_KEYS.has(key)) return 'roles';
  if (HOME_LAYOUT_KEYS.has(key)) return 'homeLayout';
  return 'settings';
}

function settingsWriteGuard(req: AuthenticatedRequest, res: Response, next: () => void): void {
  const body = (req.body ?? {}) as { key?: string; settings?: Record<string, string> };
  const keys = new Set<string>();
  if (typeof body.key === 'string') keys.add(body.key);
  for (const k of Object.keys(body.settings ?? {})) keys.add(k);
  // Top-level named fields all belong to the general settings page
  const hasGenericField = ['siteTitle', 'siteDescription', 'siteTagline', 'socialLinks', 'analyticsId']
    .some((f) => (req.body as Record<string, unknown>)?.[f] !== undefined);

  if (keys.size > MAX_SETTING_KEYS_PER_WRITE) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Too many setting keys in one request' } });
    return;
  }

  const checks = new Map<'roles' | 'homeLayout' | 'settings', 'edit'>();
  let touchedGeneric = hasGenericField;
  let touchedSensitive = false;
  for (const key of keys) {
    if (isSensitiveKey(key)) touchedSensitive = true;
    const page = writePageForKey(key);
    if (page === 'settings') touchedGeneric = true;
    else checks.set(page, 'edit');
  }
  if (touchedGeneric || (checks.size === 0 && keys.size === 0)) checks.set('settings', 'edit');

  void (async () => {
    try {
      if (touchedSensitive && req.user!.role !== 'ADMIN') {
        res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only administrators can modify sensitive settings' } });
        return;
      }
      for (const [page, action] of checks) {
        if (!(await hasAction(req.user!.role, page, action))) {
          res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient permissions' } });
          return;
        }
      }
      next();
    } catch (err) {
      console.error('[settings] write guard error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Permission check failed' } });
    }
  })();
}

router.put(
  '/',
  requireAuth,
  settingsWriteGuard,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateSettingsSchema.safeParse(req.body);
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
      const entries = new Map<string, string>();

      if (parsed.data.siteTitle !== undefined) {
        entries.set('siteTitle', parsed.data.siteTitle);
      }
      if (parsed.data.siteDescription !== undefined) {
        entries.set('siteDescription', parsed.data.siteDescription);
      }
      if (parsed.data.siteTagline !== undefined) {
        entries.set('siteTagline', parsed.data.siteTagline);
      }
      if (parsed.data.socialLinks !== undefined) {
        entries.set('socialLinks', JSON.stringify(parsed.data.socialLinks));
      }
      if (parsed.data.analyticsId !== undefined) {
        entries.set('analyticsId', parsed.data.analyticsId);
      }

      // Handle generic key/value pairs (e.g., homeLayout)
      if (parsed.data.key && parsed.data.value !== undefined) {
        entries.set(parsed.data.key, parsed.data.value);
      }
      for (const [key, value] of Object.entries(parsed.data.settings ?? {})) {
        entries.set(key, value);
      }

      if (entries.size > 0) {
        await prisma.$transaction(
          [...entries].map(([key, value]) => prisma.siteSetting.upsert({
            where: { key },
            update: { value },
            create: { key, value },
          })),
        );
      }

      // Invalidate settings + permission caches
      await invalidateByPattern('settings:*');
      invalidatePermissions();
      await revalidateFrontend();

      audit(req, 'settings.update', {
        entity: { type: 'settings' },
        metadata: { keys: [...entries.keys()] },
      });

      // Return updated settings — sensitive keys are stripped for non-admins
      // so a scoped writer cannot use the response as a secret dump.
      const rows = await prisma.siteSetting.findMany();
      res.json(stripSensitive(rows.map((row) => ({ key: row.key, value: row.value })), req.user!.role));
    } catch (err) {
      console.error('[settings] PUT / error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to update settings' },
      });
    }
  },
);

export default router;

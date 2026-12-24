import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from './prisma';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface FrontendUserPayload {
  userId: string;
  email: string;
  name: string;
  iat?: number;
}

export interface FrontendUserRecord {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  avatarUrl: string | null;
  mustChangePassword: boolean;
}

export interface FrontendAuthenticatedRequest extends Request {
  frontendUser?: FrontendUserRecord;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Signing/verification secret for public-site user tokens. When
 * FRONTEND_JWT_SECRET is unset we derive a domain-separated key from
 * JWT_SECRET instead of reusing it directly — a frontend token must never be
 * acceptable to CMS `requireAuth`, and a CMS token must never resolve as a
 * frontend user. NOTE: changing this derivation invalidates all existing
 * frontend sessions (users simply log in again).
 */
export function getFrontendJwtSecret(): string {
  const explicit = process.env.FRONTEND_JWT_SECRET;
  if (explicit) return explicit;
  const base = process.env.JWT_SECRET;
  if (!base) throw new Error('JWT_SECRET not set');
  return crypto.createHmac('sha256', base).update('oorum-frontend-user-v1').digest('hex');
}

function getSecret(): string {
  return getFrontendJwtSecret();
}

// ─── Session cookie ──────────────────────────────────────────────────────────
// The public-site session token is issued as an HttpOnly cookie so it is never
// readable by JavaScript (XSS cannot exfiltrate it). The Bearer path is kept
// for backward compatibility with clients/tokens issued before the migration.

export const FRONTEND_SESSION_COOKIE = 'oorum_session';
// Must match the JWT expiry (7d) used when signing tokens.
export const FRONTEND_SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

function sessionCookieOptions() {
  return {
    httpOnly: true,
    // Secure cookies require HTTPS — disabled only outside production so local
    // http://localhost development keeps working.
    secure: process.env.NODE_ENV === 'production',
    // Frontend (www/apex) and API (api.*) share the same site, so Lax still
    // sends the cookie on same-site fetch() calls while blocking cross-site CSRF.
    sameSite: 'lax' as const,
    path: '/',
    maxAge: FRONTEND_SESSION_MAX_AGE_SECONDS * 1000,
  };
}

export function setFrontendSessionCookie(res: Response, token: string): void {
  res.cookie(FRONTEND_SESSION_COOKIE, token, sessionCookieOptions());
}

export function clearFrontendSessionCookie(res: Response): void {
  res.clearCookie(FRONTEND_SESSION_COOKIE, { path: '/' });
}

function readSessionCookie(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === FRONTEND_SESSION_COOKIE) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

/**
 * Extracts the frontend session token from the request: the HttpOnly session
 * cookie first, then the legacy Authorization Bearer header.
 */
export function getFrontendSessionToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return readSessionCookie(req);
}

/**
 * Verifies the session token and resolves it to an active FrontendUser row.
 * Returns null when the token is missing, invalid, expired, or does not belong
 * to an active public-site user (admin tokens are rejected because their
 * userId does not exist in frontend_users).
 */
export async function resolveFrontendUser(
  req: Request,
): Promise<FrontendUserRecord | null> {
  const token = getFrontendSessionToken(req);
  if (!token) return null;

  let decoded: FrontendUserPayload;
  try {
    decoded = jwt.verify(token, getSecret(), {
      algorithms: ['HS256'],
    }) as FrontendUserPayload;
  } catch {
    return null;
  }

  if (!decoded?.userId) return null;

  const user = await prisma.frontendUser.findUnique({
    where: { id: decoded.userId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      address: true,
      avatarUrl: true,
      active: true,
      passwordChangedAt: true,
      mustChangePassword: true,
    },
  });

  if (!user || !user.active) return null;

  // Password resets invalidate every token issued before the change. JWT `iat`
  // is seconds; allow a small clock-skew window for tokens minted in the same
  // second as the update.
  if (user.passwordChangedAt) {
    const issuedAtMs = typeof decoded.iat === 'number' ? decoded.iat * 1000 : 0;
    if (!issuedAtMs || issuedAtMs < user.passwordChangedAt.getTime() - 5000) {
      return null;
    }
  }

  const { active: _active, passwordChangedAt: _passwordChangedAt, ...record } = user;
  return record;
}

/**
 * Middleware that requires a valid public-site user token.
 * Attaches the user record to `req.frontendUser`.
 */
export async function requireFrontendUser(
  req: FrontendAuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const user = await resolveFrontendUser(req);
    if (!user) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Login is required to perform this action',
        },
      });
      return;
    }
    req.frontendUser = user;
    next();
  } catch (err) {
    console.error('[frontendUserAuth] auth error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Authentication failed' },
    });
  }
}

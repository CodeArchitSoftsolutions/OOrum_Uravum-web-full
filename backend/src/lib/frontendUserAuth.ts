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

/**
 * Verifies the Bearer token and resolves it to an active FrontendUser row.
 * Returns null when the token is missing, invalid, expired, or does not belong
 * to an active public-site user (admin tokens are rejected because their
 * userId does not exist in frontend_users).
 */
export async function resolveFrontendUser(
  req: Request,
): Promise<FrontendUserRecord | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;

  let decoded: FrontendUserPayload;
  try {
    decoded = jwt.verify(header.slice(7), getSecret(), {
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

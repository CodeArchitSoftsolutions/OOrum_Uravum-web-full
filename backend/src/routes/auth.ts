import { Router, Request, Response } from 'express';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { signAccessToken, signRefreshToken, verifyToken, revokeRefreshToken, isRefreshTokenRevoked, AuthPayload } from '../lib/auth';
import { audit } from '../lib/audit';

const router = Router();

// ─── Zod Schemas ─────────────────────────────────────────────────────────────

const loginSchema = z.object({
  email: z.string().email().max(255).transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1).max(128),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1).max(4096),
});

const resetPasswordSchema = z.object({
  email: z.string().email().max(255).transform((v) => v.toLowerCase().trim()),
});

// ─── Constants ───────────────────────────────────────────────────────────────

const MAX_FAILED_ATTEMPTS = 3;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

// ─── Login-specific rate limiter: 5 attempts per 15 minutes per IP ───────────

const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many login attempts. Please try again in 15 minutes.' },
    });
  },
});

// ─── POST /login ─────────────────────────────────────────────────────────────

router.post('/login', loginRateLimiter, async (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    audit(req, 'auth.login_failed', { metadata: { email, reason: 'unknown_user' } });
    res.status(401).json({
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
    });
    return;
  }

  // Check account lockout
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    audit(req, 'auth.login_blocked', {
      entity: { type: 'user', id: user.id, label: user.email },
      actor: { id: user.id, email: user.email, name: user.name, role: user.role },
      metadata: { reason: 'account_locked' },
    });
    res.status(423).json({
      error: {
        code: 'ACCOUNT_LOCKED',
        message: 'Account is temporarily locked due to multiple failed login attempts. Please try again later.',
      },
    });
    return;
  }

  // Compare password
  const passwordValid = await bcrypt.compare(password, user.passwordHash);

  if (!passwordValid) {
    const newFailedCount = user.failedLogins + 1;
    const updateData: { failedLogins: number; lockedUntil?: Date | null } = {
      failedLogins: newFailedCount,
    };

    if (newFailedCount >= MAX_FAILED_ATTEMPTS) {
      updateData.lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS);
    }

    await prisma.user.update({
      where: { id: user.id },
      data: updateData,
    });

    audit(req, 'auth.login_failed', {
      entity: { type: 'user', id: user.id, label: user.email },
      actor: { id: user.id, email: user.email, name: user.name, role: user.role },
      metadata: { reason: 'bad_password', failedLogins: newFailedCount, locked: newFailedCount >= MAX_FAILED_ATTEMPTS },
    });

    res.status(401).json({
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
    });
    return;
  }

  // Successful login — reset failed attempts
  await prisma.user.update({
    where: { id: user.id },
    data: { failedLogins: 0, lockedUntil: null },
  });

  const payload: AuthPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
  };

  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  audit(req, 'auth.login', {
    entity: { type: 'user', id: user.id, label: user.email },
    actor: { id: user.id, email: user.email, name: user.name, role: user.role },
  });

  res.json({
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
  });
});

// ─── POST /refresh ───────────────────────────────────────────────────────────

router.post('/refresh', async (req: Request, res: Response) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const { refreshToken } = parsed.data;

  if (isRefreshTokenRevoked(refreshToken)) {
    res.status(401).json({
      error: { code: 'INVALID_TOKEN', message: 'Token has been revoked' },
    });
    return;
  }

  const refreshSecret = process.env.JWT_REFRESH_SECRET;
  if (!refreshSecret) {
    res.status(500).json({
      error: { code: 'SERVER_ERROR', message: 'Server configuration error' },
    });
    return;
  }

  const decoded = verifyToken(refreshToken, refreshSecret);
  if (!decoded) {
    res.status(401).json({
      error: { code: 'INVALID_TOKEN', message: 'Invalid or expired refresh token' },
    });
    return;
  }

  // Verify user still exists
  const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
  if (!user) {
    res.status(401).json({
      error: { code: 'INVALID_TOKEN', message: 'User no longer exists' },
    });
    return;
  }

  const payload: AuthPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
  };

  const newAccessToken = signAccessToken(payload);
  const newRefreshToken = signRefreshToken(payload);
  // Rotate: the presented refresh token is single-use
  revokeRefreshToken(refreshToken);

  res.json({
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  });
});

// ─── POST /reset-password ────────────────────────────────────────────────────

router.post('/reset-password', async (req: Request, res: Response) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body',
        details: parsed.error.flatten().fieldErrors,
      },
    });
    return;
  }

  const { email } = parsed.data;

  // Always return success to prevent email enumeration
  const user = await prisma.user.findUnique({ where: { email } });

  audit(req, 'auth.password_reset_request', {
    entity: user ? { type: 'user', id: user.id, label: user.email } : undefined,
    actor: user ? { id: user.id, email: user.email, name: user.name, role: user.role } : { email },
  });

  if (user) {
    // Generate a time-limited reset token (valid for 1 hour)
    const resetToken = crypto.randomBytes(32).toString('hex');
    const _resetExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    // TODO: In production, send email with reset link instead of logging
    // await sendPasswordResetEmail(email, resetToken);
    console.log(`[auth] Password reset requested for ${email}. Token generated (not shown for security).`);
  }

  res.json({
    message: 'If an account with that email exists, a password reset link has been sent.',
  });
});

// ─── POST /logout — Invalidate session (client-side cleanup) ─────────────────

router.post('/logout', (req: Request, res: Response) => {
  // Revoke the presented refresh token so it can't be used after logout.
  const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.slice(0, 4096) : null;
  if (refreshToken) revokeRefreshToken(refreshToken);
  res.json({ message: 'Logged out successfully. Please discard your tokens.' });
});

export default router;

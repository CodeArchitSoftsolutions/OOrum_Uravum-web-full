import { Router, Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { Prisma } from '@prisma/client';
import { sanitizeText } from '../lib/sanitize';
import { requireAuth, requireRole, AuthenticatedRequest } from '../lib/auth';
import { emailVerificationLimits, isEmailDeliveryConfigured, sendSignupVerificationEmail } from '../lib/emailVerification';
import { verifyGoogleIdentity } from '../lib/googleIdentity';
import { resolveFrontendUser } from '../lib/frontendUserAuth';

const router = Router();
const BCRYPT_COST = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 30 * 60 * 1000; // 30 minutes

function getSecret(): string {
  // Public-site users get their own signing secret so a frontend token can
  // never be mistaken for an admin/editor token (and vice versa).
  const secret = process.env.FRONTEND_JWT_SECRET ?? process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET not set');
  return secret;
}

function signToken(payload: { userId: string; email: string; name: string }): string {
  return jwt.sign(payload, getSecret(), { algorithm: 'HS256', expiresIn: '7d' });
}

// Rate limiters
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({ error: { code: 'RATE_LIMIT', message: 'Too many attempts. Try again later.' } });
  },
});

// ─── Schemas with strong validation ──────────────────────────────────────────

const registrationFields = z.object({
  name: z.string().min(1, 'Name is required').max(255).transform((v) => sanitizeText(v.trim())),
  email: z.string().email('Valid email required').max(255).transform((v) => v.toLowerCase().trim()),
  phone: z.string().max(20).optional().transform((v) => v ? sanitizeText(v.trim()) : undefined),
  address: z.string().max(500).optional().transform((v) => v ? sanitizeText(v.trim()) : undefined),
  password: z.string()
    .min(6, 'Password must be at least 6 characters')
    .max(128, 'Password too long')
    .regex(/[a-zA-Z]/, 'Password must contain at least one letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  confirmPassword: z.string(),
});
const registerSchema = registrationFields.refine(
  (data) => data.password === data.confirmPassword,
  { message: 'Passwords do not match', path: ['confirmPassword'] },
);
const verifyRegistrationSchema = registrationFields.extend({
  verificationCode: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
}).refine(
  (data) => data.password === data.confirmPassword,
  { message: 'Passwords do not match', path: ['confirmPassword'] },
);

const loginSchema = z.object({
  email: z.string().email().max(255).transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1).max(128),
});

const requestVerificationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({ error: { code: 'RATE_LIMIT', message: 'Too many verification requests. Try again later.' } });
  },
});

function hashVerificationCode(email: string, code: string): string {
  return crypto.createHmac('sha256', getSecret()).update(`${email}:${code}`).digest('hex');
}

function isUniqueConstraintError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';
}

function respondWithFrontendUser(res: Response, user: {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
}, status = 200) {
  const token = signToken({ userId: user.id, email: user.email, name: user.name });
  res.status(status).json({
    token,
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, avatarUrl: user.avatarUrl },
  });
}

router.get('/config', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ googleClientId: process.env.GOOGLE_CLIENT_ID || '' });
});

// ─── POST /register/request-code ────────────────────────────────────────────

router.post('/register/request-code', requestVerificationLimiter, authLimiter, async (req: Request, res: Response) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors } });
    return;
  }

  if (!isEmailDeliveryConfigured()) {
    res.status(503).json({
      error: { code: 'EMAIL_NOT_CONFIGURED', message: 'Email verification is not configured. Please try again later.' },
    });
    return;
  }

  try {
    const { name, email } = parsed.data;
    const existing = await prisma.frontendUser.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({ error: { code: 'EMAIL_EXISTS', message: 'An account with this email already exists' } });
      return;
    }

    const now = new Date();
    const priorCode = await prisma.frontendEmailVerification.findUnique({ where: { email } });
    if (priorCode && now.getTime() - priorCode.lastSentAt.getTime() < emailVerificationLimits.resendCooldownMs) {
      res.status(429).json({ error: { code: 'RESEND_COOLDOWN', message: 'Please wait a minute before requesting another code.' } });
      return;
    }

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = hashVerificationCode(email, code);
    const verificationData = {
      codeHash,
      expiresAt: new Date(now.getTime() + emailVerificationLimits.lifetimeMs),
      attempts: 0,
      lastSentAt: now,
    };

    try {
      if (priorCode) {
        const claimed = await prisma.frontendEmailVerification.updateMany({
          where: {
            email,
            lastSentAt: { lte: new Date(now.getTime() - emailVerificationLimits.resendCooldownMs) },
          },
          data: verificationData,
        });
        if (claimed.count === 0) {
          res.status(429).json({ error: { code: 'RESEND_COOLDOWN', message: 'Please wait a minute before requesting another code.' } });
          return;
        }
      } else {
        await prisma.frontendEmailVerification.create({ data: { email, ...verificationData } });
      }
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        res.status(429).json({ error: { code: 'RESEND_COOLDOWN', message: 'Please wait a minute before requesting another code.' } });
        return;
      }
      throw err;
    }

    try {
      await sendSignupVerificationEmail(email, name, code);
    } catch (err) {
      await prisma.frontendEmailVerification.deleteMany({ where: { email, codeHash } });
      console.error(
        '[frontendAuth] verification email delivery failed:',
        err instanceof Error ? err.message : 'Unknown SMTP error',
      );
      res.status(503).json({ error: { code: 'EMAIL_DELIVERY_FAILED', message: 'Could not send the verification email. Please try again later.' } });
      return;
    }

    res.status(202).json({
      message: 'Verification code sent. It expires in 10 minutes.',
    });
  } catch (err) {
    console.error('[frontendAuth] verification request failed:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Could not start email verification.' } });
  }
});

// ─── POST /register/verify-code ─────────────────────────────────────────────

router.post('/register/verify-code', authLimiter, async (req: Request, res: Response) => {
  const parsed = verifyRegistrationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors } });
    return;
  }

  const { name, email, phone, address, password, verificationCode } = parsed.data;

  try {
    const pending = await prisma.frontendEmailVerification.findUnique({ where: { email } });
    if (!pending) {
      res.status(400).json({ error: { code: 'CODE_NOT_FOUND', message: 'Request a new verification code to continue.' } });
      return;
    }

    if (pending.expiresAt <= new Date()) {
      await prisma.frontendEmailVerification.delete({ where: { email } });
      res.status(400).json({ error: { code: 'CODE_EXPIRED', message: 'That code has expired. Request a new one.' } });
      return;
    }

    if (pending.attempts >= emailVerificationLimits.maxAttempts) {
      res.status(429).json({ error: { code: 'TOO_MANY_CODE_ATTEMPTS', message: 'Too many incorrect codes. Request a new code.' } });
      return;
    }

    const storedHash = Buffer.from(pending.codeHash, 'hex');
    const submittedHash = Buffer.from(hashVerificationCode(email, verificationCode), 'hex');
    if (storedHash.length !== submittedHash.length || !crypto.timingSafeEqual(storedHash, submittedHash)) {
      const updatedPending = await prisma.frontendEmailVerification.update({
        where: { email },
        data: { attempts: { increment: 1 } },
      });
      const attempts = updatedPending.attempts;
      if (attempts >= emailVerificationLimits.maxAttempts) {
        await prisma.frontendEmailVerification.deleteMany({ where: { email } });
      }
      res.status(attempts >= emailVerificationLimits.maxAttempts ? 429 : 400).json({
        error: {
          code: attempts >= emailVerificationLimits.maxAttempts ? 'TOO_MANY_CODE_ATTEMPTS' : 'INVALID_CODE',
          message: attempts >= emailVerificationLimits.maxAttempts
            ? 'Too many incorrect codes. Request a new code.'
            : 'The verification code is incorrect.',
        },
      });
      return;
    }

    const existing = await prisma.frontendUser.findUnique({ where: { email } });
    if (existing) {
      await prisma.frontendEmailVerification.deleteMany({ where: { email } });
      res.status(409).json({ error: { code: 'EMAIL_EXISTS', message: 'An account with this email already exists' } });
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const user = await prisma.$transaction(async (transaction) => {
      const created = await transaction.frontendUser.create({
        data: { name, email, phone: phone || null, address: address || null, passwordHash, emailVerified: true },
        select: { id: true, name: true, email: true, phone: true, avatarUrl: true },
      });
      await transaction.frontendEmailVerification.delete({ where: { email } });
      return created;
    });

    respondWithFrontendUser(res, user, 201);
  } catch (err) {
    console.error('[frontendAuth] registration verification failed:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Could not complete registration.' } });
  }
});

// ─── POST /google ────────────────────────────────────────────────────────────

router.post('/google', authLimiter, async (req: Request, res: Response) => {
  const parsed = z.object({ credential: z.string().min(1).max(8192) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'A Google credential is required.' } });
    return;
  }

  if (!process.env.GOOGLE_CLIENT_ID) {
    res.status(503).json({ error: { code: 'GOOGLE_NOT_CONFIGURED', message: 'Google sign-in is not configured.' } });
    return;
  }

  let identity: Awaited<ReturnType<typeof verifyGoogleIdentity>>;
  try {
    identity = await verifyGoogleIdentity(parsed.data.credential);
  } catch (err) {
    console.error('[frontendAuth] Google credential verification failed:', err instanceof Error ? err.message : 'Unknown verification error');
    res.status(503).json({ error: { code: 'GOOGLE_VERIFICATION_UNAVAILABLE', message: 'Google sign-in is temporarily unavailable.' } });
    return;
  }
  if (!identity) {
    res.status(401).json({ error: { code: 'INVALID_GOOGLE_CREDENTIAL', message: 'Google could not verify this account.' } });
    return;
  }

  try {
    let user = await prisma.frontendUser.findUnique({ where: { googleId: identity.googleId } });
    if (user && user.email.toLowerCase() !== identity.email) {
      res.status(401).json({ error: { code: 'INVALID_GOOGLE_CREDENTIAL', message: 'Google account details do not match.' } });
      return;
    }

    if (!user) {
      user = await prisma.frontendUser.findUnique({ where: { email: identity.email } });
      if (user?.googleId && user.googleId !== identity.googleId) {
        res.status(409).json({ error: { code: 'GOOGLE_ACCOUNT_LINKED', message: 'This email is linked to another Google account.' } });
        return;
      }

      if (user) {
        user = await prisma.frontendUser.update({
          where: { id: user.id },
          data: { googleId: identity.googleId, emailVerified: true },
        });
      } else {
        const passwordHash = await bcrypt.hash(crypto.randomBytes(48).toString('base64url'), BCRYPT_COST);
        user = await prisma.frontendUser.create({
          data: {
            name: sanitizeText(identity.name).slice(0, 255),
            email: identity.email,
            googleId: identity.googleId,
            emailVerified: true,
            avatarUrl: identity.avatarUrl,
            passwordHash,
          },
        });
      }
    }

    if (!user.active) {
      res.status(403).json({ error: { code: 'ACCOUNT_DISABLED', message: 'Your account has been disabled. Please contact the administrator.' } });
      return;
    }

    respondWithFrontendUser(res, user);
  } catch (err) {
    console.error('[frontendAuth] Google account sign-in failed:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Could not complete Google sign-in.' } });
  }
});

// ─── POST /login ─────────────────────────────────────────────────────────────

router.post('/login', authLimiter, async (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data' } });
    return;
  }

  const { email, password } = parsed.data;

  try {
    const user = await prisma.frontendUser.findUnique({ where: { email } });

    if (!user) {
      await bcrypt.hash('dummy', BCRYPT_COST);
      res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
      return;
    }

    if (!user.emailVerified) {
      res.status(403).json({
        error: { code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email address before signing in.' },
      });
      return;
    }

    // Check if account is deactivated by admin
    if (!user.active) {
      res.status(403).json({
        error: {
          code: 'ACCOUNT_DISABLED',
          message: 'உங்கள் கணக்கு முடக்கப்பட்டுள்ளது. நிர்வாகியை தொடர்பு கொள்ளவும். Your account has been disabled. Please contact the admin at admin@oorumuravum.today',
        },
      });
      return;
    }

    // Check if account is locked due to failed attempts
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const minsLeft = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
      res.status(423).json({
        error: {
          code: 'ACCOUNT_LOCKED',
          message: `உங்கள் கணக்கு தற்காலிகமாக பூட்டப்பட்டுள்ளது. ${minsLeft} நிமிடங்களுக்குப் பிறகு மீண்டும் முயற்சிக்கவும் அல்லது நிர்வாகியை தொடர்பு கொள்ளவும்: admin@oorumuravum.today. Your account is temporarily locked. Try again in ${minsLeft} minutes or contact admin.`,
        },
      });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      const newFailed = user.failedLogins + 1;
      const lockData: { failedLogins: number; lockedUntil?: Date | null } = { failedLogins: newFailed };
      if (newFailed >= MAX_FAILED_ATTEMPTS) {
        lockData.lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS);
      }
      await prisma.frontendUser.update({ where: { id: user.id }, data: lockData });

      if (newFailed >= MAX_FAILED_ATTEMPTS) {
        res.status(423).json({
          error: {
            code: 'ACCOUNT_LOCKED',
            message: 'பல தவறான முயற்சிகளால் உங்கள் கணக்கு பூட்டப்பட்டுள்ளது. 30 நிமிடங்களுக்குப் பிறகு மீண்டும் முயற்சிக்கவும் அல்லது நிர்வாகியை தொடர்பு கொள்ளவும்: admin@oorumuravum.today. Account locked due to multiple failed attempts. Try again in 30 minutes or contact admin.',
          },
        });
      } else {
        res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
      }
      return;
    }

    // Successful login — reset failed attempts
    await prisma.frontendUser.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });

    const token = signToken({ userId: user.id, email: user.email, name: user.name });

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, phone: user.phone, avatarUrl: user.avatarUrl },
    });
  } catch (err) {
    console.error('[frontendAuth] login error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Login failed' } });
  }
});

// ─── GET /me — Get current user profile ──────────────────────────────────────

router.get('/me', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } });
    return;
  }

  try {
    const decoded = jwt.verify(authHeader.slice(7), getSecret()) as { userId: string };
    const user = await prisma.frontendUser.findUnique({
      where: { id: decoded.userId },
      select: { id: true, name: true, email: true, phone: true, address: true, avatarUrl: true, createdAt: true },
    });
    if (!user) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } }); return; }
    res.json(user);
  } catch {
    res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'Invalid or expired token' } });
  }
});

// ─── PATCH /me — Update own profile (name, phone, address) ───────────────────

const updateProfileSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255).transform((v) => sanitizeText(v.trim())),
  phone: z.string().max(20).optional().nullable(),
  address: z.string().max(2000).optional().nullable(),
});

router.patch('/me', async (req: Request, res: Response) => {
  const user = await resolveFrontendUser(req);
  if (!user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Login is required' } });
    return;
  }

  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors },
    });
    return;
  }

  try {
    const updated = await prisma.frontendUser.update({
      where: { id: user.id },
      data: {
        name: parsed.data.name,
        ...(parsed.data.phone !== undefined && { phone: parsed.data.phone || null }),
        ...(parsed.data.address !== undefined && { address: parsed.data.address || null }),
      },
      select: { id: true, name: true, email: true, phone: true, address: true, avatarUrl: true, createdAt: true },
    });
    res.json(updated);
  } catch (err) {
    console.error('[frontendAuth] PATCH /me error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to update profile' } });
  }
});

// ─── GET /me/activity — Comments + obituary submissions by this user ─────────

router.get('/me/activity', async (req: Request, res: Response) => {
  const user = await resolveFrontendUser(req);
  if (!user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Login is required' } });
    return;
  }

  try {
    const [comments, obituaries] = await Promise.all([
      prisma.comment.findMany({
        where: { email: user.email },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          displayName: true,
          content: true,
          status: true,
          createdAt: true,
          article: { select: { id: true, title: true, slug: true } },
        },
      }),
      prisma.obituary.findMany({
        where: {
          OR: [
            { frontendUserId: user.id },
            { frontendUserId: null, submitterEmail: user.email },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
        },
      }),
    ]);

    res.json({ comments, obituaries });
  } catch (err) {
    console.error('[frontendAuth] GET /me/activity error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load activity' } });
  }
});

// ─── Admin: GET /admin/list — List frontend users (CMS admin only) ───────────

router.get('/admin/list', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.pageSize as string) || 20));
    const search = (req.query.search as string || '').trim();
    const offset = (page - 1) * pageSize;

    const where = search ? {
      OR: [
        { name: { contains: search } },
        { email: { contains: search } },
        { phone: { contains: search } },
      ],
    } : {};

    const [data, total] = await Promise.all([
      prisma.frontendUser.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: pageSize,
        select: { id: true, name: true, email: true, phone: true, address: true, active: true, failedLogins: true, lockedUntil: true, createdAt: true, updatedAt: true },
      }),
      prisma.frontendUser.count({ where }),
    ]);

    res.json({ data, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
  } catch (err) {
    console.error('[frontendAuth] admin/list error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to list users' } });
  }
});

// ─── Admin: PUT /admin/:id/toggle — Enable/disable frontend user ─────────────

router.put('/admin/:id/toggle', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await prisma.frontendUser.findUnique({ where: { id: req.params.id as string } });
    if (!user) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } }); return; }

    const updated = await prisma.frontendUser.update({
      where: { id: user.id },
      data: { active: !user.active },
      select: { id: true, name: true, email: true, active: true },
    });

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to update user' } });
  }
});

// ─── Admin: PUT /admin/:id/unlock — Unlock a locked frontend user ────────────

router.put('/admin/:id/unlock', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await prisma.frontendUser.findUnique({ where: { id: req.params.id as string } });
    if (!user) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } }); return; }

    await prisma.frontendUser.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null },
    });

    res.json({ message: 'User unlocked successfully' });
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to unlock user' } });
  }
});

// ─── Admin: DELETE /admin/:id — Delete frontend user ─────────────────────────

router.delete('/admin/:id', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await prisma.frontendUser.findUnique({ where: { id: req.params.id as string } });
    if (!user) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } }); return; }

    await prisma.frontendUser.delete({ where: { id: user.id } });
    res.json({ message: 'User deleted' });
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to delete user' } });
  }
});

// ─── Obituary family details — owner-only saved entry, versioned + audited ────

export const OBITUARY_FAMILY_FIELDS = [
  'spouse', 'sonsInLaw', 'daughtersInLaw',
  'brothers', 'sisters', 'sons', 'daughters', 'grandchildren',
] as const;

const familyPersonSchema = z.object({
  name: z.string().min(1).max(200).transform((v) => sanitizeText(v.trim())),
  alive: z.boolean(),
});

const familyDataSchema = z.object(
  Object.fromEntries(OBITUARY_FAMILY_FIELDS.map((f) => [f, z.array(familyPersonSchema).max(100).optional()])),
).strict();

const FAMILY_DATA_MAX_BYTES = 100 * 1024;

function parseFamilyData(raw: string | null | undefined): Record<string, { name: string; alive: boolean }[]> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

const familyEntrySchema = z.object({
  id: z.string().max(30).optional(),
  label: z.string().max(200).optional().transform((v) => v ? sanitizeText(v.trim()) : ''),
  data: familyDataSchema,
});

function serializeFamilyEntry(record: {
  id: string; label: string; version: number; data: string;
  createdAt: Date; updatedAt: Date;
}) {
  return {
    id: record.id,
    label: record.label,
    data: parseFamilyData(record.data),
    version: record.version,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

// GET /family-details — all of the current user's saved family entries (own records only)
router.get('/family-details', async (req: Request, res: Response) => {
  const user = await resolveFrontendUser(req);
  if (!user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Login is required' } });
    return;
  }
  try {
    const rows = await prisma.frontendObituaryFamily.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    res.json({ entries: rows.map(serializeFamilyEntry) });
  } catch (err) {
    console.error('[frontendAuth] GET /family-details error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load family details' } });
  }
});

// PUT /family-details — create a new entry or update an own entry; every save is audited
router.put('/family-details', async (req: Request, res: Response) => {
  const user = await resolveFrontendUser(req);
  if (!user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Login is required' } });
    return;
  }

  const parsed = familyEntrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors },
    });
    return;
  }

  // Normalise: drop empty names, de-dupe per field, cap serialized size
  const data: Record<string, { name: string; alive: boolean }[]> = {};
  for (const field of OBITUARY_FAMILY_FIELDS) {
    const list = parsed.data.data[field];
    if (!list) continue;
    const seen = new Set<string>();
    const cleaned = list
      .map((p) => ({ name: p.name.trim(), alive: p.alive }))
      .filter((p) => p.name.length > 0 && !seen.has(p.name.toLowerCase()) && seen.add(p.name.toLowerCase()));
    if (cleaned.length) data[field] = cleaned;
  }

  const serialized = JSON.stringify(data);
  if (serialized.length > FAMILY_DATA_MAX_BYTES) {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Family details are too large' } });
    return;
  }

  const label = parsed.data.label ?? '';
  const entryId = parsed.data.id;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existing = entryId
        ? await tx.frontendObituaryFamily.findFirst({ where: { id: entryId, userId: user.id } })
        : null;

      if (entryId && !existing) return { error: 'NOT_FOUND' as const };

      const version = (existing?.version ?? 0) + 1;
      const record = existing
        ? await tx.frontendObituaryFamily.update({
            where: { id: existing.id },
            data: { data: serialized, version, label: label || existing.label },
          })
        : await tx.frontendObituaryFamily.create({
            data: { userId: user.id, label, data: serialized, version },
          });

      await tx.frontendObituaryFamilyAudit.create({
        data: {
          userId: user.id,
          familyId: record.id,
          label: record.label,
          version,
          action: existing ? 'UPDATED' : 'CREATED',
          beforeData: existing?.data ?? null,
          afterData: serialized,
        },
      });

      return { record };
    });

    if ('error' in result) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Family entry not found' } });
      return;
    }

    res.json(serializeFamilyEntry(result.record));
  } catch (err) {
    console.error('[frontendAuth] PUT /family-details error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to save family details' } });
  }
});

// DELETE /family-details/:id — delete an own saved entry; deletion is audited
router.delete('/family-details/:id', async (req: Request, res: Response) => {
  const user = await resolveFrontendUser(req);
  if (!user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Login is required' } });
    return;
  }

  try {
    const id = req.params.id as string;
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.frontendObituaryFamily.findFirst({ where: { id, userId: user.id } });
      if (!existing) return null;

      await tx.frontendObituaryFamilyAudit.create({
        data: {
          userId: user.id,
          familyId: existing.id,
          label: existing.label,
          version: existing.version,
          action: 'DELETED',
          beforeData: existing.data,
          afterData: '{}',
        },
      });
      await tx.frontendObituaryFamily.delete({ where: { id: existing.id } });
      return existing;
    });

    if (!result) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Family entry not found' } });
      return;
    }
    res.json({ message: 'Family entry deleted' });
  } catch (err) {
    console.error('[frontendAuth] DELETE /family-details/:id error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to delete family entry' } });
  }
});

// ─── Admin: family details audit trail ───────────────────────────────────────

// GET /admin/family-audit/users — distinct users who appear in the audit trail (CMS admin)
router.get('/admin/family-audit/users', requireAuth, requireRole('ADMIN'), async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const rows = await prisma.frontendObituaryFamilyAudit.findMany({
      distinct: ['userId'],
      select: { user: { select: { id: true, name: true, email: true } } },
    });
    res.json({
      data: rows
        .map((r) => r.user)
        .filter((u): u is { id: string; name: string; email: string } => !!u)
        .sort((a, b) => a.name.localeCompare(b.name)),
    });
  } catch (err) {
    console.error('[frontendAuth] admin/family-audit/users error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load audit users' } });
  }
});

// GET /admin/family-audit — paginated audit entries with user info (CMS admin)
// Query params: page, pageSize, userId, action (CREATED|UPDATED|DELETED), q (keyword)
router.get('/admin/family-audit', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.pageSize as string) || 20));
    const userId = (req.query.userId as string || '').trim().slice(0, 30);
    const action = (req.query.action as string || '').trim().toUpperCase().slice(0, 20);
    const q = (req.query.q as string || '').trim().slice(0, 100);
    const offset = (page - 1) * pageSize;

    const conditions: Prisma.FrontendObituaryFamilyAuditWhereInput[] = [];
    if (userId) conditions.push({ userId });
    if (['CREATED', 'UPDATED', 'DELETED'].includes(action)) conditions.push({ action });
    if (q) {
      conditions.push({
        OR: [
          { label: { contains: q } },
          { user: { is: { OR: [{ name: { contains: q } }, { email: { contains: q } }] } } },
          { afterData: { contains: q } },
          { beforeData: { contains: q } },
        ],
      });
    }
    const where: Prisma.FrontendObituaryFamilyAuditWhereInput =
      conditions.length ? { AND: conditions } : {};
    const [rows, total] = await Promise.all([
      prisma.frontendObituaryFamilyAudit.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: pageSize,
        include: { user: { select: { id: true, name: true, email: true } } },
      }),
      prisma.frontendObituaryFamilyAudit.count({ where }),
    ]);

    res.json({
      data: rows.map((r) => ({
        id: r.id,
        familyId: r.familyId,
        label: r.label,
        version: r.version,
        action: r.action,
        createdAt: r.createdAt,
        beforeData: parseFamilyData(r.beforeData),
        afterData: parseFamilyData(r.afterData),
        user: r.user ? { id: r.user.id, name: r.user.name, email: r.user.email } : null,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    });
  } catch (err) {
    console.error('[frontendAuth] admin/family-audit error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load audit trail' } });
  }
});

// GET /admin/family-details — list saved family entries across users (CMS admin)
router.get('/admin/family-details', requireAuth, requireRole('ADMIN'), async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const rows = await prisma.frontendObituaryFamily.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 200,
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    res.json({
      data: rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        label: r.label,
        version: r.version,
        updatedAt: r.updatedAt,
        data: parseFamilyData(r.data),
        user: r.user ? { id: r.user.id, name: r.user.name, email: r.user.email } : null,
      })),
    });
  } catch (err) {
    console.error('[frontendAuth] admin/family-details error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to list family details' } });
  }
});

export default router;

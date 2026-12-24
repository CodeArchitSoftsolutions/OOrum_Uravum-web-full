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
import { requirePermission } from '../lib/permissions';
import { audit } from '../lib/audit';
import { emailVerificationLimits, frontendBaseUrl, isEmailDeliveryConfigured, sendPasswordResetEmail, sendSignupVerificationEmail, sendTempPasswordEmail } from '../lib/emailVerification';
import { verifyGoogleIdentity } from '../lib/googleIdentity';
import { resolveFrontendUser, getFrontendJwtSecret, setFrontendSessionCookie, clearFrontendSessionCookie } from '../lib/frontendUserAuth';
import { createAdminNotification } from '../lib/notify';

const router = Router();
const BCRYPT_COST = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 30 * 60 * 1000; // 30 minutes

function getSecret(): string {
  // Public-site users get their own signing secret so a frontend token can
  // never be mistaken for an admin/editor token (and vice versa). Falls back
  // to a domain-separated derivation of JWT_SECRET when FRONTEND_JWT_SECRET
  // is unset — never the raw CMS secret.
  return getFrontendJwtSecret();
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

// ─── Frontend auth audit ─────────────────────────────────────────────────────
// Records public sign-in/sign-up outcomes into the shared audit_logs table so
// CMS admins can review every attempt — including unknown or blocked users.
// actorId stays null (it FKs to CMS users, not frontend users); identity lives
// in actorEmail/actorName plus entityType/entityId for known frontend users.

type FrontendAuthGroup = 'login' | 'register' | 'google' | 'password_reset';
type FrontendAuthResult = 'success' | 'failed';

interface FrontendAuthEvent {
  group: FrontendAuthGroup;
  result: FrontendAuthResult;
  reason?: string;
  stage?: string;
  method?: string;
  email?: string | null;
  name?: string | null;
  userId?: string | null;
  extra?: Record<string, unknown>;
}

function auditFrontendAuth(req: Request, event: FrontendAuthEvent): void {
  audit(req, `frontendAuth.${event.group}.${event.result}`, {
    actor: { email: event.email ?? null, name: event.name ?? null, role: 'frontend' },
    entity: event.userId
      ? { type: 'frontend_user', id: event.userId, label: event.email ?? undefined }
      : undefined,
    metadata: {
      reason: event.reason,
      stage: event.stage,
      method: event.method,
      ...event.extra,
    },
  });
}

// ─── Schemas with strong validation ──────────────────────────────────────────

const namePart = z.string().max(100).optional()
  .transform((v) => (v ? sanitizeText(v.trim()) : undefined));

const registrationFields = z.object({
  firstName: namePart,
  lastName: namePart,
  // `name` remains accepted for backward compatibility (older clients, API
  // consumers); when firstName+lastName are supplied the server composes the
  // display name itself so clients cannot inject arbitrary name strings.
  name: z.string().max(255).optional().transform((v) => (v ? sanitizeText(v.trim()) : undefined)),
  email: z.string().email('Valid email required').max(255).transform((v) => v.toLowerCase().trim()),
  phone: z.string().max(20).optional().transform((v) => v ? sanitizeText(v.trim()) : undefined),
  address: z.string().max(500).optional().transform((v) => v ? sanitizeText(v.trim()) : undefined),
  password: z.string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password too long')
    .regex(/[a-zA-Z]/, 'Password must contain at least one letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  confirmPassword: z.string(),
});

// Derive the stored display name: "firstName lastName" when both parts are
// given, otherwise the legacy free-text `name`. Output is always a string so
// downstream code never sees undefined; emptiness is rejected by the refine.
function composeRegistrationName<T extends { firstName?: string; lastName?: string; name?: string }>(
  data: T,
): T & { name: string } {
  const composed = [data.firstName, data.lastName].filter(Boolean).join(' ').trim();
  return { ...data, name: composed || data.name || '' };
}

const registerSchema = registrationFields
  .transform(composeRegistrationName)
  .refine(
    (data) => data.password === data.confirmPassword,
    { message: 'Passwords do not match', path: ['confirmPassword'] },
  )
  .refine(
    (data) => data.name.length > 0,
    { message: 'Name is required', path: ['name'] },
  );
const verifyRegistrationSchema = registrationFields
  .extend({
    verificationCode: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
  })
  .transform(composeRegistrationName)
  .refine(
    (data) => data.password === data.confirmPassword,
    { message: 'Passwords do not match', path: ['confirmPassword'] },
  )
  .refine(
    (data) => data.name.length > 0,
    { message: 'Name is required', path: ['name'] },
  );

const loginSchema = z.object({
  email: z.string().email().max(255).transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1).max(128),
});

const passwordResetRequestSchema = z.object({
  email: z.string().email('Valid email required').max(255).transform((v) => v.toLowerCase().trim()),
});

const passwordResetConfirmSchema = z.object({
  email: z.string().email('Valid email required').max(255).transform((v) => v.toLowerCase().trim()),
  verificationCode: z.string().regex(/^\d{6}$/, 'Enter the 6-digit reset code'),
  password: z.string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password too long')
    .regex(/[a-zA-Z]/, 'Password must contain at least one letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  confirmPassword: z.string(),
}).refine(
  (data) => data.password === data.confirmPassword,
  { message: 'Passwords do not match', path: ['confirmPassword'] },
);

const RESET_LINK_TTL_MS = 15 * 60 * 1000; // single-use link lives 15 minutes
const TEMP_PASSWORD_RESEND_COOLDOWN_MS = 60 * 1000;

const passwordResetLinkSchema = z.object({
  token: z.string().min(10, 'Reset token is required').max(300),
  password: z.string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password too long')
    .regex(/[a-zA-Z]/, 'Password must contain at least one letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  confirmPassword: z.string(),
}).refine(
  (data) => data.password === data.confirmPassword,
  { message: 'Passwords do not match', path: ['confirmPassword'] },
);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword: z.string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password too long')
    .regex(/[a-zA-Z]/, 'Password must contain at least one letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  confirmPassword: z.string(),
}).refine(
  (data) => data.newPassword === data.confirmPassword,
  { message: 'Passwords do not match', path: ['confirmPassword'] },
);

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

function hashPasswordResetCode(userId: string, email: string, code: string): string {
  return crypto.createHmac('sha256', getSecret()).update(`password-reset:${userId}:${email}:${code}`).digest('hex');
}

// ─── Single-use reset link ───────────────────────────────────────────────────
// The emailed link carries an opaque token `userId.random`; only its HMAC is
// stored, it expires after 15 minutes, and it is burned (row deleted) on use.

function createResetLinkToken(userId: string): string {
  return `${userId}.${crypto.randomBytes(32).toString('base64url')}`;
}

function hashResetLinkToken(token: string): string {
  return crypto.createHmac('sha256', getSecret()).update(`reset-link:${token}`).digest('hex');
}

function resetLinkUrl(token: string): string {
  return `${frontendBaseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
}

type PasswordResetIssueStatus = 'sent' | 'cooldown' | 'inactive' | 'email_not_configured' | 'delivery_failed';

interface PasswordResetIssueResult {
  status: PasswordResetIssueStatus;
  reset: { lastSentAt: Date; expiresAt: Date; attempts: number } | null;
  retryAfterSeconds: number;
}

async function issueFrontendPasswordReset(user: {
  id: string;
  name: string;
  email: string;
  active: boolean;
}): Promise<PasswordResetIssueResult> {
  if (!user.active) {
    return { status: 'inactive', reset: null, retryAfterSeconds: 0 };
  }
  if (!isEmailDeliveryConfigured()) {
    return { status: 'email_not_configured', reset: null, retryAfterSeconds: 0 };
  }

  const now = new Date();
  const existing = await prisma.frontendPasswordReset.findUnique({
    where: { userId: user.id },
    select: { lastSentAt: true, expiresAt: true, attempts: true },
  });
  const cooldownMs = emailVerificationLimits.resendCooldownMs;
  const canSend = !existing || now.getTime() - existing.lastSentAt.getTime() >= cooldownMs;

  if (!canSend && existing) {
    return {
      status: 'cooldown',
      reset: { lastSentAt: existing.lastSentAt, expiresAt: existing.expiresAt, attempts: existing.attempts },
      retryAfterSeconds: Math.max(1, Math.ceil((existing.lastSentAt.getTime() + cooldownMs - now.getTime()) / 1000)),
    };
  }

  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  const codeHash = hashPasswordResetCode(user.id, user.email, code);
  const expiresAt = new Date(now.getTime() + emailVerificationLimits.lifetimeMs);

  // Single-use reset link — shorter-lived than the OTP, stored hashed only.
  const linkToken = createResetLinkToken(user.id);
  const linkTokenHash = hashResetLinkToken(linkToken);
  const linkExpiresAt = new Date(now.getTime() + RESET_LINK_TTL_MS);

  await prisma.frontendPasswordReset.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id, codeHash, expiresAt, attempts: 0, lastSentAt: now,
      linkTokenHash, linkExpiresAt, linkUsedAt: null,
    },
    update: {
      codeHash, expiresAt, attempts: 0, lastSentAt: now,
      linkTokenHash, linkExpiresAt, linkUsedAt: null,
    },
  });

  try {
    await sendPasswordResetEmail(user.email, user.name, code, resetLinkUrl(linkToken));
    return { status: 'sent', reset: { lastSentAt: now, expiresAt, attempts: 0 }, retryAfterSeconds: 0 };
  } catch (err) {
    await prisma.frontendPasswordReset.deleteMany({ where: { userId: user.id } });
    console.error(
      '[frontendAuth] password reset email delivery failed:',
      err instanceof Error ? err.message : 'Unknown SMTP error',
    );
    return { status: 'delivery_failed', reset: null, retryAfterSeconds: 0 };
  }
}

// ─── Admin-issued temporary password ─────────────────────────────────────────
// Shared by POST /admin/:id/temp-password and PUT /admin/:id/unlock. The temp
// password is generated server-side, emailed to the user (never shown to the
// admin or stored in plaintext), and the account is flagged mustChangePassword
// so the user must set a new password on next login. Unlocking also clears the
// failed-login lockout inside the same transaction.

type TempPasswordStatus = 'sent' | 'cooldown' | 'inactive' | 'email_not_configured' | 'delivery_failed';

interface TempPasswordIssueResult {
  status: TempPasswordStatus;
  retryAfterSeconds: number;
  issuedAt: Date | null;
}

async function issueFrontendTempPassword(
  user: {
    id: string;
    name: string;
    email: string;
    active: boolean;
    lastTempPasswordAt: Date | null;
  },
  adminEmail: string,
  action: 'temp_password' | 'unlock',
): Promise<TempPasswordIssueResult> {
  if (!user.active) return { status: 'inactive', retryAfterSeconds: 0, issuedAt: null };
  if (!isEmailDeliveryConfigured()) return { status: 'email_not_configured', retryAfterSeconds: 0, issuedAt: null };

  const now = new Date();
  if (user.lastTempPasswordAt && now.getTime() - user.lastTempPasswordAt.getTime() < TEMP_PASSWORD_RESEND_COOLDOWN_MS) {
    return {
      status: 'cooldown',
      retryAfterSeconds: Math.max(1, Math.ceil(
        (user.lastTempPasswordAt.getTime() + TEMP_PASSWORD_RESEND_COOLDOWN_MS - now.getTime()) / 1000,
      )),
      issuedAt: null,
    };
  }

  const tempPassword = crypto.randomBytes(12).toString('base64url'); // 16 chars
  const loginUrl = `${frontendBaseUrl()}/`;

  // Send first: only mutate credentials once delivery is confirmed, so a mail
  // failure never leaves the user locked out with an unknown password.
  try {
    await sendTempPasswordEmail(user.email, user.name, tempPassword, loginUrl);
  } catch (err) {
    console.error('[frontendAuth] temp password email failed:', err instanceof Error ? err.message : err);
    return { status: 'delivery_failed', retryAfterSeconds: 0, issuedAt: null };
  }

  const passwordHash = await bcrypt.hash(tempPassword, BCRYPT_COST);
  await prisma.$transaction(async (tx) => {
    await tx.frontendUser.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustChangePassword: true,
        passwordChangedAt: now, // kills every existing session immediately
        failedLogins: 0,
        lockedUntil: null,
        lastTempPasswordAt: now,
      },
    });
    // Any outstanding OTP/link reset is now moot — burn it.
    await tx.frontendPasswordReset.deleteMany({ where: { userId: user.id } });
  });

  createAdminNotification({
    type: 'frontend_password_reset',
    title: action === 'unlock' ? 'Account unlocked' : 'Temporary password issued',
    message: `Admin ${adminEmail} ${action === 'unlock' ? 'unlocked' : 'issued a temporary password for'} frontend user ${user.id} (${user.email}) at ${now.toISOString()}. Result: email sent; user must change password on next login.`,
    link: '/users',
  });

  return { status: 'sent', retryAfterSeconds: 0, issuedAt: now };
}

function tempPasswordErrorResponse(res: Response, result: TempPasswordIssueResult, verb: string) {
  if (result.status === 'inactive') {
    res.status(400).json({ error: { code: 'USER_INACTIVE', message: 'Activate the account first.' } });
    return;
  }
  if (result.status === 'cooldown') {
    res.status(429).json({
      error: {
        code: 'RESEND_COOLDOWN',
        message: `Please wait ${result.retryAfterSeconds} seconds before ${verb} again.`,
        details: { retryAfterSeconds: [String(result.retryAfterSeconds)] },
      },
    });
    return;
  }
  if (result.status === 'delivery_failed') {
    res.status(502).json({ error: { code: 'EMAIL_DELIVERY_FAILED', message: 'Temporary password email could not be sent.' } });
    return;
  }
  res.status(503).json({ error: { code: 'EMAIL_NOT_CONFIGURED', message: 'Email delivery is not configured.' } });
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
  setFrontendSessionCookie(res, token);
  res.status(status).json({
    token,
    user: { id: user.id, name: user.name, email: user.email, phone: user.phone, avatarUrl: user.avatarUrl },
  });
}

router.get('/config', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ googleClientId: process.env.GOOGLE_CLIENT_ID || '' });
});

// ─── POST /logout — Clear the HttpOnly session cookie ────────────────────────
// Stateless JWTs cannot be revoked server-side; clearing the cookie ends the
// browser session. The legacy Bearer token (if any) is simply dropped by the
// client. Idempotent and safe to call while logged out.

router.post('/logout', (_req: Request, res: Response) => {
  clearFrontendSessionCookie(res);
  res.json({ ok: true });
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
      auditFrontendAuth(req, { group: 'register', result: 'failed', stage: 'request_code', reason: 'email_exists', email, name, userId: existing.id });
      res.status(409).json({ error: { code: 'EMAIL_EXISTS', message: 'An account with this email already exists' } });
      return;
    }

    const now = new Date();
    const priorCode = await prisma.frontendEmailVerification.findUnique({ where: { email } });
    if (priorCode && now.getTime() - priorCode.lastSentAt.getTime() < emailVerificationLimits.resendCooldownMs) {
      auditFrontendAuth(req, { group: 'register', result: 'failed', stage: 'request_code', reason: 'resend_cooldown', email, name });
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
      auditFrontendAuth(req, { group: 'register', result: 'failed', stage: 'request_code', reason: 'email_delivery_failed', email, name });
      res.status(503).json({ error: { code: 'EMAIL_DELIVERY_FAILED', message: 'Could not send the verification email. Please try again later.' } });
      return;
    }

    auditFrontendAuth(req, { group: 'register', result: 'success', stage: 'code_sent', email, name });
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
      auditFrontendAuth(req, { group: 'register', result: 'failed', stage: 'verify_code', reason: 'code_not_found', email, name });
      res.status(400).json({ error: { code: 'CODE_NOT_FOUND', message: 'Request a new verification code to continue.' } });
      return;
    }

    if (pending.expiresAt <= new Date()) {
      await prisma.frontendEmailVerification.delete({ where: { email } });
      auditFrontendAuth(req, { group: 'register', result: 'failed', stage: 'verify_code', reason: 'code_expired', email, name });
      res.status(400).json({ error: { code: 'CODE_EXPIRED', message: 'That code has expired. Request a new one.' } });
      return;
    }

    if (pending.attempts >= emailVerificationLimits.maxAttempts) {
      auditFrontendAuth(req, { group: 'register', result: 'failed', stage: 'verify_code', reason: 'too_many_code_attempts', email, name });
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
      auditFrontendAuth(req, {
        group: 'register', result: 'failed', stage: 'verify_code',
        reason: attempts >= emailVerificationLimits.maxAttempts ? 'too_many_code_attempts' : 'invalid_code',
        email, name, extra: { attempts },
      });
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
      auditFrontendAuth(req, { group: 'register', result: 'failed', stage: 'verify_code', reason: 'email_exists', email, name, userId: existing.id });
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

    auditFrontendAuth(req, { group: 'register', result: 'success', stage: 'account_created', email, name, userId: user.id });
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
    auditFrontendAuth(req, { group: 'google', result: 'failed', reason: 'invalid_credential' });
    res.status(401).json({ error: { code: 'INVALID_GOOGLE_CREDENTIAL', message: 'Google could not verify this account.' } });
    return;
  }

  try {
    let isNewGoogleUser = false;
    let user = await prisma.frontendUser.findUnique({ where: { googleId: identity.googleId } });
    if (user && user.email.toLowerCase() !== identity.email) {
      auditFrontendAuth(req, { group: 'google', result: 'failed', reason: 'email_mismatch', email: identity.email, name: identity.name, userId: user.id });
      res.status(401).json({ error: { code: 'INVALID_GOOGLE_CREDENTIAL', message: 'Google account details do not match.' } });
      return;
    }

    if (!user) {
      user = await prisma.frontendUser.findUnique({ where: { email: identity.email } });
      if (user?.googleId && user.googleId !== identity.googleId) {
        auditFrontendAuth(req, { group: 'google', result: 'failed', reason: 'account_linked_to_other_google', email: identity.email, name: identity.name, userId: user.id });
        res.status(409).json({ error: { code: 'GOOGLE_ACCOUNT_LINKED', message: 'This email is linked to another Google account.' } });
        return;
      }

      if (user) {
        user = await prisma.frontendUser.update({
          where: { id: user.id },
          data: { googleId: identity.googleId, emailVerified: true },
        });
      } else {
        isNewGoogleUser = true;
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
      auditFrontendAuth(req, { group: 'google', result: 'failed', reason: 'account_disabled', email: user.email, name: user.name, userId: user.id });
      res.status(403).json({ error: { code: 'ACCOUNT_DISABLED', message: 'Your account has been disabled. Please contact the administrator.' } });
      return;
    }

    // A temporary lockout must apply to every sign-in method, not just
    // password login — otherwise Google sign-in bypasses brute-force protection.
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      auditFrontendAuth(req, { group: 'google', result: 'failed', reason: 'account_locked', email: user.email, name: user.name, userId: user.id });
      res.status(423).json({
        error: {
          code: 'ACCOUNT_LOCKED',
          message: 'Your account is temporarily locked due to multiple failed sign-in attempts. Please try again later or contact the administrator.',
        },
      });
      return;
    }

    // A verified Google identity is stronger proof than an emailed temp
    // password: retire it (rotate to an unknown random hash) and clear the
    // forced-change flag so the emailed credential can't be reused later.
    if (user.mustChangePassword) {
      user = await prisma.frontendUser.update({
        where: { id: user.id },
        data: {
          passwordHash: await bcrypt.hash(crypto.randomBytes(48).toString('base64url'), BCRYPT_COST),
          mustChangePassword: false,
          passwordChangedAt: new Date(),
        },
      });
    }

    auditFrontendAuth(req, {
      group: 'google', result: 'success', method: 'google',
      email: user.email, name: user.name, userId: user.id,
      extra: { newUser: isNewGoogleUser },
    });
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
      auditFrontendAuth(req, { group: 'login', result: 'failed', reason: 'unknown_user', email });
      res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
      return;
    }

    if (!user.emailVerified) {
      auditFrontendAuth(req, { group: 'login', result: 'failed', reason: 'email_not_verified', email, name: user.name, userId: user.id });
      res.status(403).json({
        error: { code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email address before signing in.' },
      });
      return;
    }

    // Check if account is deactivated by admin
    if (!user.active) {
      auditFrontendAuth(req, { group: 'login', result: 'failed', reason: 'account_disabled', email, name: user.name, userId: user.id });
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
      auditFrontendAuth(req, { group: 'login', result: 'failed', reason: 'account_locked', email, name: user.name, userId: user.id });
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

      auditFrontendAuth(req, {
        group: 'login', result: 'failed', reason: 'invalid_credentials',
        email, name: user.name, userId: user.id,
        extra: { attempts: newFailed, locked: newFailed >= MAX_FAILED_ATTEMPTS },
      });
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

    auditFrontendAuth(req, { group: 'login', result: 'success', method: 'password', email, name: user.name, userId: user.id });
    const token = signToken({ userId: user.id, email: user.email, name: user.name });
    setFrontendSessionCookie(res, token);

    res.json({
      token,
      user: {
        id: user.id, name: user.name, email: user.email,
        phone: user.phone, avatarUrl: user.avatarUrl,
        mustChangePassword: user.mustChangePassword,
      },
    });
  } catch (err) {
    console.error('[frontendAuth] login error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Login failed' } });
  }
});

// ─── POST /password-reset/request — Email a reset code without revealing accounts ─

router.post('/password-reset/request', requestVerificationLimiter, authLimiter, async (req: Request, res: Response) => {
  const parsed = passwordResetRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors } });
    return;
  }

  if (!isEmailDeliveryConfigured()) {
    res.status(503).json({
      error: { code: 'EMAIL_NOT_CONFIGURED', message: 'Password reset email is not configured. Please try again later.' },
    });
    return;
  }

  try {
    const { email } = parsed.data;
    const user = await prisma.frontendUser.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, active: true },
    });

    if (user?.active) {
      await issueFrontendPasswordReset(user);
      auditFrontendAuth(req, { group: 'password_reset', result: 'success', stage: 'code_sent', email, name: user.name, userId: user.id });
    }

    res.status(202).json({
      message: 'If an account with that email exists, a password reset code has been sent.',
    });
  } catch (err) {
    console.error('[frontendAuth] password reset request failed:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Could not process password reset.' } });
  }
});

// ─── POST /password-reset/confirm — Verify OTP and set a new password ─────────

router.post('/password-reset/confirm', authLimiter, async (req: Request, res: Response) => {
  const parsed = passwordResetConfirmSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors } });
    return;
  }

  const { email, verificationCode, password } = parsed.data;

  try {
    const user = await prisma.frontendUser.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, active: true },
    });

    const invalidCode = () => res.status(400).json({
      error: { code: 'INVALID_CODE', message: 'The reset code is incorrect or has expired.' },
    });

    if (!user?.active) {
      auditFrontendAuth(req, { group: 'password_reset', result: 'failed', stage: 'confirm', reason: 'unknown_or_disabled_user', email });
      invalidCode();
      return;
    }

    const reset = await prisma.frontendPasswordReset.findUnique({ where: { userId: user.id } });
    if (!reset) {
      auditFrontendAuth(req, { group: 'password_reset', result: 'failed', stage: 'confirm', reason: 'no_reset_requested', email, name: user.name, userId: user.id });
      invalidCode();
      return;
    }

    if (reset.expiresAt <= new Date()) {
      await prisma.frontendPasswordReset.deleteMany({ where: { userId: user.id } });
      auditFrontendAuth(req, { group: 'password_reset', result: 'failed', stage: 'confirm', reason: 'code_expired', email, name: user.name, userId: user.id });
      res.status(400).json({ error: { code: 'CODE_EXPIRED', message: 'That reset code has expired. Request a new one.' } });
      return;
    }

    if (reset.attempts >= emailVerificationLimits.maxAttempts) {
      await prisma.frontendPasswordReset.deleteMany({ where: { userId: user.id } });
      auditFrontendAuth(req, { group: 'password_reset', result: 'failed', stage: 'confirm', reason: 'too_many_code_attempts', email, name: user.name, userId: user.id });
      res.status(429).json({ error: { code: 'TOO_MANY_CODE_ATTEMPTS', message: 'Too many incorrect codes. Request a new code.' } });
      return;
    }

    const storedHash = Buffer.from(reset.codeHash, 'hex');
    const submittedHash = Buffer.from(hashPasswordResetCode(user.id, user.email, verificationCode), 'hex');
    if (storedHash.length !== submittedHash.length || !crypto.timingSafeEqual(storedHash, submittedHash)) {
      const updated = await prisma.frontendPasswordReset.update({
        where: { userId: user.id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
      });
      const tooMany = updated.attempts >= emailVerificationLimits.maxAttempts;
      if (tooMany) {
        await prisma.frontendPasswordReset.deleteMany({ where: { userId: user.id } });
      }
      auditFrontendAuth(req, {
        group: 'password_reset', result: 'failed', stage: 'confirm',
        reason: tooMany ? 'too_many_code_attempts' : 'invalid_code',
        email, name: user.name, userId: user.id, extra: { attempts: updated.attempts },
      });
      if (tooMany) {
        res.status(429).json({ error: { code: 'TOO_MANY_CODE_ATTEMPTS', message: 'Too many incorrect codes. Request a new code.' } });
      } else {
        invalidCode();
      }
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    await prisma.$transaction(async (tx) => {
      await tx.frontendPasswordReset.deleteMany({ where: { userId: user.id } });
      await tx.frontendUser.update({
        where: { id: user.id },
        data: {
          passwordHash,
          emailVerified: true,
          failedLogins: 0,
          lockedUntil: null,
          passwordChangedAt: new Date(),
          mustChangePassword: false,
        },
      });
    });

    auditFrontendAuth(req, { group: 'password_reset', result: 'success', stage: 'completed', email, name: user.name, userId: user.id });
    res.json({ message: 'Password updated successfully. Please log in.' });
  } catch (err) {
    console.error('[frontendAuth] password reset confirm failed:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Could not reset password.' } });
  }
});

// ─── POST /password-reset/confirm-link — Single-use emailed reset link ────────

router.post('/password-reset/confirm-link', authLimiter, async (req: Request, res: Response) => {
  const parsed = passwordResetLinkSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors } });
    return;
  }

  const { token, password } = parsed.data;
  const invalidLink = () => res.status(400).json({
    error: { code: 'INVALID_LINK', message: 'This reset link is invalid or has already been used.' },
  });

  try {
    // Token format: `<userId>.<random>` — the userId prefix only locates the
    // row; the HMAC comparison is what actually authenticates the link.
    const dot = token.indexOf('.');
    if (dot <= 0) { invalidLink(); return; }
    const userId = token.slice(0, dot);

    // Disabled accounts must not be able to rotate credentials via a link
    // issued before they were disabled.
    const linkUser = await prisma.frontendUser.findUnique({
      where: { id: userId },
      select: { id: true, active: true },
    });
    if (!linkUser?.active) { invalidLink(); return; }

    const reset = await prisma.frontendPasswordReset.findUnique({ where: { userId } });
    if (!reset?.linkTokenHash || !reset.linkExpiresAt || reset.linkUsedAt) {
      invalidLink();
      return;
    }
    if (reset.linkExpiresAt <= new Date()) {
      res.status(400).json({ error: { code: 'LINK_EXPIRED', message: 'This reset link has expired. Request a new one.' } });
      return;
    }

    const storedHash = Buffer.from(reset.linkTokenHash, 'hex');
    const submittedHash = Buffer.from(hashResetLinkToken(token), 'hex');
    if (storedHash.length !== submittedHash.length || !crypto.timingSafeEqual(storedHash, submittedHash)) {
      invalidLink();
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    await prisma.$transaction(async (tx) => {
      // Deleting the row burns both the link and any outstanding OTP.
      await tx.frontendPasswordReset.deleteMany({ where: { userId } });
      await tx.frontendUser.update({
        where: { id: userId },
        data: {
          passwordHash,
          emailVerified: true,
          failedLogins: 0,
          lockedUntil: null,
          passwordChangedAt: new Date(),
          mustChangePassword: false,
        },
      });
    });

    res.json({ message: 'Password updated successfully. Please log in.' });
  } catch (err) {
    console.error('[frontendAuth] password reset link confirm failed:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Could not reset password.' } });
  }
});

// ─── POST /change-password — Authenticated password change ───────────────────
// Also the forced-change endpoint for accounts flagged mustChangePassword
// after an admin-issued temporary password.

router.post('/change-password', authLimiter, async (req: Request, res: Response) => {
  const user = await resolveFrontendUser(req);
  if (!user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Login is required' } });
    return;
  }

  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors } });
    return;
  }

  const { currentPassword, newPassword } = parsed.data;

  try {
    const record = await prisma.frontendUser.findUnique({
      where: { id: user.id },
      select: {
        id: true, name: true, email: true, phone: true, address: true,
        avatarUrl: true, passwordHash: true, active: true,
      },
    });
    if (!record?.active) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Account is not active' } });
      return;
    }

    const valid = await bcrypt.compare(currentPassword, record.passwordHash);
    if (!valid) {
      res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Current password is incorrect' } });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'New password must be different from the current one' } });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    await prisma.frontendUser.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
        failedLogins: 0,
        lockedUntil: null,
      },
    });

    // passwordChangedAt invalidates the caller's token, so issue a fresh one.
    respondWithFrontendUser(res, record);
  } catch (err) {
    console.error('[frontendAuth] change-password error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Could not change password' } });
  }
});

// ─── GET /me — Get current user profile ──────────────────────────────────────

router.get('/me', async (req: Request, res: Response) => {
  const user = await resolveFrontendUser(req);
  if (!user) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } });
    return;
  }

  // Session migration: a client still presenting a legacy Bearer token gets
  // the same session re-issued as an HttpOnly cookie so the token can be
  // dropped from browser storage on the next page load.
  const bearer = req.headers.authorization;
  if (bearer?.startsWith('Bearer ')) {
    setFrontendSessionCookie(res, bearer.slice(7));
  }

  try {
    const profile = await prisma.frontendUser.findUnique({
      where: { id: user.id },
      select: { id: true, name: true, email: true, phone: true, address: true, avatarUrl: true, createdAt: true, mustChangePassword: true },
    });
    if (!profile) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } }); return; }
    res.json(profile);
  } catch (err) {
    console.error('[frontendAuth] GET /me error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Could not load profile' } });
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

const frontendUserAdminSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  address: true,
  active: true,
  failedLogins: true,
  lockedUntil: true,
  createdAt: true,
  updatedAt: true,
  mustChangePassword: true,
  lastTempPasswordAt: true,
  passwordReset: {
    select: { lastSentAt: true, expiresAt: true, attempts: true },
  },
} as const;

router.get('/admin/list', requireAuth, requirePermission('users', 'view'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.pageSize as string) || 20));
    const search = (req.query.search as string || '').trim();
    const activeParam = req.query.active;
    const offset = (page - 1) * pageSize;

    const where: Record<string, unknown> = {};
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { email: { contains: search } },
        { phone: { contains: search } },
      ];
    }
    if (activeParam === 'true' || activeParam === 'false') {
      where.active = activeParam === 'true';
    }

    const [data, total] = await Promise.all([
      prisma.frontendUser.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: pageSize,
        select: frontendUserAdminSelect,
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

router.put('/admin/:id/toggle', requireAuth, requirePermission('users', 'edit'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await prisma.frontendUser.findUnique({ where: { id: req.params.id as string } });
    if (!user) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } }); return; }

    const updated = await prisma.frontendUser.update({
      where: { id: user.id },
      data: { active: !user.active },
      select: { id: true, name: true, email: true, active: true },
    });

    audit(req, updated.active ? 'frontendUser.activate' : 'frontendUser.deactivate', {
      entity: { type: 'frontend_user', id: user.id, label: user.email },
      metadata: { name: user.name },
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to update user' } });
  }
});

// ─── Admin: PUT /admin/:id/unlock — Unlock + email a one-time temp password ──
// Unlocking clears the failed-login lockout AND issues a temporary password
// (same secure flow as /admin/:id/temp-password): generated server-side,
// emailed to the user with their account email and the login URL, never shown
// to the admin. The user must set a new password on next login.

router.put('/admin/:id/unlock', requireAuth, requirePermission('users', 'edit'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await prisma.frontendUser.findUnique({
      where: { id: req.params.id as string },
      select: frontendUserAdminSelect,
    });
    if (!user) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } }); return; }
    if (!user.active) {
      res.status(400).json({ error: { code: 'USER_INACTIVE', message: 'Activate the account before unlocking.' } });
      return;
    }

    const result = await issueFrontendTempPassword(user, req.user!.email, 'unlock');
    if (result.status === 'sent') {
      const { passwordReset: _pr, ...safeUser } = user;
      audit(req, 'frontendUser.unlock', { entity: { type: 'frontend_user', id: user.id, label: user.email }, metadata: { name: user.name } });
      res.json({
        message: 'User unlocked. A temporary password was emailed to them — they must set a new password on next login.',
        user: { ...safeUser, passwordReset: null, mustChangePassword: true, lastTempPasswordAt: result.issuedAt!.toISOString() },
      });
      return;
    }
    tempPasswordErrorResponse(res, result, 'unlocking');
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to unlock user' } });
  }
});

// ─── Admin: POST /admin/:id/password-reset — Trigger/resend reset email ──────

router.post('/admin/:id/password-reset', requireAuth, requirePermission('users', 'edit'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await prisma.frontendUser.findUnique({
      where: { id: req.params.id as string },
      select: frontendUserAdminSelect,
    });
    if (!user) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } }); return; }
    if (!user.active) {
      res.status(400).json({ error: { code: 'USER_INACTIVE', message: 'Activate the account before sending a password reset.' } });
      return;
    }
    if (!isEmailDeliveryConfigured()) {
      res.status(503).json({ error: { code: 'EMAIL_NOT_CONFIGURED', message: 'Password reset email is not configured.' } });
      return;
    }

    const result = await issueFrontendPasswordReset(user);
    if (result.status === 'sent') {
      createAdminNotification({
        type: 'frontend_password_reset',
        title: 'Password reset sent',
        message: `Admin ${req.user!.email} triggered a password reset for frontend user ${user.id} (${user.email}) at ${new Date().toISOString()}. Result: reset email sent.`,
        link: '/users',
      });
      audit(req, 'frontendUser.password_reset', { entity: { type: 'frontend_user', id: user.id, label: user.email }, metadata: { name: user.name } });
      res.status(202).json({
        message: 'Password reset email sent',
        user: { ...user, passwordReset: result.reset },
      });
      return;
    }
    if (result.status === 'cooldown') {
      res.status(429).json({
        error: {
          code: 'RESEND_COOLDOWN',
          message: `Please wait ${result.retryAfterSeconds} seconds before resending.`,
          details: { retryAfterSeconds: [String(result.retryAfterSeconds)] },
        },
      });
      return;
    }
    if (result.status === 'delivery_failed') {
      res.status(502).json({ error: { code: 'EMAIL_DELIVERY_FAILED', message: 'Password reset email could not be sent. Please try again later.' } });
      return;
    }

    res.status(503).json({ error: { code: 'EMAIL_NOT_CONFIGURED', message: 'Password reset email is not configured.' } });
  } catch (err) {
    console.error('[frontendAuth] admin password reset error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to send password reset' } });
  }
});

// ─── Admin: POST /admin/:id/temp-password — Email a one-time temp password ────
// The temp password is generated server-side, emailed to the user (never
// shown to the admin or stored in plaintext), and the account is flagged
// mustChangePassword so the user must set a new password on next login.

router.post('/admin/:id/temp-password', requireAuth, requirePermission('users', 'edit'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await prisma.frontendUser.findUnique({
      where: { id: req.params.id as string },
      select: frontendUserAdminSelect,
    });
    if (!user) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } }); return; }
    if (!user.active) {
      res.status(400).json({ error: { code: 'USER_INACTIVE', message: 'Activate the account before issuing a temporary password.' } });
      return;
    }

    const result = await issueFrontendTempPassword(user, req.user!.email, 'temp_password');
    if (result.status === 'sent') {
      const { passwordReset: _pr, ...safeUser } = user;
      audit(req, 'frontendUser.temp_password', { entity: { type: 'frontend_user', id: user.id, label: user.email }, metadata: { name: user.name } });
      res.status(202).json({
        message: 'Temporary password emailed to the user. They must set a new password on next login.',
        user: { ...safeUser, passwordReset: null, mustChangePassword: true, lastTempPasswordAt: result.issuedAt!.toISOString() },
      });
      return;
    }
    tempPasswordErrorResponse(res, result, 'issuing another temporary password');
  } catch (err) {
    console.error('[frontendAuth] admin temp password error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to issue temporary password' } });
  }
});

// ─── Admin: DELETE /admin/:id — Delete frontend user ─────────────────────────

router.delete('/admin/:id', requireAuth, requirePermission('users', 'delete'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await prisma.frontendUser.findUnique({ where: { id: req.params.id as string } });
    if (!user) { res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } }); return; }

    await prisma.frontendUser.delete({ where: { id: user.id } });
    audit(req, 'frontendUser.delete', { entity: { type: 'frontend_user', id: user.id, label: user.email }, metadata: { name: user.name } });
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
router.get('/admin/family-audit/users', requireAuth, requirePermission('familyAudit', 'view'), async (_req: AuthenticatedRequest, res: Response) => {
  try {
    // Orphan-safe: audit rows can outlive their user (legacy data predates the
    // FK cascade), and Prisma `include` throws on a missing required relation.
    // Fetch userIds first, then resolve users in a second query.
    const rows = await prisma.frontendObituaryFamilyAudit.findMany({
      distinct: ['userId'],
      select: { userId: true },
    });
    const users = rows.length
      ? await prisma.frontendUser.findMany({
          where: { id: { in: rows.map((r) => r.userId) } },
          select: { id: true, name: true, email: true },
        })
      : [];
    res.json({
      data: users.sort((a, b) => a.name.localeCompare(b.name)),
    });
  } catch (err) {
    console.error('[frontendAuth] admin/family-audit/users error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load audit users', detail: err instanceof Error ? err.message : 'unknown' } });
  }
});

// GET /admin/family-audit — paginated audit entries with user info (CMS admin)
// Query params: page, pageSize, userId, action (CREATED|UPDATED|DELETED), q (keyword)
router.get('/admin/family-audit', requireAuth, requirePermission('familyAudit', 'view'), async (req: AuthenticatedRequest, res: Response) => {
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
      }),
      prisma.frontendObituaryFamilyAudit.count({ where }),
    ]);

    // Resolve users separately so orphaned audit rows (user deleted) still
    // render with user: null instead of failing the whole query.
    const userIds = [...new Set(rows.map((r) => r.userId))];
    const users = userIds.length
      ? await prisma.frontendUser.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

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
        user: userMap.get(r.userId) ?? null,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    });
  } catch (err) {
    console.error('[frontendAuth] admin/family-audit error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load audit trail', detail: err instanceof Error ? err.message : 'unknown' } });
  }
});

// GET /admin/family-details — list saved family entries across users (CMS admin)
router.get('/admin/family-details', requireAuth, requirePermission('familyAudit', 'view'), async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const rows = await prisma.frontendObituaryFamily.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
    const userIds = [...new Set(rows.map((r) => r.userId))];
    const users = userIds.length
      ? await prisma.frontendUser.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u]));
    res.json({
      data: rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        label: r.label,
        version: r.version,
        updatedAt: r.updatedAt,
        data: parseFamilyData(r.data),
        user: userMap.get(r.userId) ?? null,
      })),
    });
  } catch (err) {
    console.error('[frontendAuth] admin/family-details error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to list family details', detail: err instanceof Error ? err.message : 'unknown' } });
  }
});

// DELETE /admin/family-audit/:id — remove one family-details audit entry.
// Restricted to the ADMIN role: audit rows are compliance data, so deletion
// must never be available to editors/authors or permission-matrix roles.
router.delete('/admin/family-audit/:id', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = String(req.params.id ?? '').slice(0, 30);
    const existing = await prisma.frontendObituaryFamilyAudit.findUnique({
      where: { id },
      select: { id: true, label: true, userId: true, action: true },
    });
    if (!existing) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Audit entry not found' } });
      return;
    }
    await prisma.frontendObituaryFamilyAudit.delete({ where: { id } });
    audit(req, 'familyAudit.delete', {
      entity: { type: 'frontend_obituary_family_audit', id, label: existing.label ?? undefined },
      metadata: { userId: existing.userId, action: existing.action },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[frontendAuth] admin/family-audit DELETE error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to delete audit entry' } });
  }
});

// GET /admin/frontend-auth-events — paginated public auth audit trail (CMS admin)
// Covers sign-in/sign-up attempts by public-site users, including unknown and
// blocked accounts. Query params: page, pageSize, q (email/name/ip/action),
// group (login|register|google|password_reset), result (success|failed).
router.get('/admin/frontend-auth-events', requireAuth, requirePermission('familyAudit', 'view'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string) || 25));
    const q = (req.query.q as string || '').trim().slice(0, 200);
    const group = (req.query.group as string || '').trim();
    const result = (req.query.result as string || '').trim();
    const offset = (page - 1) * pageSize;

    const and: Prisma.AuditLogWhereInput[] = [{ action: { startsWith: 'frontendAuth.' } }];
    if (['login', 'register', 'google', 'password_reset'].includes(group)) {
      and.push({ action: { startsWith: `frontendAuth.${group}.` } });
    }
    if (result === 'success' || result === 'failed') {
      and.push({ action: { endsWith: `.${result}` } });
    }
    if (q) {
      and.push({
        OR: [
          { actorEmail: { contains: q } },
          { actorName: { contains: q } },
          { entityLabel: { contains: q } },
          { ipAddress: { contains: q } },
          { action: { contains: q } },
        ],
      });
    }
    const where: Prisma.AuditLogWhereInput = { AND: and };

    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: pageSize,
        select: {
          id: true,
          action: true,
          actorEmail: true,
          actorName: true,
          actorRole: true,
          entityType: true,
          entityId: true,
          entityLabel: true,
          ipAddress: true,
          userAgent: true,
          device: true,
          metadata: true,
          createdAt: true,
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    res.json({
      data: rows.map((r) => ({
        id: r.id,
        action: r.action,
        actorEmail: r.actorEmail,
        actorName: r.actorName,
        actorRole: r.actorRole,
        entityType: r.entityType,
        entityId: r.entityId,
        entityLabel: r.entityLabel,
        ipAddress: r.ipAddress,
        userAgent: r.userAgent,
        device: r.device,
        metadata: r.metadata,
        createdAt: r.createdAt,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    });
  } catch (err) {
    console.error('[frontendAuth] admin/frontend-auth-events error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load auth audit events', detail: err instanceof Error ? err.message : 'unknown' } });
  }
});

// DELETE /admin/frontend-auth-events/:id — remove one frontend auth audit row.
// ADMIN role only, and only rows in the frontendAuth.* namespace can be
// deleted — CMS audit entries are never touched through this endpoint.
router.delete('/admin/frontend-auth-events/:id', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = String(req.params.id ?? '').slice(0, 30);
    const existing = await prisma.auditLog.findUnique({
      where: { id },
      select: { id: true, action: true, actorEmail: true, entityLabel: true },
    });
    if (!existing || !existing.action.startsWith('frontendAuth.')) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Auth event not found' } });
      return;
    }
    await prisma.auditLog.delete({ where: { id } });
    audit(req, 'auditLog.delete', {
      entity: { type: 'audit_log', id, label: existing.actorEmail ?? existing.entityLabel ?? undefined },
      metadata: { deletedAction: existing.action },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[frontendAuth] admin/frontend-auth-events DELETE error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to delete auth event' } });
  }
});

export default router;

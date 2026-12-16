import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  findUser: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  findVerification: vi.fn(),
  createVerification: vi.fn(),
  updateManyVerifications: vi.fn(),
  updateVerification: vi.fn(),
  deleteVerification: vi.fn(),
  deleteManyVerifications: vi.fn(),
  findPasswordReset: vi.fn(),
  upsertPasswordReset: vi.fn(),
  updatePasswordReset: vi.fn(),
  deleteManyPasswordResets: vi.fn(),
  transaction: vi.fn(),
  sendEmail: vi.fn(),
  sendPasswordReset: vi.fn(),
  sendTempPassword: vi.fn(),
  emailConfigured: vi.fn(),
  verifyGoogle: vi.fn(),
  auditLogCreate: vi.fn(),
}));

vi.mock('../lib/prisma', () => ({
  prisma: {
    frontendUser: {
      findUnique: mocks.findUser,
      create: mocks.createUser,
      update: mocks.updateUser,
    },
    frontendEmailVerification: {
      findUnique: mocks.findVerification,
      create: mocks.createVerification,
      updateMany: mocks.updateManyVerifications,
      update: mocks.updateVerification,
      delete: mocks.deleteVerification,
      deleteMany: mocks.deleteManyVerifications,
    },
    frontendPasswordReset: {
      findUnique: mocks.findPasswordReset,
      upsert: mocks.upsertPasswordReset,
      update: mocks.updatePasswordReset,
      deleteMany: mocks.deleteManyPasswordResets,
    },
    $transaction: mocks.transaction,
    auditLog: {
      create: mocks.auditLogCreate,
    },
  },
}));

vi.mock('../lib/emailVerification', () => ({
  emailVerificationLimits: {
    lifetimeMs: 10 * 60 * 1000,
    resendCooldownMs: 60 * 1000,
    maxAttempts: 5,
  },
  isEmailDeliveryConfigured: mocks.emailConfigured,
  sendSignupVerificationEmail: mocks.sendEmail,
  sendPasswordResetEmail: mocks.sendPasswordReset,
  sendTempPasswordEmail: mocks.sendTempPassword,
  frontendBaseUrl: () => 'https://oorumuravum.com',
}));

vi.mock('../lib/googleIdentity', () => ({
  verifyGoogleIdentity: mocks.verifyGoogle,
}));

vi.mock('bcrypt', () => ({
  default: {
    hash: vi.fn().mockResolvedValue('hashed-password'),
    compare: vi.fn(),
  },
}));

import frontendAuthRouter from './frontendAuth';
import { getFrontendJwtSecret } from '../lib/frontendUserAuth';

vi.mock('express-rate-limit', () => ({
  default: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/public-auth', frontendAuthRouter);
  return app;
}

const registration = {
  name: 'Test User',
  email: 'test@example.com',
  phone: '+94771234567',
  password: 'Testpass123',
  confirmPassword: 'Testpass123',
};

const testUser = {
  id: 'frontend-user-1',
  name: registration.name,
  email: registration.email,
  phone: registration.phone,
  avatarUrl: null,
  active: true,
  googleId: null,
};

function adminToken(role = 'ADMIN') {
  return jwt.sign({ userId: 'admin-user-1', email: 'admin@example.com', role }, process.env.JWT_SECRET!);
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.JWT_SECRET = 'test-jwt-secret-for-auth-tests';
  process.env.SMTP_USER = 'sender@example.com';
  process.env.SMTP_PASS = 'test-only-password';
  process.env.GOOGLE_CLIENT_ID = 'test-client-id';
  mocks.findUser.mockResolvedValue(null);
  mocks.findVerification.mockResolvedValue(null);
  mocks.createVerification.mockResolvedValue({});
  mocks.updateManyVerifications.mockResolvedValue({ count: 1 });
  mocks.sendEmail.mockResolvedValue(undefined);
  mocks.emailConfigured.mockReturnValue(true);
  mocks.deleteVerification.mockResolvedValue({});
  mocks.deleteManyVerifications.mockResolvedValue({ count: 1 });
  mocks.findPasswordReset.mockResolvedValue(null);
  mocks.upsertPasswordReset.mockResolvedValue({});
  mocks.updatePasswordReset.mockResolvedValue({ attempts: 1 });
  mocks.deleteManyPasswordResets.mockResolvedValue({ count: 1 });
  mocks.sendPasswordReset.mockResolvedValue(undefined);
  mocks.sendTempPassword.mockResolvedValue(undefined);
  mocks.auditLogCreate.mockResolvedValue({});
});

describe('public account email verification', () => {
  it('sends an OTP without exposing it in the response', async () => {
    const app = createApp();
    const response = await request(app)
      .post('/api/public-auth/register/request-code')
      .send(registration);

    expect(response.status).toBe(202);
    expect(response.body.message).toMatch(/Verification code sent/);
    expect(response.body).not.toHaveProperty('code');
    expect(mocks.sendEmail).toHaveBeenCalledOnce();
    expect(mocks.sendEmail.mock.calls[0][0]).toBe(registration.email);
    expect(mocks.sendEmail.mock.calls[0][2]).toMatch(/^\d{6}$/);
    expect(mocks.createVerification).toHaveBeenCalledOnce();
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it('composes the greeting name from firstName and lastName', async () => {
    const app = createApp();
    const { name: _name, ...withoutName } = registration;
    const response = await request(app)
      .post('/api/public-auth/register/request-code')
      .send({ ...withoutName, firstName: 'Kumar', lastName: '  Subramaniam  ' });

    expect(response.status).toBe(202);
    expect(mocks.sendEmail).toHaveBeenCalledOnce();
    expect(mocks.sendEmail.mock.calls[0][1]).toBe('Kumar Subramaniam');
  });

  it('rejects registration when no name parts are supplied', async () => {
    const app = createApp();
    const { name: _name, ...withoutName } = registration;
    const response = await request(app)
      .post('/api/public-auth/register/request-code')
      .send(withoutName);

    expect(response.status).toBe(400);
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('stores the composed name on the user after OTP verification', async () => {
    const code = '042713';
    const email = 'parts@example.com';
    const codeHash = await import('crypto').then(({ default: crypto }) =>
      crypto.createHmac('sha256', getFrontendJwtSecret()).update(`${email}:${code}`).digest('hex'));
    mocks.findVerification.mockResolvedValue({
      email,
      codeHash,
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
    });
    mocks.transaction.mockImplementation(async (callback) => callback({
      frontendUser: { create: mocks.createUser },
      frontendEmailVerification: { delete: mocks.deleteVerification },
    }));
    mocks.createUser.mockResolvedValue({ ...testUser, email, name: 'Kumar Subramaniam' });

    const response = await request(createApp())
      .post('/api/public-auth/register/verify-code')
      .send({
        firstName: 'Kumar',
        lastName: 'Subramaniam',
        email,
        password: 'Testpass123',
        confirmPassword: 'Testpass123',
        verificationCode: code,
      });

    expect(response.status).toBe(201);
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ name: 'Kumar Subramaniam', email, emailVerified: true }),
    }));
  });

  it('does not send an OTP when SMTP credentials are missing', async () => {
    mocks.emailConfigured.mockReturnValue(false);
    const response = await request(createApp())
      .post('/api/public-auth/register/request-code')
      .send(registration);

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('EMAIL_NOT_CONFIGURED');
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('enforces the resend cooldown for an email address', async () => {
    mocks.findVerification.mockResolvedValue({
      lastSentAt: new Date(),
    });
    const response = await request(createApp())
      .post('/api/public-auth/register/request-code')
      .send(registration);

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('RESEND_COOLDOWN');
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('creates and signs in a user only after the emailed OTP is verified', async () => {
    const code = '042713';
    const codeHash = await import('crypto').then(({ default: crypto }) =>
      crypto.createHmac('sha256', getFrontendJwtSecret()).update(`${registration.email}:${code}`).digest('hex'));
    mocks.findVerification.mockResolvedValue({
      email: registration.email,
      codeHash,
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
    });
    mocks.updateVerification.mockResolvedValue({ attempts: 1 });
    mocks.transaction.mockImplementation(async (callback) => callback({
      frontendUser: { create: mocks.createUser },
      frontendEmailVerification: { delete: mocks.deleteVerification },
    }));
    mocks.createUser.mockResolvedValue(testUser);

    const response = await request(createApp())
      .post('/api/public-auth/register/verify-code')
      .send({ ...registration, verificationCode: code });

    expect(response.status).toBe(201);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.user.email).toBe(registration.email);
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ email: registration.email, emailVerified: true }),
    }));
    expect(mocks.deleteVerification).toHaveBeenCalledWith({ where: { email: registration.email } });
  });

  it('does not create an account when the OTP is incorrect', async () => {
    mocks.findVerification.mockResolvedValue({
      email: registration.email,
      codeHash: '0'.repeat(64),
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
    });

    const response = await request(createApp())
      .post('/api/public-auth/register/verify-code')
      .send({ ...registration, verificationCode: '111111' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_CODE');
    expect(mocks.updateVerification).toHaveBeenCalledWith({
      where: { email: registration.email },
      data: { attempts: { increment: 1 } },
    });
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it('invalidates an OTP after the maximum number of incorrect attempts', async () => {
    mocks.findVerification.mockResolvedValue({
      email: registration.email,
      codeHash: '0'.repeat(64),
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 4,
    });
    mocks.updateVerification.mockResolvedValue({ attempts: 5 });

    const response = await request(createApp())
      .post('/api/public-auth/register/verify-code')
      .send({ ...registration, verificationCode: '111111' });

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('TOO_MANY_CODE_ATTEMPTS');
    expect(mocks.deleteManyVerifications).toHaveBeenCalledWith({ where: { email: registration.email } });
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it('rejects expired OTPs and removes them', async () => {
    mocks.findVerification.mockResolvedValue({
      email: registration.email,
      codeHash: '0'.repeat(64),
      expiresAt: new Date(Date.now() - 1),
      attempts: 0,
    });

    const response = await request(createApp())
      .post('/api/public-auth/register/verify-code')
      .send({ ...registration, verificationCode: '111111' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('CODE_EXPIRED');
    expect(mocks.deleteVerification).toHaveBeenCalledWith({ where: { email: registration.email } });
  });
});

describe('frontend password reset', () => {
  it('emails a reset code without exposing it or creating a user', async () => {
    mocks.findUser.mockResolvedValue(testUser);

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/request')
      .send({ email: registration.email });

    expect(response.status).toBe(202);
    expect(response.body.message).toMatch(/password reset code has been sent/);
    expect(response.body).not.toHaveProperty('code');
    expect(mocks.sendPasswordReset).toHaveBeenCalledOnce();
    expect(mocks.sendPasswordReset.mock.calls[0][0]).toBe(testUser.email);
    expect(mocks.sendPasswordReset.mock.calls[0][1]).toBe(testUser.name);
    expect(mocks.sendPasswordReset.mock.calls[0][2]).toMatch(/^\d{6}$/);
    expect(mocks.upsertPasswordReset).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: testUser.id },
      create: expect.objectContaining({ userId: testUser.id, attempts: 0 }),
      update: expect.objectContaining({ attempts: 0 }),
    }));
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it('returns the same accepted response for an unknown email', async () => {
    mocks.findUser.mockResolvedValue(null);

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/request')
      .send({ email: 'missing@example.com' });

    expect(response.status).toBe(202);
    expect(response.body.message).toMatch(/password reset code has been sent/);
    expect(mocks.sendPasswordReset).not.toHaveBeenCalled();
    expect(mocks.upsertPasswordReset).not.toHaveBeenCalled();
  });

  it('does not resend inside the cooldown window', async () => {
    mocks.findUser.mockResolvedValue(testUser);
    mocks.findPasswordReset.mockResolvedValue({ lastSentAt: new Date() });

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/request')
      .send({ email: registration.email });

    expect(response.status).toBe(202);
    expect(mocks.sendPasswordReset).not.toHaveBeenCalled();
    expect(mocks.upsertPasswordReset).not.toHaveBeenCalled();
  });

  it('requires configured email delivery before sending reset codes', async () => {
    mocks.emailConfigured.mockReturnValue(false);
    mocks.findUser.mockResolvedValue(testUser);

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/request')
      .send({ email: registration.email });

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('EMAIL_NOT_CONFIGURED');
    expect(mocks.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('updates the password and clears lockout after a valid reset code', async () => {
    const code = '654321';
    const codeHash = await import('crypto').then(({ default: crypto }) =>
      crypto.createHmac('sha256', getFrontendJwtSecret()).update(`password-reset:${testUser.id}:${testUser.email}:${code}`).digest('hex'));
    mocks.findUser.mockResolvedValue(testUser);
    mocks.findPasswordReset.mockResolvedValue({
      userId: testUser.id,
      codeHash,
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
      lastSentAt: new Date(),
    });
    mocks.transaction.mockImplementation(async (callback) => callback({
      frontendPasswordReset: { deleteMany: mocks.deleteManyPasswordResets },
      frontendUser: { update: mocks.updateUser },
    }));
    mocks.updateUser.mockResolvedValue({ ...testUser, passwordHash: 'hashed-password' });

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/confirm')
      .send({
        email: registration.email,
        verificationCode: code,
        password: 'Newpass123',
        confirmPassword: 'Newpass123',
      });

    expect(response.status).toBe(200);
    expect(response.body.message).toMatch(/Password updated successfully/);
    expect(mocks.deleteManyPasswordResets).toHaveBeenCalledWith({ where: { userId: testUser.id } });
    expect(mocks.updateUser).toHaveBeenCalledWith({
      where: { id: testUser.id },
      data: expect.objectContaining({
        passwordHash: 'hashed-password',
        emailVerified: true,
        failedLogins: 0,
        lockedUntil: null,
        passwordChangedAt: expect.any(Date),
      }),
    });
  });

  it('rejects an incorrect reset code and increments attempts', async () => {
    mocks.findUser.mockResolvedValue(testUser);
    mocks.findPasswordReset.mockResolvedValue({
      userId: testUser.id,
      codeHash: '0'.repeat(64),
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
      lastSentAt: new Date(),
    });
    mocks.updatePasswordReset.mockResolvedValue({ attempts: 1 });

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/confirm')
      .send({
        email: registration.email,
        verificationCode: '111111',
        password: 'Newpass123',
        confirmPassword: 'Newpass123',
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_CODE');
    expect(mocks.updatePasswordReset).toHaveBeenCalledWith({
      where: { userId: testUser.id },
      data: { attempts: { increment: 1 } },
      select: { attempts: true },
    });
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('removes expired reset codes', async () => {
    mocks.findUser.mockResolvedValue(testUser);
    mocks.findPasswordReset.mockResolvedValue({
      userId: testUser.id,
      codeHash: '0'.repeat(64),
      expiresAt: new Date(Date.now() - 1),
      attempts: 0,
      lastSentAt: new Date(),
    });

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/confirm')
      .send({
        email: registration.email,
        verificationCode: '111111',
        password: 'Newpass123',
        confirmPassword: 'Newpass123',
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('CODE_EXPIRED');
    expect(mocks.deleteManyPasswordResets).toHaveBeenCalledWith({ where: { userId: testUser.id } });
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it('invalidates a reset row after too many incorrect attempts', async () => {
    mocks.findUser.mockResolvedValue(testUser);
    mocks.findPasswordReset.mockResolvedValue({
      userId: testUser.id,
      codeHash: '0'.repeat(64),
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 5,
      lastSentAt: new Date(),
    });

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/confirm')
      .send({
        email: registration.email,
        verificationCode: '111111',
        password: 'Newpass123',
        confirmPassword: 'Newpass123',
      });

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('TOO_MANY_CODE_ATTEMPTS');
    expect(mocks.deleteManyPasswordResets).toHaveBeenCalledWith({ where: { userId: testUser.id } });
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
});

describe('admin frontend password reset trigger', () => {
  const adminUser = {
    ...testUser,
    phone: null,
    address: null,
    failedLogins: 0,
    lockedUntil: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    passwordReset: null,
  };

  it('requires an authenticated admin', async () => {
    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/password-reset');

    expect(response.status).toBe(401);
    expect(mocks.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('rejects non-admin CMS users', async () => {
    mocks.findUser.mockResolvedValue(adminUser);
    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/password-reset')
      .set('Authorization', `Bearer ${adminToken('EDITOR')}`);

    expect(response.status).toBe(403);
    expect(mocks.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('emails a reset code and returns safe reset status', async () => {
    mocks.findUser.mockResolvedValue(adminUser);

    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/password-reset')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(202);
    expect(response.body.message).toBe('Password reset email sent');
    expect(response.body.user.passwordReset).toEqual({
      lastSentAt: expect.any(String),
      expiresAt: expect.any(String),
      attempts: 0,
    });
    expect(response.body.user).not.toHaveProperty('passwordHash');
    expect(mocks.sendPasswordReset).toHaveBeenCalledOnce();
    expect(mocks.sendPasswordReset.mock.calls[0][0]).toBe(testUser.email);
    expect(mocks.upsertPasswordReset).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: testUser.id },
      update: expect.objectContaining({ attempts: 0 }),
    }));
  });

  it('enforces the resend cooldown for admin retries', async () => {
    mocks.findUser.mockResolvedValue({ ...adminUser, passwordReset: { attempts: 2 } });
    mocks.findPasswordReset.mockResolvedValue({
      lastSentAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 2,
    });

    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/password-reset')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('RESEND_COOLDOWN');
    expect(response.body.error.details.retryAfterSeconds[0]).toMatch(/^\d+$/);
    expect(mocks.sendPasswordReset).not.toHaveBeenCalled();
    expect(mocks.upsertPasswordReset).not.toHaveBeenCalled();
  });

  it('refuses to reset an inactive account', async () => {
    mocks.findUser.mockResolvedValue({ ...adminUser, active: false });

    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/password-reset')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('USER_INACTIVE');
    expect(mocks.sendPasswordReset).not.toHaveBeenCalled();
  });

  it('reports missing SMTP configuration to the admin', async () => {
    mocks.emailConfigured.mockReturnValue(false);
    mocks.findUser.mockResolvedValue(adminUser);

    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/password-reset')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('EMAIL_NOT_CONFIGURED');
    expect(mocks.sendPasswordReset).not.toHaveBeenCalled();
  });
});

describe('admin temporary password', () => {
  const adminTarget = {
    id: testUser.id,
    name: testUser.name,
    email: testUser.email,
    phone: null,
    address: null,
    active: true,
    failedLogins: 0,
    lockedUntil: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    mustChangePassword: false,
    lastTempPasswordAt: null,
    passwordReset: null,
  };

  it('requires an authenticated admin', async () => {
    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/temp-password');

    expect(response.status).toBe(401);
    expect(mocks.sendTempPassword).not.toHaveBeenCalled();
  });

  it('rejects non-admin CMS users', async () => {
    mocks.findUser.mockResolvedValue(adminTarget);
    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/temp-password')
      .set('Authorization', `Bearer ${adminToken('EDITOR')}`);

    expect(response.status).toBe(403);
    expect(mocks.sendTempPassword).not.toHaveBeenCalled();
  });

  it('refuses to issue a temp password for an inactive account', async () => {
    mocks.findUser.mockResolvedValue({ ...adminTarget, active: false });

    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/temp-password')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('USER_INACTIVE');
    expect(mocks.sendTempPassword).not.toHaveBeenCalled();
  });

  it('enforces the regeneration cooldown', async () => {
    mocks.findUser.mockResolvedValue({ ...adminTarget, lastTempPasswordAt: new Date() });

    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/temp-password')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('RESEND_COOLDOWN');
    expect(mocks.sendTempPassword).not.toHaveBeenCalled();
  });

  it('emails a one-time temp password, flags the account, and burns resets', async () => {
    mocks.findUser.mockResolvedValue(adminTarget);
    mocks.transaction.mockImplementation(async (callback) => callback({
      frontendUser: { update: mocks.updateUser },
      frontendPasswordReset: { deleteMany: mocks.deleteManyPasswordResets },
    }));
    mocks.updateUser.mockResolvedValue({ ...adminTarget });

    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/temp-password')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(202);
    expect(mocks.sendTempPassword).toHaveBeenCalledOnce();
    const emailedPassword = mocks.sendTempPassword.mock.calls[0][2];
    expect(emailedPassword).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(response.body.user).not.toHaveProperty('passwordHash');
    expect(response.body.user.mustChangePassword).toBe(true);
    expect(mocks.updateUser).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: testUser.id },
      data: expect.objectContaining({
        passwordHash: 'hashed-password',
        mustChangePassword: true,
        passwordChangedAt: expect.any(Date),
        lastTempPasswordAt: expect.any(Date),
      }),
    }));
    expect(mocks.deleteManyPasswordResets).toHaveBeenCalledWith({ where: { userId: testUser.id } });
  });

  it('does not change credentials when the email fails to send', async () => {
    mocks.findUser.mockResolvedValue(adminTarget);
    mocks.sendTempPassword.mockRejectedValue(new Error('SMTP down'));

    const response = await request(createApp())
      .post('/api/public-auth/admin/frontend-user-1/temp-password')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe('EMAIL_DELIVERY_FAILED');
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

describe('admin unlock with temporary password', () => {
  const lockedTarget = {
    id: testUser.id,
    name: testUser.name,
    email: testUser.email,
    phone: null,
    address: null,
    active: true,
    failedLogins: 5,
    lockedUntil: new Date(Date.now() + 30 * 60_000),
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    mustChangePassword: false,
    lastTempPasswordAt: null,
    passwordReset: null,
  };

  it('requires an authenticated admin', async () => {
    const response = await request(createApp())
      .put('/api/public-auth/admin/frontend-user-1/unlock');

    expect(response.status).toBe(401);
    expect(mocks.sendTempPassword).not.toHaveBeenCalled();
  });

  it('rejects non-admin CMS users', async () => {
    mocks.findUser.mockResolvedValue(lockedTarget);
    const response = await request(createApp())
      .put('/api/public-auth/admin/frontend-user-1/unlock')
      .set('Authorization', `Bearer ${adminToken('EDITOR')}`);

    expect(response.status).toBe(403);
    expect(mocks.sendTempPassword).not.toHaveBeenCalled();
  });

  it('unlocks the account, clears lockout, and emails a temp password with login URL', async () => {
    mocks.findUser.mockResolvedValue(lockedTarget);
    mocks.transaction.mockImplementation(async (callback) => callback({
      frontendUser: { update: mocks.updateUser },
      frontendPasswordReset: { deleteMany: mocks.deleteManyPasswordResets },
    }));
    mocks.updateUser.mockResolvedValue({ ...lockedTarget, failedLogins: 0, lockedUntil: null });

    const response = await request(createApp())
      .put('/api/public-auth/admin/frontend-user-1/unlock')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(200);
    expect(response.body.message).toMatch(/unlocked/i);
    expect(mocks.sendTempPassword).toHaveBeenCalledOnce();
    // email, name, temp password, login URL
    expect(mocks.sendTempPassword.mock.calls[0][0]).toBe(testUser.email);
    expect(mocks.sendTempPassword.mock.calls[0][2]).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(mocks.sendTempPassword.mock.calls[0][3]).toContain('https://oorumuravum.com');
    expect(mocks.updateUser).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        passwordHash: 'hashed-password',
        mustChangePassword: true,
        failedLogins: 0,
        lockedUntil: null,
        passwordChangedAt: expect.any(Date),
        lastTempPasswordAt: expect.any(Date),
      }),
    }));
    expect(response.body.user.mustChangePassword).toBe(true);
    expect(response.body.user).not.toHaveProperty('passwordHash');
  });

  it('enforces the temp-password cooldown on unlock', async () => {
    mocks.findUser.mockResolvedValue({ ...lockedTarget, lastTempPasswordAt: new Date() });

    const response = await request(createApp())
      .put('/api/public-auth/admin/frontend-user-1/unlock')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('RESEND_COOLDOWN');
    expect(mocks.sendTempPassword).not.toHaveBeenCalled();
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it('does not unlock when the email fails to send', async () => {
    mocks.findUser.mockResolvedValue(lockedTarget);
    mocks.sendTempPassword.mockRejectedValue(new Error('SMTP down'));

    const response = await request(createApp())
      .put('/api/public-auth/admin/frontend-user-1/unlock')
      .set('Authorization', `Bearer ${adminToken()}`);

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe('EMAIL_DELIVERY_FAILED');
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

describe('password reset link', () => {
  async function linkTokenHashFor(token: string) {
    const { default: crypto } = await import('crypto');
    return crypto.createHmac('sha256', getFrontendJwtSecret()).update(`reset-link:${token}`).digest('hex');
  }

  function linkResetRow(token: string, overrides: Record<string, unknown> = {}) {
    return {
      userId: testUser.id,
      codeHash: 'x'.repeat(64),
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
      lastSentAt: new Date(),
      linkTokenHash: '',
      linkExpiresAt: new Date(Date.now() + 15 * 60_000),
      linkUsedAt: null,
      ...overrides,
    };
  }

  it('sets a new password with a valid single-use link', async () => {
    const token = `${testUser.id}.abc123token`;
    const linkTokenHash = await linkTokenHashFor(token);
    mocks.findUser.mockResolvedValue({ id: testUser.id, active: true });
    mocks.findPasswordReset.mockResolvedValue(linkResetRow(token, { linkTokenHash }));
    mocks.transaction.mockImplementation(async (callback) => callback({
      frontendPasswordReset: { deleteMany: mocks.deleteManyPasswordResets },
      frontendUser: { update: mocks.updateUser },
    }));
    mocks.updateUser.mockResolvedValue({ ...testUser });

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/confirm-link')
      .send({ token, password: 'Newpass123', confirmPassword: 'Newpass123' });

    expect(response.status).toBe(200);
    expect(response.body.message).toMatch(/Password updated successfully/);
    expect(mocks.deleteManyPasswordResets).toHaveBeenCalledWith({ where: { userId: testUser.id } });
    expect(mocks.updateUser).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        passwordHash: 'hashed-password',
        passwordChangedAt: expect.any(Date),
        mustChangePassword: false,
      }),
    }));
  });

  it('rejects a link whose token does not match the stored hash', async () => {
    const token = `${testUser.id}.wrongtoken`;
    mocks.findUser.mockResolvedValue({ id: testUser.id, active: true });
    mocks.findPasswordReset.mockResolvedValue(linkResetRow(token, { linkTokenHash: 'f'.repeat(64) }));

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/confirm-link')
      .send({ token, password: 'Newpass123', confirmPassword: 'Newpass123' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_LINK');
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it('rejects an already-used link', async () => {
    const token = `${testUser.id}.usedtoken`;
    const linkTokenHash = await linkTokenHashFor(token);
    mocks.findUser.mockResolvedValue({ id: testUser.id, active: true });
    mocks.findPasswordReset.mockResolvedValue(linkResetRow(token, {
      linkTokenHash,
      linkUsedAt: new Date(),
    }));

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/confirm-link')
      .send({ token, password: 'Newpass123', confirmPassword: 'Newpass123' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_LINK');
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it('rejects a link for a disabled account', async () => {
    const token = `${testUser.id}.disabledtoken`;
    const linkTokenHash = await linkTokenHashFor(token);
    mocks.findUser.mockResolvedValue({ id: testUser.id, active: false });
    mocks.findPasswordReset.mockResolvedValue(linkResetRow(token, { linkTokenHash }));

    const response = await request(createApp())
      .post('/api/public-auth/password-reset/confirm-link')
      .send({ token, password: 'Newpass123', confirmPassword: 'Newpass123' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_LINK');
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
});

describe('authenticated password change', () => {
  function frontendToken() {
    return jwt.sign(
      { userId: testUser.id, email: testUser.email, name: testUser.name },
      getFrontendJwtSecret(),
      { algorithm: 'HS256', expiresIn: '7d' },
    );
  }

  it('requires a frontend user token', async () => {
    const response = await request(createApp())
      .post('/api/public-auth/change-password')
      .send({ currentPassword: 'Oldpass123', newPassword: 'Newpass123', confirmPassword: 'Newpass123' });

    expect(response.status).toBe(401);
  });

  it('changes the password and returns a fresh token', async () => {
    const bcrypt = (await import('bcrypt')).default;
    vi.mocked(bcrypt.compare).mockResolvedValue(true);
    mocks.findUser.mockResolvedValue({
      ...testUser,
      active: true,
      passwordHash: 'old-hash',
      passwordChangedAt: null,
      mustChangePassword: true,
    });
    mocks.updateUser.mockResolvedValue({ ...testUser, mustChangePassword: false });

    const response = await request(createApp())
      .post('/api/public-auth/change-password')
      .set('Authorization', `Bearer ${frontendToken()}`)
      .send({ currentPassword: 'Temp12345', newPassword: 'Newpass123', confirmPassword: 'Newpass123' });

    expect(response.status).toBe(200);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.user.email).toBe(testUser.email);
    expect(mocks.updateUser).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        passwordHash: 'hashed-password',
        mustChangePassword: false,
        passwordChangedAt: expect.any(Date),
      }),
    }));
  });

  it('rejects a wrong current password', async () => {
    const bcrypt = (await import('bcrypt')).default;
    vi.mocked(bcrypt.compare).mockResolvedValue(false);
    mocks.findUser.mockResolvedValue({
      ...testUser,
      active: true,
      passwordHash: 'old-hash',
      passwordChangedAt: null,
      mustChangePassword: false,
    });

    const response = await request(createApp())
      .post('/api/public-auth/change-password')
      .set('Authorization', `Bearer ${frontendToken()}`)
      .send({ currentPassword: 'Wrong12345', newPassword: 'Newpass123', confirmPassword: 'Newpass123' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
});

describe('Google sign-in', () => {
  it('verifies the Google identity before creating the frontend account', async () => {
    const identity = {
      googleId: 'google-subject-1',
      email: registration.email,
      name: registration.name,
      avatarUrl: 'https://example.com/avatar.png',
    };
    mocks.verifyGoogle.mockResolvedValue(identity);
    mocks.findUser.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    mocks.createUser.mockResolvedValue({ ...testUser, googleId: identity.googleId });

    const response = await request(createApp())
      .post('/api/public-auth/google')
      .send({ credential: 'signed-google-id-token' });

    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe(identity.email);
    expect(mocks.verifyGoogle).toHaveBeenCalledWith('signed-google-id-token');
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        email: identity.email,
        googleId: identity.googleId,
        emailVerified: true,
      }),
    }));
  });

  it('retires a pending temp password when a flagged user signs in with Google', async () => {
    const identity = {
      googleId: 'google-subject-2',
      email: registration.email,
      name: registration.name,
      avatarUrl: null,
    };
    mocks.verifyGoogle.mockResolvedValue(identity);
    mocks.findUser.mockResolvedValue({
      ...testUser,
      googleId: identity.googleId,
      active: true,
      mustChangePassword: true,
    });
    mocks.updateUser.mockResolvedValue({
      ...testUser,
      googleId: identity.googleId,
      active: true,
      mustChangePassword: false,
    });

    const response = await request(createApp())
      .post('/api/public-auth/google')
      .send({ credential: 'signed-google-id-token' });

    expect(response.status).toBe(200);
    expect(mocks.updateUser).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: testUser.id },
      data: expect.objectContaining({
        passwordHash: 'hashed-password',
        mustChangePassword: false,
        passwordChangedAt: expect.any(Date),
      }),
    }));
  });

  it('rejects Google sign-in while the account is locked', async () => {
    const identity = {
      googleId: 'google-subject-3',
      email: registration.email,
      name: registration.name,
      avatarUrl: null,
    };
    mocks.verifyGoogle.mockResolvedValue(identity);
    mocks.findUser.mockResolvedValue({
      ...testUser,
      googleId: identity.googleId,
      active: true,
      lockedUntil: new Date(Date.now() + 30 * 60_000),
      failedLogins: 5,
    });

    const response = await request(createApp())
      .post('/api/public-auth/google')
      .send({ credential: 'signed-google-id-token' });

    expect(response.status).toBe(423);
    expect(response.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it('rejects an unverified Google identity', async () => {
    mocks.verifyGoogle.mockResolvedValue(null);
    const response = await request(createApp())
      .post('/api/public-auth/google')
      .send({ credential: 'invalid-google-id-token' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_GOOGLE_CREDENTIAL');
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it('reports Google provider outages separately from invalid credentials', async () => {
    mocks.verifyGoogle.mockRejectedValue(new Error('Google key service unavailable'));
    const response = await request(createApp())
      .post('/api/public-auth/google')
      .send({ credential: 'signed-google-id-token' });

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('GOOGLE_VERIFICATION_UNAVAILABLE');
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
});

describe('frontend auth audit trail', () => {
  const loginPayload = { email: registration.email, password: 'Testpass123' };

  function auditCalls() {
    return mocks.auditLogCreate.mock.calls.map((c) => c[0].data);
  }

  it('records a failed login for an unknown email', async () => {
    mocks.findUser.mockResolvedValue(null);

    const response = await request(createApp())
      .post('/api/public-auth/login')
      .send(loginPayload);

    expect(response.status).toBe(401);
    const entries = auditCalls().filter((d) => d.action === 'frontendAuth.login.failed');
    expect(entries).toHaveLength(1);
    expect(entries[0].actorEmail).toBe(registration.email);
    expect(entries[0].actorRole).toBe('frontend');
    expect(entries[0].metadata.reason).toBe('unknown_user');
    expect(entries[0].entityId).toBeNull();
  });

  it('records a successful password login', async () => {
    const bcrypt = (await import('bcrypt')).default;
    vi.mocked(bcrypt.compare).mockResolvedValue(true);
    mocks.findUser.mockResolvedValue({
      ...testUser,
      passwordHash: 'hash',
      emailVerified: true,
      failedLogins: 0,
      lockedUntil: null,
      mustChangePassword: false,
    });
    mocks.updateUser.mockResolvedValue({});

    const response = await request(createApp())
      .post('/api/public-auth/login')
      .send(loginPayload);

    expect(response.status).toBe(200);
    const entries = auditCalls().filter((d) => d.action === 'frontendAuth.login.success');
    expect(entries).toHaveLength(1);
    expect(entries[0].entityId).toBe(testUser.id);
    expect(entries[0].entityType).toBe('frontend_user');
    expect(entries[0].metadata.method).toBe('password');
  });

  it('records a blocked login for a disabled account', async () => {
    mocks.findUser.mockResolvedValue({
      ...testUser,
      passwordHash: 'hash',
      emailVerified: true,
      active: false,
      failedLogins: 0,
      lockedUntil: null,
    });

    const response = await request(createApp())
      .post('/api/public-auth/login')
      .send(loginPayload);

    expect(response.status).toBe(403);
    const entries = auditCalls().filter((d) => d.action === 'frontendAuth.login.failed');
    expect(entries[0].metadata.reason).toBe('account_disabled');
    expect(entries[0].entityId).toBe(testUser.id);
  });

  it('records sign-up code delivery', async () => {
    const response = await request(createApp())
      .post('/api/public-auth/register/request-code')
      .send(registration);

    expect(response.status).toBe(202);
    const entries = auditCalls().filter((d) => d.action === 'frontendAuth.register.success');
    expect(entries).toHaveLength(1);
    expect(entries[0].metadata.stage).toBe('code_sent');
    expect(entries[0].actorEmail).toBe(registration.email);
  });

  it('records a rejected sign-up for an existing email', async () => {
    mocks.findUser.mockResolvedValue(testUser);

    const response = await request(createApp())
      .post('/api/public-auth/register/request-code')
      .send(registration);

    expect(response.status).toBe(409);
    const entries = auditCalls().filter((d) => d.action === 'frontendAuth.register.failed');
    expect(entries[0].metadata.reason).toBe('email_exists');
    expect(entries[0].entityId).toBe(testUser.id);
  });
});

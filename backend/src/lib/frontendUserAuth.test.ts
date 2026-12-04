import { beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';

const mocks = vi.hoisted(() => ({
  findUser: vi.fn(),
}));

vi.mock('./prisma', () => ({
  prisma: {
    frontendUser: {
      findUnique: mocks.findUser,
    },
  },
}));

import { resolveFrontendUser, getFrontendJwtSecret } from './frontendUserAuth';

const SECRET = 'frontend-user-auth-test-secret';

function requestWithToken(token: string) {
  return { headers: { authorization: `Bearer ${token}` } } as never;
}

function signToken() {
  return jwt.sign(
    { userId: 'frontend-user-1', email: 'user@example.com', name: 'Test User' },
    getFrontendJwtSecret(),
    { algorithm: 'HS256' },
  );
}

function userRecord(passwordChangedAt: Date | null) {
  return {
    id: 'frontend-user-1',
    name: 'Test User',
    email: 'user@example.com',
    phone: null,
    address: null,
    avatarUrl: null,
    active: true,
    passwordChangedAt,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.JWT_SECRET = SECRET;
  delete process.env.FRONTEND_JWT_SECRET;
});

describe('resolveFrontendUser password-change invalidation', () => {
  it('accepts an active user token issued after the last password change', async () => {
    mocks.findUser.mockResolvedValue(userRecord(new Date(Date.now() - 60_000)));

    const user = await resolveFrontendUser(requestWithToken(signToken()));

    expect(user?.id).toBe('frontend-user-1');
    expect(user).not.toHaveProperty('passwordChangedAt');
    expect(user).not.toHaveProperty('active');
  });

  it('rejects tokens issued before passwordChangedAt', async () => {
    mocks.findUser.mockResolvedValue(userRecord(new Date(Date.now() + 60_000)));

    const user = await resolveFrontendUser(requestWithToken(signToken()));

    expect(user).toBeNull();
  });

  it('rejects inactive frontend users', async () => {
    mocks.findUser.mockResolvedValue({ ...userRecord(null), active: false });

    const user = await resolveFrontendUser(requestWithToken(signToken()));

    expect(user).toBeNull();
  });
});

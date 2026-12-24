'use client';

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';

export interface FrontendUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
  mustChangePassword?: boolean;
}

interface UserAuthContextType {
  user: FrontendUser | null;
  // Legacy Bearer token — only populated while migrating a pre-cookie session.
  // New sessions authenticate via the HttpOnly `oorum_session` cookie and this
  // stays null. Kept so older call sites can send `Authorization` during the
  // transition window.
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  requestRegistrationCode: (data: RegistrationData) => Promise<void>;
  verifyRegistrationCode: (data: RegistrationData & { verificationCode: string }) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  confirmPasswordReset: (data: PasswordResetData) => Promise<void>;
  confirmPasswordResetLink: (token: string, password: string, confirmPassword: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string, confirmPassword: string) => Promise<void>;
  loginWithGoogle: (credential: string) => Promise<void>;
  logout: () => void;
}

type RegistrationData = {
  name?: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone?: string;
  address?: string;
  password: string;
  confirmPassword: string;
};

type PasswordResetData = {
  email: string;
  verificationCode: string;
  password: string;
  confirmPassword: string;
};

const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/+$/, '');
const LEGACY_TOKEN_KEY = 'user_token';
const USER_DATA_KEY = 'user_data';

async function responseError(response: Response, fallback: string): Promise<Error> {
  const body = await response.json().catch(() => ({ error: { message: fallback } }));
  return new Error(body.error?.message || fallback);
}

const AUTH_TIMEOUT_MS = 30_000;

function requestSignal(): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(AUTH_TIMEOUT_MS)
    : undefined;
}

// fetch() rejects with a bare TypeError ("Failed to fetch") on any network-level
// failure — offline, DNS, CORS, connection reset — which tells the user nothing.
// Normalize those into actionable messages and bound every auth call so a hung
// request cannot leave the form spinning forever.
async function authFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, { credentials: 'include', ...init, signal: requestSignal() });
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new Error('The server took too long to respond. Please try again. (சர்வர் நீண்ட நேரம் எடுத்தது. மீண்டும் முயற்சிக்கவும்.)');
    }
    throw new Error('Cannot reach the server. Check your internet connection and try again. (சர்வரை அடைய முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.)');
  }
}

// Headers for authenticated API calls: the HttpOnly session cookie is sent
// automatically via credentials:'include'; a legacy Bearer token is attached
// only while an old session is still being migrated.
function authHeaders(legacyToken: string | null): HeadersInit | undefined {
  return legacyToken ? { Authorization: `Bearer ${legacyToken}` } : undefined;
}

const UserAuthContext = createContext<UserAuthContextType | undefined>(undefined);

export function UserAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<FrontendUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      // 1) Cookie session — the current mechanism.
      try {
        const res = await authFetch(`${API_URL}/public-auth/me`, { cache: 'no-store' });
        if (res.ok) {
          const profile = await res.json();
          if (cancelled) return;
          setUser(profile);
          setToken(null);
          // Cookie session confirmed — drop any stale legacy credentials.
          localStorage.removeItem(LEGACY_TOKEN_KEY);
          localStorage.setItem(USER_DATA_KEY, JSON.stringify(profile));
          return;
        }
      } catch {
        // Network failure — fall through to the legacy check below.
      }

      // 2) Legacy migration: an old localStorage Bearer token. /me re-issues it
      // as an HttpOnly cookie, after which the stored token can be discarded.
      const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
      const storedUser = localStorage.getItem(USER_DATA_KEY);
      if (legacy && storedUser) {
        try {
          const res = await authFetch(`${API_URL}/public-auth/me`, {
            headers: { Authorization: `Bearer ${legacy}` },
            cache: 'no-store',
          });
          if (res.ok) {
            const profile = await res.json();
            if (cancelled) return;
            setUser(profile);
            setToken(legacy);
            localStorage.removeItem(LEGACY_TOKEN_KEY);
            localStorage.setItem(USER_DATA_KEY, JSON.stringify(profile));
            return;
          }
        } catch {
          // fall through to signed-out state
        }
      }

      if (cancelled) return;
      localStorage.removeItem(LEGACY_TOKEN_KEY);
      localStorage.removeItem(USER_DATA_KEY);
    };

    const timeoutId = setTimeout(() => {
      hydrate().finally(() => {
        if (!cancelled) setLoading(false);
      });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, []);

  const logout = useCallback(() => {
    // Best-effort server-side cookie clear; local state is cleared regardless.
    authFetch(`${API_URL}/public-auth/logout`, { method: 'POST' }).catch(() => {});
    setToken(null);
    setUser(null);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(USER_DATA_KEY);
  }, []);

  const persistUser = useCallback((profile: FrontendUser) => {
    setUser(profile);
    setToken(null);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.setItem(USER_DATA_KEY, JSON.stringify(profile));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await authFetch(`${API_URL}/public-auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      throw await responseError(res, 'Login failed (உள்நுழைய முடியவில்லை)');
    }
    const data = await res.json();
    persistUser(data.user);
  }, [persistUser]);

  const requestRegistrationCode = useCallback(async (data: RegistrationData) => {
    const res = await authFetch(`${API_URL}/public-auth/register/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      throw await responseError(res, 'Could not send verification code (சரிபார்ப்புக் குறியீட்டை அனுப்ப முடியவில்லை)');
    }
  }, []);

  const verifyRegistrationCode = useCallback(async (data: RegistrationData & { verificationCode: string }) => {
    const res = await authFetch(`${API_URL}/public-auth/register/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      throw await responseError(res, 'Could not verify registration code (பதிவுக் குறியீட்டைச் சரிபார்க்க முடியவில்லை)');
    }
    const result = await res.json();
    persistUser(result.user);
  }, [persistUser]);

  const requestPasswordReset = useCallback(async (resetEmail: string) => {
    const res = await authFetch(`${API_URL}/public-auth/password-reset/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: resetEmail }),
    });
    if (!res.ok) {
      throw await responseError(res, 'Could not send password reset code (கடவுச்சொல் மீட்டமைப்புக் குறியீட்டை அனுப்ப முடியவில்லை)');
    }
  }, []);

  const confirmPasswordReset = useCallback(async (data: PasswordResetData) => {
    const res = await authFetch(`${API_URL}/public-auth/password-reset/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      throw await responseError(res, 'Could not reset password (கடவுச்சொல்லை மீட்டமைக்க முடியவில்லை)');
    }
  }, []);

  const confirmPasswordResetLink = useCallback(async (resetToken: string, password: string, confirmPassword: string) => {
    const res = await authFetch(`${API_URL}/public-auth/password-reset/confirm-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: resetToken, password, confirmPassword }),
    });
    if (!res.ok) {
      throw await responseError(res, 'Could not reset password (கடவுச்சொல்லை மீட்டமைக்க முடியவில்லை)');
    }
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string, confirmPassword: string) => {
    const res = await authFetch(`${API_URL}/public-auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(token),
      },
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    });
    if (!res.ok) {
      throw await responseError(res, 'Could not change password (கடவுச்சொல்லை மாற்ற முடியவில்லை)');
    }
    const result = await res.json();
    persistUser(result.user);
  }, [token, persistUser]);

  const loginWithGoogle = useCallback(async (credential: string) => {
    const res = await authFetch(`${API_URL}/public-auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential }),
    });
    if (!res.ok) {
      throw await responseError(res, 'Google sign-in failed (Google மூலம் உள்நுழைய முடியவில்லை)');
    }
    const result = await res.json();
    persistUser(result.user);
  }, [persistUser]);

  return (
    <UserAuthContext.Provider value={{
      user,
      token,
      loading,
      login,
      requestRegistrationCode,
      verifyRegistrationCode,
      requestPasswordReset,
      confirmPasswordReset,
      confirmPasswordResetLink,
      changePassword,
      loginWithGoogle,
      logout,
    }}>
      {children}
    </UserAuthContext.Provider>
  );
}

export function useUserAuth() {
  const ctx = useContext(UserAuthContext);
  if (!ctx) throw new Error('useUserAuth must be used within UserAuthProvider');
  return ctx;
}

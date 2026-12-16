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
    return await fetch(input, { ...init, signal: requestSignal() });
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new Error('The server took too long to respond. Please try again. (சர்வர் நீண்ட நேரம் எடுத்தது. மீண்டும் முயற்சிக்கவும்.)');
    }
    throw new Error('Cannot reach the server. Check your internet connection and try again. (சர்வரை அடைய முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.)');
  }
}

const UserAuthContext = createContext<UserAuthContextType | undefined>(undefined);

export function UserAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<FrontendUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      const stored = localStorage.getItem('user_token');
      const storedUser = localStorage.getItem('user_data');
      if (stored && storedUser) {
        try {
          setToken(stored);
          setUser(JSON.parse(storedUser));
        } catch {
          localStorage.removeItem('user_token');
          localStorage.removeItem('user_data');
        }
      }
      setLoading(false);
    }, 0);
    return () => clearTimeout(timeoutId);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('user_token');
    localStorage.removeItem('user_data');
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
    setToken(data.token);
    setUser(data.user);
    localStorage.setItem('user_token', data.token);
    localStorage.setItem('user_data', JSON.stringify(data.user));
  }, []);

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
    setToken(result.token);
    setUser(result.user);
    localStorage.setItem('user_token', result.token);
    localStorage.setItem('user_data', JSON.stringify(result.user));
  }, []);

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
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    });
    if (!res.ok) {
      throw await responseError(res, 'Could not change password (கடவுச்சொல்லை மாற்ற முடியவில்லை)');
    }
    const result = await res.json();
    setToken(result.token);
    setUser(result.user);
    localStorage.setItem('user_token', result.token);
    localStorage.setItem('user_data', JSON.stringify(result.user));
  }, [token]);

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
    setToken(result.token);
    setUser(result.user);
    localStorage.setItem('user_token', result.token);
    localStorage.setItem('user_data', JSON.stringify(result.user));
  }, []);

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

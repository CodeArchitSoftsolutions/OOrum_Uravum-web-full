'use client';

import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { DEFAULT_PERMISSIONS, hasPageAccess, hasActionAccess, type RolePermissions, type PageId, type Action } from '@/lib/permissions';

interface PermissionsContextType {
  permissions: RolePermissions;
  loading: boolean;
  canAccess: (pageId: PageId) => boolean;
  canAction: (pageId: PageId, action: Action) => boolean;
  reload: () => Promise<void>;
}

const PermissionsContext = createContext<PermissionsContextType | undefined>(undefined);

const REFRESH_INTERVAL_MS = 60_000;

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const { token, user } = useAuth();
  const [permissions, setPermissions] = useState<RolePermissions>(DEFAULT_PERMISSIONS);
  const [loading, setLoading] = useState(true);
  const inflight = useRef(false);

  const loadPermissions = useCallback(async () => {
    if (!token || inflight.current) { if (!token) setLoading(false); return; }
    inflight.current = true;
    try {
      const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
      const res = await fetch(`${API_URL}/settings/my-permissions`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.role && data?.permissions) {
          // Server returns the caller's normalized role map — store under that
          // role key so hasPageAccess/hasActionAccess resolve correctly.
          setPermissions({ ...DEFAULT_PERMISSIONS, [data.role]: data.permissions });
        }
      }
    } catch { /* keep last known permissions */ }
    finally { inflight.current = false; setLoading(false); }
  }, [token]);

  useEffect(() => { loadPermissions(); }, [loadPermissions]);

  // Keep permissions fresh: refetch on window focus and every 60s so changes
  // made by an admin propagate to other CMS users without re-login.
  useEffect(() => {
    if (!token) return;
    const onFocus = () => { void loadPermissions(); };
    window.addEventListener('focus', onFocus);
    const id = setInterval(onFocus, REFRESH_INTERVAL_MS);
    return () => { window.removeEventListener('focus', onFocus); clearInterval(id); };
  }, [token, loadPermissions]);

  const canAccess = useCallback((pageId: PageId): boolean => {
    if (!user) return false;
    return hasPageAccess(user.role, pageId, permissions);
  }, [user, permissions]);

  const canAction = useCallback((pageId: PageId, action: Action): boolean => {
    if (!user) return false;
    return hasActionAccess(user.role, pageId, action, permissions);
  }, [user, permissions]);

  return (
    <PermissionsContext.Provider value={{ permissions, loading, canAccess, canAction, reload: loadPermissions }}>
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissions() {
  const ctx = useContext(PermissionsContext);
  if (!ctx) throw new Error('usePermissions must be used within PermissionsProvider');
  return ctx;
}

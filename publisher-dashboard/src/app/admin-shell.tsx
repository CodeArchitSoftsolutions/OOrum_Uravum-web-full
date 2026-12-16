'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { PermissionsProvider, usePermissions } from '@/contexts/PermissionsContext';
import { ALL_PAGES, getPageIdFromPath } from '@/lib/permissions';
import NotificationBell from '@/components/NotificationBell';

/* ── Inline SVG icons (replaces emoji glyphs for consistent rendering) ────── */

const PAGE_ICONS: Record<string, React.ReactNode> = {
  dashboard: <path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z" />,
  articles: <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm-1 2l5 5h-5V4zM8 13h8v2H8v-2zm0 4h8v2H8v-2zm0-8h3v2H8V9z" />,
  categories: <path d="M10 4H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V8a2 2 0 00-2-2h-8l-2-2z" />,
  tags: <path d="M21.41 11.58l-9-9A2 2 0 0011 2H4a2 2 0 00-2 2v7a2 2 0 00.59 1.42l9 9a2 2 0 002.82 0l7-7a2 2 0 000-2.84zM6.5 8A1.5 1.5 0 118 6.5 1.5 1.5 0 016.5 8z" />,
  users: <path d="M16 11a3 3 0 100-6 3 3 0 000 6zm-8 0a3 3 0 100-6 3 3 0 000 6zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05A4.22 4.22 0 0117 15.5V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />,
  media: <path d="M21 19V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2zM8.5 11l2.5 3.01L14.5 10l4.5 6H5l3.5-5z" />,
  comments: <path d="M20 2H4a2 2 0 00-2 2v18l4-4h14a2 2 0 002-2V4a2 2 0 00-2-2zm-2 12H6v-2h12v2zm0-3H6V9h12v2zm0-3H6V6h12v2z" />,
  obituaries: <path d="M12 2c1 3-1 4-1 6a3 3 0 006 0c0-1-.5-2-1-2.5C17 7 18 9 18 12a6 6 0 11-12 0c0-6 5-8 6-10zm-1 15h2v4h-2v-4z" />,
  familyAudit: <path d="M12 1a5 5 0 00-5 5v3H6a2 2 0 00-2 2v9a2 2 0 002 2h12a2 2 0 002-2v-9a2 2 0 00-2-2h-1V6a5 5 0 00-5-5zm-3 8V6a3 3 0 116 0v3H9z" />,
  videos: <path d="M17 10.5V7a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h12a1 1 0 001-1v-3.5l4 4v-11l-4 4z" />,
  advertisements: <path d="M18 11v2h4v-2h-4zm-2 6.61c.96.71 2.21 1.65 3.2 2.39.4-.53.8-1.07 1.2-1.6-.99-.74-2.24-1.68-3.2-2.4-.4.54-.8 1.08-1.2 1.61zM20.4 5.6c-.4-.53-.8-1.07-1.2-1.6-.99.74-2.24 1.68-3.2 2.4.4.53.8 1.07 1.2 1.6.96-.72 2.21-1.66 3.2-2.4zM4 9c-1.1 0-2 .9-2 2v2c0 1.1.9 2 2 2h1v4h2v-4h1l5 3V6L8 9H4z" />,
  homeLayout: <path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z" />,
  settings: <path d="M19.14 12.94a7.07 7.07 0 000-1.88l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96a7.05 7.05 0 00-1.62-.94l-.36-2.54a.48.48 0 00-.48-.41h-3.84a.48.48 0 00-.48.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 00-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58a7.07 7.07 0 000 1.88l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.49.37 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1115.6 12 3.6 3.6 0 0112 15.6z" />,
  roles: <path d="M18 8h-1V6a5 5 0 00-10 0v2H6a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V10a2 2 0 00-2-2zm-6 9a2 2 0 110-4 2 2 0 010 4zm3.1-9H8.9V6a3.1 3.1 0 016.2 0v2z" />,
  auditLog: <path d="M19 3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V5a2 2 0 00-2-2zM9 17H7v-7h2v7zm4 0h-2V7h2v10zm4 0h-2v-4h2v4z" />,
};

function PageIcon({ id, className = 'w-5 h-5' }: { id: string; className?: string }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      {PAGE_ICONS[id] ?? PAGE_ICONS.dashboard}
    </svg>
  );
}

/* ── Login form ─────────────────────────────────────────────────────────── */

function LoginForm() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSubmitting(true);
    try { await login(email, password); }
    catch (err: unknown) { setError(err instanceof Error ? err.message : 'Login failed'); }
    finally { setSubmitting(false); }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 p-4">
      <form onSubmit={handleSubmit} className="bg-white p-8 rounded-lg shadow-md w-full max-w-sm space-y-4">
        <h1 className="text-xl font-bold text-center">Admin Login</h1>
        {error && <p className="text-red-600 text-sm text-center" role="alert">{error}</p>}
        <div>
          <label htmlFor="admin-email" className="block text-sm font-medium text-gray-700 mb-1">Email</label>
          <input id="admin-email" type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required className="w-full border rounded px-3 py-2.5 min-h-[44px] text-sm" />
        </div>
        <div>
          <label htmlFor="admin-password" className="block text-sm font-medium text-gray-700 mb-1">Password</label>
          <input id="admin-password" type="password" autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required className="w-full border rounded px-3 py-2.5 min-h-[44px] text-sm" />
        </div>
        <button type="submit" disabled={submitting} className="w-full bg-blue-600 text-white py-2.5 min-h-[44px] rounded hover:bg-blue-700 disabled:opacity-50 text-sm font-medium">
          {submitting ? 'Logging in…' : 'Login'}
        </button>
      </form>
    </div>
  );
}

/* ── Auth guard ──────────────────────────────────────────────────────────── */

function AdminGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center"><p className="text-gray-500">Loading…</p></div>;
  if (!user) return <LoginForm />;
  return <>{children}</>;
}

/* ── Sidebar ─────────────────────────────────────────────────────────────── */

function Sidebar({ open, onNavigate }: { open: boolean; onNavigate: () => void }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const { canAccess } = usePermissions();

  const visibleItems = ALL_PAGES.filter((page) => canAccess(page.id));

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-50 w-60 bg-gray-900 text-gray-200 flex flex-col h-screen shrink-0 transform transition-transform duration-200 ease-in-out md:sticky md:top-0 md:translate-x-0 ${
        open ? 'translate-x-0' : '-translate-x-full'
      }`}
      aria-label="Admin sidebar"
    >
      <div className="p-4 border-b border-gray-700 shrink-0">
        <h2 className="font-bold text-lg">CMS</h2>
        {user && <p className="text-xs text-gray-400 mt-1">{user.name} ({user.role})</p>}
      </div>
      <nav className="flex-1 py-2 overflow-y-auto" aria-label="Admin navigation">
        {visibleItems.map((item) => {
          const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 px-4 py-3 min-h-[44px] text-sm hover:bg-gray-800 ${active ? 'bg-gray-800 text-white font-medium' : ''}`}
            >
              <PageIcon id={item.id} className="w-5 h-5 shrink-0" />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="p-4 border-t border-gray-700 shrink-0">
        <button onClick={logout} className="text-sm text-gray-400 hover:text-white px-2 py-2.5 min-h-[44px]">Logout</button>
      </div>
    </aside>
  );
}

/* ── Page access guard ───────────────────────────────────────────────────── */

function PageAccessGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { canAccess, loading } = usePermissions();

  if (loading) return null;

  const pageId = getPageIdFromPath(pathname);
  if (pageId && !canAccess(pageId)) {
    return (
      <div className="flex-1 flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <span className="text-5xl" aria-hidden="true">🔒</span>
          <h2 className="text-xl font-bold mt-4">Access Denied</h2>
          <p className="text-sm text-gray-500 mt-2">You don&apos;t have permission to access this page.</p>
          <Link href="/" className="inline-block mt-4 bg-blue-600 text-white px-4 py-2.5 min-h-[44px] rounded text-sm hover:bg-blue-700">Go to Dashboard</Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

/* ── Admin Shell ─────────────────────────────────────────────────────────── */

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Close the mobile sidebar whenever the route changes.
  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  return (
    <AuthProvider>
      <AdminGuard>
        <PermissionsProvider>
          <div className="flex min-h-screen">
            {sidebarOpen && (
              <div
                className="fixed inset-0 bg-black/50 z-40 md:hidden"
                onClick={() => setSidebarOpen(false)}
                aria-hidden="true"
              />
            )}
            <Sidebar open={sidebarOpen} onNavigate={() => setSidebarOpen(false)} />
            <div className="flex-1 flex flex-col overflow-auto min-w-0">
              <div className="sticky top-0 z-40 bg-white border-b border-gray-200 px-4 md:px-6 py-3 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  className="md:hidden p-2 -ml-2 rounded-lg hover:bg-gray-100 text-gray-600"
                  aria-label="Open navigation menu"
                  aria-expanded={sidebarOpen}
                >
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                  </svg>
                </button>
                <div className="md:hidden" />
                <div className="ml-auto">
                  <NotificationBell />
                </div>
              </div>
              <PageAccessGuard>
                <main className="flex-1 bg-gray-50 p-4 md:p-6">{children}</main>
              </PageAccessGuard>
            </div>
          </div>
        </PermissionsProvider>
      </AdminGuard>
    </AuthProvider>
  );
}

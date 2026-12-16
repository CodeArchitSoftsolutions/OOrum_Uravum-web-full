'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuth, UserRole } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionsContext';
import { adminFetch, AdminApiError } from '@/lib/api';
import { BUILT_IN_ROLES, type CustomRole } from '@/lib/permissions';
import { ToastContainer, useToast } from '@/components/Toast';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import SearchInput from '@/components/ui/SearchInput';
import { TableSkeleton } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import ColumnFilter from '@/components/ui/ColumnFilter';

interface CmsUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

interface FrontendUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  active: boolean;
  failedLogins: number;
  lockedUntil: string | null;
  createdAt: string;
  mustChangePassword?: boolean;
  lastTempPasswordAt?: string | null;
  passwordReset?: {
    lastSentAt: string;
    expiresAt: string;
    attempts: number;
  } | null;
}

interface Paginated<T> { data: T[]; total: number; page: number; pageSize: number; totalPages: number; }

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function UsersPage() {
  const { token } = useAuth();
  const { canAccess } = usePermissions();
  const [tab, setTab] = useState<'cms' | 'frontend'>('cms');
  const { toasts, showToast, dismiss } = useToast();

  // CMS users state
  const [cmsUsers, setCmsUsers] = useState<Paginated<CmsUser> | null>(null);
  const [cmsPage, setCmsPage] = useState(1);
  const [cmsPageSize, setCmsPageSize] = useState(20);
  const [cmsSearch, setCmsSearch] = useState('');
  const [cmsRoleFilter, setCmsRoleFilter] = useState('');
  const [cmsDeleteTarget, setCmsDeleteTarget] = useState<CmsUser | null>(null);
  const [cmsDeleting, setCmsDeleting] = useState(false);
  const [cmsLoading, setCmsLoading] = useState(true);
  const [cmsError, setCmsError] = useState('');

  // CMS form
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRole, setFormRole] = useState<UserRole>('AUTHOR');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Frontend users state
  const [feUsers, setFeUsers] = useState<Paginated<FrontendUser> | null>(null);
  const [fePage, setFePage] = useState(1);
  const [fePageSize, setFePageSize] = useState(20);
  const [feDeleteTarget, setFeDeleteTarget] = useState<FrontendUser | null>(null);
  const [feDeleting, setFeDeleting] = useState(false);
  const [feLoading, setFeLoading] = useState(true);
  const [feError, setFeError] = useState('');
  const [feSearch, setFeSearch] = useState('');
  const [feActiveFilter, setFeActiveFilter] = useState('');
  const [feResetLoading, setFeResetLoading] = useState<string | null>(null);
  const [feTempLoading, setFeTempLoading] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<FrontendUser | null>(null);
  const [resetCooldownLeft, setResetCooldownLeft] = useState(0);
  const [tempCooldownLeft, setTempCooldownLeft] = useState(0);
  const RESET_COOLDOWN_SECONDS = 60;

  // Custom roles
  const [customRoles, setCustomRoles] = useState<CustomRole[]>([]);

  // Fetch CMS users
  const fetchCmsUsers = useCallback(async () => {
    if (!token) return;
    setCmsLoading(true); setCmsError('');
    try {
      const data = await adminFetch<Paginated<CmsUser>>(`/users?page=${cmsPage}&pageSize=${cmsPageSize}${cmsSearch ? `&search=${encodeURIComponent(cmsSearch)}` : ''}${cmsRoleFilter ? `&role=${encodeURIComponent(cmsRoleFilter)}` : ''}`, { token });
      setCmsUsers(data);
      // Also load custom roles
      const settings = await adminFetch<Array<{ key: string; value: string }>>('/settings?keys=customRoles', { token });
      const rolesEntry = Array.isArray(settings) ? settings.find((s) => s.key === 'customRoles') : null;
      if (rolesEntry?.value) setCustomRoles(JSON.parse(rolesEntry.value));
    } catch (err) { setCmsError(err instanceof AdminApiError ? err.message : 'Failed to load'); }
    finally { setCmsLoading(false); }
  }, [token, cmsPage, cmsPageSize, cmsSearch, cmsRoleFilter]);

  // Fetch frontend users
  const fetchFeUsers = useCallback(async () => {
    if (!token) return;
    setFeLoading(true); setFeError('');
    try {
      const qs = `?page=${fePage}&pageSize=${fePageSize}${feSearch ? `&search=${encodeURIComponent(feSearch)}` : ''}${feActiveFilter ? `&active=${feActiveFilter}` : ''}`;
      const data = await adminFetch<Paginated<FrontendUser>>(`/public-auth/admin/list${qs}`, { token });
      setFeUsers(data);
      return data;
    } catch (err) { setFeError(err instanceof AdminApiError ? err.message : 'Failed to load'); }
    finally { setFeLoading(false); }
  }, [token, fePage, fePageSize, feSearch, feActiveFilter]);

  useEffect(() => { if (token && tab === 'cms') fetchCmsUsers(); }, [fetchCmsUsers, token, tab]);
  useEffect(() => { if (token && tab === 'frontend') fetchFeUsers(); }, [fetchFeUsers, token, tab]);

  if (!canAccess('users')) {
    return <div><h1 className="text-2xl font-bold mb-4">Users</h1><p className="text-red-600">Admin access required.</p></div>;
  }

  // CMS form helpers
  const resetForm = () => { setFormName(''); setFormEmail(''); setFormPassword(''); setFormRole('AUTHOR'); setEditingId(null); setFormError(''); setShowForm(false); };
  const openEdit = (u: CmsUser) => { setEditingId(u.id); setFormName(u.name); setFormEmail(u.email); setFormRole(u.role); setFormPassword(''); setFormError(''); setShowForm(true); };

  const handleCmsSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); setFormError(''); setSubmitting(true);
    const body: Record<string, string> = { name: formName, email: formEmail, role: formRole };
    if (formPassword) body.password = formPassword;
    try {
      if (editingId) await adminFetch(`/users/${editingId}`, { token: token!, method: 'PUT', body: JSON.stringify(body) });
      else await adminFetch('/users', { token: token!, method: 'POST', body: JSON.stringify(body) });
      resetForm(); fetchCmsUsers();
      showToast(editingId ? 'User updated' : 'User created');
    } catch (err) { setFormError(err instanceof AdminApiError ? err.message : 'Failed'); }
    finally { setSubmitting(false); }
  };

  const handleCmsDelete = async () => {
    const u = cmsDeleteTarget;
    if (!u) return;
    setCmsDeleting(true);
    try { await adminFetch(`/users/${u.id}`, { token: token!, method: 'DELETE' }); setCmsDeleteTarget(null); fetchCmsUsers(); showToast('User deleted'); }
    catch { setCmsError('Failed to delete'); }
    finally { setCmsDeleting(false); }
  };

  // Frontend user actions
  const toggleFeUser = async (id: string) => {
    try { await adminFetch(`/public-auth/admin/${id}/toggle`, { token: token!, method: 'PUT' }); fetchFeUsers(); setSelectedUser(null); showToast('User status updated'); }
    catch { /* silent */ }
  };

  const [unlockTarget, setUnlockTarget] = useState<FrontendUser | null>(null);

  const requestUnlockFeUser = (u: FrontendUser) => setUnlockTarget(u);

  const confirmUnlockFeUser = async () => {
    const u = unlockTarget;
    if (!u) return;
    setUnlockTarget(null);
    setFeTempLoading(u.id);
    setFeError('');
    try {
      const res = await adminFetch<{ message: string; user: FrontendUser }>(
        `/public-auth/admin/${u.id}/unlock`,
        { token: token!, method: 'PUT' },
      );
      showToast(res.message || 'User unlocked — temporary password emailed');
      setSelectedUser(res.user);
      await fetchFeUsers();
    } catch (err) {
      if (err instanceof AdminApiError && err.code === 'RESEND_COOLDOWN') {
        const retry = Number(err.details?.retryAfterSeconds?.[0] || 0);
        setTempCooldownLeft(retry);
        showToast(`Please wait ${retry}s before unlocking again`);
      } else {
        showToast(err instanceof AdminApiError ? err.message : 'Failed to unlock user');
      }
      const fresh = await fetchFeUsers();
      const updated = fresh?.data.find((x) => x.id === u.id);
      if (updated) setSelectedUser(updated);
    } finally {
      setFeTempLoading(null);
    }
  };

  const deleteFeUser = async () => {
    const u = feDeleteTarget;
    if (!u) return;
    setFeDeleting(true);
    try { await adminFetch(`/public-auth/admin/${u.id}`, { token: token!, method: 'DELETE' }); setFeDeleteTarget(null); fetchFeUsers(); setSelectedUser(null); showToast('User deleted'); }
    catch { setFeError('Failed to delete'); }
    finally { setFeDeleting(false); }
  };

  // Live cooldown countdowns for the selected user's reset/temp-password actions
  useEffect(() => {
    if (!selectedUser) { setResetCooldownLeft(0); setTempCooldownLeft(0); return; }
    const tick = () => {
      const now = Date.now();
      const lastReset = selectedUser.passwordReset?.lastSentAt;
      setResetCooldownLeft(lastReset
        ? Math.max(0, Math.ceil(RESET_COOLDOWN_SECONDS - (now - new Date(lastReset).getTime()) / 1000))
        : 0);
      const lastTemp = selectedUser.lastTempPasswordAt;
      setTempCooldownLeft(lastTemp
        ? Math.max(0, Math.ceil(RESET_COOLDOWN_SECONDS - (now - new Date(lastTemp).getTime()) / 1000))
        : 0);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [selectedUser]);

  const sendFePasswordReset = async (u: FrontendUser) => {
    setFeResetLoading(u.id);
    setFeError('');
    try {
      const res = await adminFetch<{ message: string; user: FrontendUser }>(
        `/public-auth/admin/${u.id}/password-reset`,
        { token: token!, method: 'POST' },
      );
      showToast(res.message || 'Password reset email sent');
      setSelectedUser(res.user);
      await fetchFeUsers();
    } catch (err) {
      if (err instanceof AdminApiError && err.code === 'RESEND_COOLDOWN') {
        const retry = Number(err.details?.retryAfterSeconds?.[0] || 0);
        setResetCooldownLeft(retry);
        showToast(`Please wait ${retry}s before resending`);
      } else {
        showToast(err instanceof AdminApiError ? err.message : 'Failed to send password reset');
      }
      const fresh = await fetchFeUsers();
      const updated = fresh?.data.find((x) => x.id === u.id);
      if (updated) setSelectedUser(updated);
    } finally {
      setFeResetLoading(null);
    }
  };

  const sendFeTempPassword = async (u: FrontendUser) => {
    setFeTempLoading(u.id);
    setFeError('');
    try {
      const res = await adminFetch<{ message: string; user: FrontendUser }>(
        `/public-auth/admin/${u.id}/temp-password`,
        { token: token!, method: 'POST' },
      );
      showToast(res.message || 'Temporary password emailed');
      setSelectedUser(res.user);
      await fetchFeUsers();
    } catch (err) {
      if (err instanceof AdminApiError && err.code === 'RESEND_COOLDOWN') {
        const retry = Number(err.details?.retryAfterSeconds?.[0] || 0);
        setTempCooldownLeft(retry);
        showToast(`Please wait ${retry}s before regenerating`);
      } else {
        showToast(err instanceof AdminApiError ? err.message : 'Failed to issue temporary password');
      }
      const fresh = await fetchFeUsers();
      const updated = fresh?.data.find((x) => x.id === u.id);
      if (updated) setSelectedUser(updated);
    } finally {
      setFeTempLoading(null);
    }
  };

  const isLocked = (u: FrontendUser) => u.lockedUntil && new Date(u.lockedUntil) > new Date();

  return (
    <div>
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">Users</h1>
        {tab === 'cms' && (
          <button onClick={() => { resetForm(); setShowForm(true); }} className="bg-blue-600 text-white px-4 py-2 rounded text-sm hover:bg-blue-700">+ New CMS User</button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-6 bg-gray-100 rounded-lg p-1 max-w-md">
        <button onClick={() => setTab('cms')} className={`flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors ${tab === 'cms' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>
          👥 CMS Users {cmsUsers ? `(${cmsUsers.total})` : ''}
        </button>
        <button onClick={() => setTab('frontend')} className={`flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors ${tab === 'frontend' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>
          🌐 Frontend Users {feUsers ? `(${feUsers.total})` : ''}
        </button>
      </div>

      {/* ─── CMS Users Tab ──────────────────────────────────────────────── */}
      {tab === 'cms' && (
        <>
          {cmsError && <div className="bg-red-50 text-red-600 p-3 rounded mb-4 text-sm">{cmsError}</div>}

          <div className="mb-4">
            <SearchInput value={cmsSearch} onChange={(v) => { setCmsSearch(v); setCmsPage(1); }} placeholder="Search by name or email..." />
          </div>

          {showForm && (
            <Modal title={editingId ? 'Edit User' : 'New CMS User'} onClose={resetForm} maxWidth="md">
              <form onSubmit={handleCmsSubmit} className="space-y-3">
              {formError && <p className="text-red-600 text-sm">{formError}</p>}
              <input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="Name" required className="w-full border rounded px-3 py-2 text-sm" />
              <input value={formEmail} onChange={(e) => setFormEmail(e.target.value)} placeholder="Email" type="email" required className="w-full border rounded px-3 py-2 text-sm" />
              <input value={formPassword} onChange={(e) => setFormPassword(e.target.value)} placeholder={editingId ? 'New password (leave blank to keep)' : 'Password (min 8 chars)'} type="password" required={!editingId} className="w-full border rounded px-3 py-2 text-sm" />
              <select value={formRole} onChange={(e) => setFormRole(e.target.value as UserRole)} className="border rounded px-3 py-2 text-sm">
                <option value="AUTHOR">Author</option>
                <option value="EDITOR">Editor</option>
                <option value="ADMIN">Admin</option>
                {customRoles.map((r) => (
                  <option key={r.name} value={r.name}>{r.label}</option>
                ))}
              </select>
              <div className="flex gap-2">
                <button type="submit" disabled={submitting} className="bg-blue-600 text-white px-4 py-2 rounded text-sm hover:bg-blue-700 disabled:opacity-50">{submitting ? 'Saving…' : 'Save'}</button>
                <button type="button" onClick={resetForm} className="bg-gray-200 px-4 py-2 rounded text-sm">Cancel</button>
              </div>
            </form>
            </Modal>
          )}

          {cmsLoading ? <TableSkeleton cols={5} rows={cmsPageSize} /> : !cmsUsers ? <EmptyState message="No CMS users." /> : (
            <div className="bg-white rounded-lg shadow overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-gray-100">
                  <tr>
                    <th className="text-left px-4 py-2">Name</th>
                    <th className="text-left px-4 py-2">Email</th>
                    <th className="text-left px-4 py-2">
                      Role
                      <div className="mt-1">
                        <ColumnFilter kind="select" value={cmsRoleFilter} onChange={(v) => { setCmsRoleFilter(v); setCmsPage(1); }} placeholder="All roles"
                          options={[
                            { value: 'ADMIN', label: 'Admin' },
                            { value: 'EDITOR', label: 'Editor' },
                            { value: 'AUTHOR', label: 'Author' },
                            ...customRoles.map((r: CustomRole) => ({ value: r.name, label: r.label })),
                          ]} />
                      </div>
                    </th>
                    <th className="text-left px-4 py-2">Created</th>
                    <th className="text-left px-4 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {cmsUsers.data.length === 0 && (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">No records match the current filters.</td></tr>
                  )}
                  {cmsUsers.data.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-2 font-medium">{u.name}</td>
                      <td className="px-4 py-2 text-gray-500">{u.email}</td>
                      <td className="px-4 py-2"><span className={`px-2 py-0.5 rounded text-xs font-medium ${
                        u.role === 'ADMIN' ? 'bg-red-100 text-red-700' :
                        u.role === 'EDITOR' ? 'bg-blue-100 text-blue-700' :
                        u.role === 'AUTHOR' ? 'bg-gray-100 text-gray-700' :
                        (() => { const cr = customRoles.find((r) => r.name === u.role); return cr?.color || 'bg-purple-100 text-purple-700'; })()
                      }`}>{(() => { const cr = customRoles.find((r) => r.name === u.role); return cr?.label || u.role; })()}</span></td>
                      <td className="px-4 py-2 text-gray-500 text-xs">{formatDate(u.createdAt)}</td>
                      <td className="px-4 py-2 flex gap-2">
                        <button onClick={() => openEdit(u)} className="text-blue-600 hover:underline text-xs">Edit</button>
                        <button onClick={() => setCmsDeleteTarget(u)} className="text-red-600 hover:underline text-xs">Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {cmsUsers && (
            <Pagination
              page={cmsUsers.page}
              totalPages={cmsUsers.totalPages}
              total={cmsUsers.total}
              pageSize={cmsUsers.pageSize}
              onPageChange={setCmsPage}
              onPageSizeChange={(s) => { setCmsPageSize(s); setCmsPage(1); }}
            />
          )}
        </>
      )}

      {/* CMS user delete confirmation */}
      {cmsDeleteTarget && (
        <Modal title="Delete CMS User" onClose={() => setCmsDeleteTarget(null)} maxWidth="sm">
          <p className="text-sm text-gray-600 mb-5">
            Delete <span className="font-medium text-gray-900">{cmsDeleteTarget.name}</span> ({cmsDeleteTarget.email})? This cannot be undone.
          </p>
          <div className="flex gap-3">
            <button onClick={() => setCmsDeleteTarget(null)} className="flex-1 py-2.5 rounded-lg text-sm font-medium bg-gray-100 text-gray-700 hover:bg-gray-200">Cancel</button>
            <button onClick={handleCmsDelete} disabled={cmsDeleting} className="flex-1 py-2.5 rounded-lg text-sm font-medium bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">{cmsDeleting ? 'Deleting…' : 'Delete'}</button>
          </div>
        </Modal>
      )}

      {/* ─── Frontend Users Tab ─────────────────────────────────────────── */}
      {tab === 'frontend' && (
        <>
          {feError && <div className="bg-red-50 text-red-600 p-3 rounded mb-4 text-sm">{feError}</div>}

          {/* Search */}
          <div className="mb-4">
            <SearchInput value={feSearch} onChange={(v) => { setFeSearch(v); setFePage(1); }} placeholder="Search by name, email, or phone..." className="w-full max-w-md" />
          </div>

          {feLoading ? <TableSkeleton cols={6} rows={fePageSize} /> : !feUsers ? <EmptyState message="No frontend users found." /> : (
            <div className="bg-white rounded-lg shadow overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-gray-100">
                  <tr>
                    <th className="text-left px-4 py-2">Name</th>
                    <th className="text-left px-4 py-2">Email</th>
                    <th className="text-left px-4 py-2">Phone</th>
                    <th className="text-left px-4 py-2">
                      Status
                      <div className="mt-1">
                        <ColumnFilter kind="select" value={feActiveFilter} onChange={(v) => { setFeActiveFilter(v); setFePage(1); }} placeholder="All statuses"
                          options={[{ value: 'true', label: 'Active' }, { value: 'false', label: 'Disabled' }]} />
                      </div>
                    </th>
                    <th className="text-left px-4 py-2">Joined</th>
                    <th className="text-left px-4 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {feUsers.data.length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No records match the current filters.</td></tr>
                  )}
                  {feUsers.data.map((u) => (
                    <tr key={u.id} className={!u.active ? 'bg-red-50/30' : isLocked(u) ? 'bg-yellow-50/30' : ''}>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-accent-red/10 flex items-center justify-center text-accent-red text-xs font-bold">{u.name.charAt(0).toUpperCase()}</div>
                          <span className="font-medium">{u.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2 text-gray-500">{u.email}</td>
                      <td className="px-4 py-2 text-gray-500">{u.phone || '—'}</td>
                      <td className="px-4 py-2">
                        <div className="flex gap-1">
                          <span className={`px-2 py-0.5 rounded text-xs font-medium ${u.active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                            {u.active ? 'Active' : 'Disabled'}
                          </span>
                          {isLocked(u) && <span className="px-2 py-0.5 rounded text-xs font-medium bg-yellow-100 text-yellow-700">🔒 Locked</span>}
                          {u.mustChangePassword && <span className="px-2 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-700">🔑 Must change password</span>}
                        </div>
                      </td>
                      <td className="px-4 py-2 text-gray-500 text-xs">{formatDate(u.createdAt)}</td>
                      <td className="px-4 py-2">
                        <button onClick={() => setSelectedUser(u)} className="bg-blue-50 text-blue-600 px-3 py-1 rounded text-xs font-medium hover:bg-blue-100">Actions</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {feUsers && (
            <Pagination
              page={feUsers.page}
              totalPages={feUsers.totalPages}
              total={feUsers.total}
              pageSize={feUsers.pageSize}
              onPageChange={setFePage}
              onPageSizeChange={(s) => { setFePageSize(s); setFePage(1); }}
            />
          )}
        </>
      )}

      {/* Frontend user delete confirmation */}
      {feDeleteTarget && (
        <Modal title="Delete Frontend User" onClose={() => setFeDeleteTarget(null)} maxWidth="sm">
          <p className="text-sm text-gray-600 mb-5">
            Permanently delete <span className="font-medium text-gray-900">{feDeleteTarget.name}</span> ({feDeleteTarget.email})? This cannot be undone.
          </p>
          <div className="flex gap-3">
            <button onClick={() => setFeDeleteTarget(null)} className="flex-1 py-2.5 rounded-lg text-sm font-medium bg-gray-100 text-gray-700 hover:bg-gray-200">Cancel</button>
            <button onClick={deleteFeUser} disabled={feDeleting} className="flex-1 py-2.5 rounded-lg text-sm font-medium bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">{feDeleting ? 'Deleting…' : 'Delete permanently'}</button>
          </div>
        </Modal>
      )}

      {/* Unlock confirmation modal */}
      {unlockTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60]" onClick={() => setUnlockTarget(null)}>
          <div className="bg-white rounded-xl p-6 max-w-md mx-4 shadow-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center text-lg">🔓</div>
              <div>
                <h3 className="text-lg font-bold">Unlock account?</h3>
                <p className="text-sm text-gray-500">{unlockTarget.name}</p>
              </div>
            </div>
            <p className="text-sm text-gray-600 mb-1">
              Unlock <span className="font-medium text-gray-900">{unlockTarget.email}</span>?
            </p>
            <p className="text-sm text-gray-500 mb-5">
              A temporary password will be emailed to them and they must set a new password on next login.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setUnlockTarget(null)}
                className="flex-1 py-2.5 rounded-lg text-sm font-medium bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmUnlockFeUser}
                className="flex-1 py-2.5 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors"
              >
                Unlock &amp; send password
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Frontend User Action Modal */}
      {selectedUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setSelectedUser(null)}>
          <div className="bg-white rounded-xl p-6 max-w-md mx-4 shadow-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold">User Actions</h3>
              <button onClick={() => setSelectedUser(null)} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            {/* User info */}
            <div className="bg-gray-50 rounded-lg p-4 mb-4">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-accent-red/10 flex items-center justify-center text-accent-red font-bold">{selectedUser.name.charAt(0).toUpperCase()}</div>
                <div>
                  <p className="font-semibold">{selectedUser.name}</p>
                  <p className="text-xs text-gray-500">{selectedUser.email}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div><span className="text-gray-400">Phone:</span> <span className="text-gray-700">{selectedUser.phone || '—'}</span></div>
                <div><span className="text-gray-400">Joined:</span> <span className="text-gray-700">{formatDate(selectedUser.createdAt)}</span></div>
                {selectedUser.address && <div className="col-span-2"><span className="text-gray-400">Address:</span> <span className="text-gray-700">{selectedUser.address}</span></div>}
              </div>
              <div className="flex gap-2 mt-3">
                <span className={`px-2 py-0.5 rounded text-xs font-medium ${selectedUser.active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                  {selectedUser.active ? 'Active' : 'Disabled'}
                </span>
                {isLocked(selectedUser) && <span className="px-2 py-0.5 rounded text-xs font-medium bg-yellow-100 text-yellow-700">🔒 Locked ({selectedUser.failedLogins} failed attempts)</span>}
                {selectedUser.mustChangePassword && <span className="px-2 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-700">🔑 Must change password</span>}
              </div>
            </div>

            {/* Actions */}
            <div className="space-y-2">
              {/* Toggle active/disabled */}
              <button
                onClick={() => toggleFeUser(selectedUser.id)}
                className={`w-full py-2.5 rounded-lg text-sm font-medium transition-colors ${selectedUser.active ? 'bg-yellow-50 text-yellow-700 hover:bg-yellow-100 border border-yellow-200' : 'bg-green-50 text-green-700 hover:bg-green-100 border border-green-200'}`}
              >
                {selectedUser.active ? '⚠️ Deactivate Account' : '✅ Activate Account'}
              </button>

              {/* Unlock (only if locked) — also emails a one-time temp password */}
              {isLocked(selectedUser) && (
                <button
                  onClick={() => requestUnlockFeUser(selectedUser)}
                  disabled={feTempLoading === selectedUser.id || tempCooldownLeft > 0}
                  className="w-full py-2.5 rounded-lg text-sm font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 transition-colors disabled:opacity-50"
                >
                  {feTempLoading === selectedUser.id
                    ? 'Unlocking…'
                    : tempCooldownLeft > 0
                      ? `Unlock available in ${tempCooldownLeft}s`
                      : '🔓 Unlock & email temporary password'}
                </button>
              )}

              {/* Password reset */}
              <div className="rounded-lg border border-indigo-100 bg-indigo-50/40 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-indigo-500 mb-2">Password reset</p>
                {selectedUser.passwordReset && (
                  <p className="text-xs text-gray-500 mb-2">
                    Last sent {formatDate(selectedUser.passwordReset.lastSentAt)} • Expires {formatDate(selectedUser.passwordReset.expiresAt)} • Attempts {selectedUser.passwordReset.attempts}/5
                  </p>
                )}
                <button
                  onClick={() => sendFePasswordReset(selectedUser)}
                  disabled={!selectedUser.active || feResetLoading === selectedUser.id || resetCooldownLeft > 0}
                  className="w-full py-2.5 rounded-lg text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700 transition-colors disabled:opacity-50"
                >
                  {feResetLoading === selectedUser.id
                    ? 'Sending…'
                    : resetCooldownLeft > 0
                      ? `Resend available in ${resetCooldownLeft}s`
                      : selectedUser.passwordReset ? '🔁 Resend password reset email' : '📧 Send password reset email'}
                </button>
                {resetCooldownLeft > 0 && <p className="text-xs text-indigo-400 mt-1">Cooldown {resetCooldownLeft}s — the user can still use the code already sent.</p>}
                {!selectedUser.active && <p className="text-xs text-gray-400 mt-1">Activate the account to send a reset code.</p>}
              </div>

              {/* Temporary password */}
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-600 mb-1">Temporary password</p>
                <p className="text-xs text-gray-500 mb-2">
                  Generates a one-time password and emails it to the user. They must set a new password on next login.
                  {selectedUser.lastTempPasswordAt && ` Last issued ${formatDate(selectedUser.lastTempPasswordAt)}.`}
                </p>
                <button
                  onClick={() => sendFeTempPassword(selectedUser)}
                  disabled={!selectedUser.active || feTempLoading === selectedUser.id || tempCooldownLeft > 0}
                  className="w-full py-2.5 rounded-lg text-sm font-medium bg-amber-500 text-white hover:bg-amber-600 transition-colors disabled:opacity-50"
                >
                  {feTempLoading === selectedUser.id
                    ? 'Generating…'
                    : tempCooldownLeft > 0
                      ? `Available in ${tempCooldownLeft}s`
                      : '🔑 Email temporary password'}
                </button>
                {!selectedUser.active && <p className="text-xs text-gray-400 mt-1">Activate the account to issue a temporary password.</p>}
              </div>

              {/* Delete */}
              <button
                onClick={() => setFeDeleteTarget(selectedUser)}
                className="w-full py-2.5 rounded-lg text-sm font-medium bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 transition-colors"
              >
                🗑️ Delete Account Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

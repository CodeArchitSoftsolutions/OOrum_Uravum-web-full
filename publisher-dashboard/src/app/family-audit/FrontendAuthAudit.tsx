'use client';

import { Fragment, useEffect, useState, useCallback, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { adminFetch, AdminApiError, toQueryString } from '@/lib/api';
import Pagination from '@/components/ui/Pagination';

// ─── Types ───────────────────────────────────────────────────────────────────

interface DeviceInfo {
  browser?: string;
  os?: string;
  deviceType?: string;
}

interface AuthEvent {
  id: string;
  action: string; // frontendAuth.<group>.<result>
  actorEmail: string | null;
  actorName: string | null;
  actorRole: string | null;
  entityType: string | null;
  entityId: string | null;
  entityLabel: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  device: DeviceInfo | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

interface PaginatedEvents {
  data: AuthEvent[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const GROUPS = [
  { value: '', label: 'All events' },
  { value: 'login', label: 'Login' },
  { value: 'register', label: 'Sign-up' },
  { value: 'google', label: 'Google sign-in' },
  { value: 'password_reset', label: 'Password reset' },
] as const;

const RESULTS = [
  { value: '', label: 'All results' },
  { value: 'success', label: 'Success' },
  { value: 'failed', label: 'Failed / blocked' },
] as const;

const GROUP_LABELS: Record<string, string> = {
  login: 'Login',
  register: 'Sign-up',
  google: 'Google',
  password_reset: 'Pwd reset',
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function parseAction(action: string): { group: string; result: string } {
  const parts = action.split('.');
  return { group: parts[1] ?? '', result: parts[2] ?? '' };
}

function humanize(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value).replace(/_/g, ' ');
}

function detailRows(event: AuthEvent): [string, string][] {
  const meta = (event.metadata ?? {}) as Record<string, unknown>;
  const rows: [string, string][] = [];
  if (meta.reason) rows.push(['Reason', humanize(meta.reason)]);
  if (meta.stage) rows.push(['Stage', humanize(meta.stage)]);
  if (meta.method) rows.push(['Method', humanize(meta.method)]);
  if (meta.attempts !== undefined) rows.push(['Attempts', String(meta.attempts)]);
  if (meta.locked !== undefined) rows.push(['Account locked', meta.locked ? 'Yes' : 'No']);
  if (meta.newUser !== undefined) rows.push(['New account', meta.newUser ? 'Yes' : 'No']);
  if (event.entityId) rows.push(['User ID', event.entityId]);
  return rows;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function FrontendAuthAudit() {
  const { token, hasRole } = useAuth();
  const isAdmin = hasRole('ADMIN');
  const [events, setEvents] = useState<AuthEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [group, setGroup] = useState('');
  const [result, setResult] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setQ(searchInput.trim());
      setPage(1);
    }, 400);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [searchInput]);

  const fetchEvents = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setListError('');
    try {
      const qs = toQueryString({ page, pageSize, q, group, result });
      const data = await adminFetch<PaginatedEvents>(`/public-auth/admin/frontend-auth-events${qs}`, { token });
      setEvents(data.data);
      setTotal(data.total);
      setTotalPages(data.totalPages);
      setPage(data.page);
    } catch (err) {
      setListError(err instanceof AdminApiError ? err.message : 'Failed to load auth events');
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, q, group, result]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  const hasFilters = !!(q || group || result);

  const deleteEvent = async (event: AuthEvent) => {
    if (!token || !isAdmin) return;
    const who = event.actorEmail || event.actorName || 'this attempt';
    if (!window.confirm(`Delete this auth event for ${who}? This cannot be undone.`)) return;
    setDeletingId(event.id);
    setListError('');
    try {
      await adminFetch(`/public-auth/admin/frontend-auth-events/${event.id}`, { token, method: 'DELETE' });
      await fetchEvents();
    } catch (err) {
      setListError(err instanceof AdminApiError ? err.message : 'Failed to delete auth event');
    } finally {
      setDeletingId(null);
    }
  };

  const resetFilters = () => {
    setGroup('');
    setResult('');
    setSearchInput('');
    setQ('');
    setPage(1);
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm text-gray-500">
          Sign-in and sign-up attempts on the public site — {total} event{total === 1 ? '' : 's'}
        </p>
        <button
          onClick={fetchEvents}
          className="px-4 py-2 bg-blue-600 text-white rounded text-sm hover:bg-blue-700 min-h-[40px]"
        >
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-lg shadow p-4 mb-4 flex flex-col md:flex-row gap-3">
        <input
          type="text"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search email, name, IP, or action…"
          aria-label="Search auth events"
          className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <select
          value={group}
          onChange={(e) => { setGroup(e.target.value); setPage(1); }}
          aria-label="Filter by event type"
          className="border border-gray-300 rounded px-3 py-2 text-sm bg-white min-h-[44px]"
        >
          {GROUPS.map((g) => (
            <option key={g.value} value={g.value}>{g.label}</option>
          ))}
        </select>
        <select
          value={result}
          onChange={(e) => { setResult(e.target.value); setPage(1); }}
          aria-label="Filter by result"
          className="border border-gray-300 rounded px-3 py-2 text-sm bg-white min-h-[44px]"
        >
          {RESULTS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </select>
        {hasFilters && (
          <button
            onClick={resetFilters}
            className="px-3 py-2 border border-gray-300 rounded text-sm text-gray-600 hover:bg-gray-50 min-h-[44px]"
          >
            Clear
          </button>
        )}
      </div>

      {listError && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded p-3 mb-4 text-sm" role="alert">{listError}</div>
      )}

      {loading ? (
        <p className="text-gray-500">Loading…</p>
      ) : events.length === 0 ? (
        <div className="bg-white rounded-lg shadow p-8 text-center text-gray-500">
          {hasFilters ? 'No auth events match the current filters.' : 'No frontend sign-in or sign-up attempts recorded yet.'}
        </div>
      ) : (
        <div className="bg-white rounded-lg shadow overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-gray-500">
                <th className="px-4 py-3 font-semibold">When</th>
                <th className="px-4 py-3 font-semibold">Event</th>
                <th className="px-4 py-3 font-semibold">User</th>
                <th className="px-4 py-3 font-semibold">IP</th>
                <th className="px-4 py-3 font-semibold">Device</th>
                <th className="px-4 py-3 font-semibold">Detail</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => {
                const { group: g, result: r } = parseAction(event.action);
                const failed = r === 'failed';
                const knownUser = !!event.entityId;
                const deviceLabel = event.device
                  ? [event.device.browser, event.device.os, event.device.deviceType].filter(Boolean).join(' · ')
                  : '—';
                const isOpen = expanded === event.id;
                return (
                  <Fragment key={event.id}>
                    <tr
                      onClick={() => setExpanded(isOpen ? null : event.id)}
                      className="border-b last:border-0 hover:bg-gray-50 cursor-pointer"
                    >
                      <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                        {new Date(event.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded text-xs font-bold bg-gray-100 text-gray-700">
                            {GROUP_LABELS[g] ?? g}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-xs font-bold ${
                              failed ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800'
                            }`}
                          >
                            {failed ? 'Failed' : 'Success'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {event.actorName || event.actorEmail ? (
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{event.actorName || '—'}</p>
                            <p className="text-xs text-gray-500 truncate">{event.actorEmail || '—'}</p>
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400 italic">Unknown user</span>
                        )}
                        {!knownUser && (event.actorEmail || event.actorName) && (
                          <span className="text-[10px] text-amber-600">(no account)</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">{event.ipAddress || '—'}</td>
                      <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">{deviceLabel}</td>
                      <td className="px-4 py-3 text-xs text-gray-600">
                        {humanize((event.metadata as Record<string, unknown> | null)?.reason)}
                        {(event.metadata as Record<string, unknown> | null)?.stage
                          ? ` · ${humanize((event.metadata as Record<string, unknown>).stage)}`
                          : ''}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-b last:border-0 bg-gray-50">
                        <td colSpan={6} className="px-4 py-3">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1 text-xs">
                            {detailRows(event).map(([k, v]) => (
                              <div key={k} className="flex gap-2">
                                <span className="font-semibold text-gray-500 w-28 shrink-0">{k}</span>
                                <span className="text-gray-800 break-all">{v}</span>
                              </div>
                            ))}
                            {event.userAgent && (
                              <div className="flex gap-2 md:col-span-2">
                                <span className="font-semibold text-gray-500 w-28 shrink-0">User agent</span>
                                <span className="text-gray-800 break-all">{event.userAgent}</span>
                              </div>
                            )}
                          </div>
                          {isAdmin && (
                            <div className="mt-3 flex justify-end">
                              <button
                                onClick={(e) => { e.stopPropagation(); deleteEvent(event); }}
                                disabled={deletingId === event.id}
                                className="px-3 py-1.5 min-h-[40px] text-xs font-medium text-red-600 border border-red-200 rounded hover:bg-red-50 disabled:opacity-50"
                              >
                                {deletingId === event.id ? 'Deleting…' : 'Delete event'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {total > 0 && (
        <div className="mt-2">
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
            pageSizeOptions={[10, 20, 50, 100]}
            disabled={loading}
          />
        </div>
      )}
    </div>
  );
}

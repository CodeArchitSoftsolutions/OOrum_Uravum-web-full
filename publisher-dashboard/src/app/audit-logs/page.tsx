'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { adminFetch, AdminApiError, toQueryString } from '@/lib/api';

// ─── Types ───────────────────────────────────────────────────────────────────

interface AuditEntry {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorName: string | null;
  actorRole: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityLabel: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  device: { browser?: string; os?: string; deviceType?: string } | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

interface PaginatedAudit {
  data: AuditEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const PAGE_SIZE = 25;

function actionBadge(action: string): string {
  if (action.includes('delete')) return 'bg-red-100 text-red-700';
  if (action.includes('approve') || action.includes('publish')) return 'bg-green-100 text-green-700';
  if (action.includes('reject')) return 'bg-orange-100 text-orange-700';
  if (action.includes('login_failed') || action.includes('blocked')) return 'bg-red-100 text-red-700';
  if (action.includes('login')) return 'bg-blue-100 text-blue-700';
  if (action.includes('create')) return 'bg-emerald-100 text-emerald-700';
  return 'bg-gray-100 text-gray-700';
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function AuditLogsPage() {
  const { token } = useAuth();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters
  const [q, setQ] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [entityFilter, setEntityFilter] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const fetchLogs = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const qs = toQueryString({
        page, pageSize: PAGE_SIZE, q: q || undefined,
        action: actionFilter || undefined,
        entityType: entityFilter || undefined,
        from: from || undefined, to: to || undefined,
      });
      const data = await adminFetch<PaginatedAudit>(`/audit-logs${qs}`, { token });
      setEntries(data.data);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load audit logs');
    } finally {
      setLoading(false);
    }
  }, [token, page, q, actionFilter, entityFilter, from, to]);

  useEffect(() => { fetchLogs(); }, [fetchLogs]);

  const applyFilters = () => { setPage(1); fetchLogs(); };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Audit Log</h1>
          <p className="text-sm text-gray-500 mt-1">{total} recorded {total === 1 ? 'event' : 'events'} — CMS user activity with IP and device details</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-lg border border-gray-200 p-4 mb-4 flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs font-medium text-gray-600 mb-1">Search</label>
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applyFilters()}
            placeholder="Actor, action, or entity…" className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Action</label>
          <input value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} placeholder="e.g. article"
            className="border border-gray-300 rounded px-3 py-1.5 text-sm w-36" />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">Entity</label>
          <select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)} className="border border-gray-300 rounded px-3 py-1.5 text-sm">
            <option value="">All</option>
            {['article', 'obituary', 'category', 'tag', 'media', 'comment', 'video', 'advertisement', 'user', 'frontend_user', 'settings', 'video_category', 'category_icon'].map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">From</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="border border-gray-300 rounded px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">To</label>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="border border-gray-300 rounded px-3 py-1.5 text-sm" />
        </div>
        <button onClick={applyFilters} className="bg-blue-600 text-white px-4 py-1.5 rounded text-sm hover:bg-blue-700">Apply</button>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded px-4 py-3 mb-4 text-sm">{error}</div>}

      <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500 uppercase">
            <tr>
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Entity</th>
              <th className="px-4 py-3">IP Address</th>
              <th className="px-4 py-3">Device</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">Loading…</td></tr>
            ) : entries.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No audit events found</td></tr>
            ) : entries.map((e) => (
              <tr key={e.id} className="hover:bg-gray-50">
                <td className="px-4 py-2 text-xs text-gray-500 whitespace-nowrap">{fmtTime(e.createdAt)}</td>
                <td className="px-4 py-2">
                  <p className="font-medium text-gray-800">{e.actorName || e.actorEmail || '—'}</p>
                  <p className="text-xs text-gray-400">{e.actorEmail}{e.actorRole ? ` · ${e.actorRole}` : ''}</p>
                </td>
                <td className="px-4 py-2">
                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${actionBadge(e.action)}`}>{e.action}</span>
                </td>
                <td className="px-4 py-2 text-xs text-gray-600">
                  {e.entityLabel
                    ? <span title={e.entityId ?? ''}>{e.entityLabel}{e.entityType ? ` (${e.entityType})` : ''}</span>
                    : <span className="text-gray-300">{e.entityType || '—'}</span>}
                </td>
                <td className="px-4 py-2 text-xs text-gray-600 font-mono">{e.ipAddress || '—'}</td>
                <td className="px-4 py-2 text-xs text-gray-600">
                  {e.device
                    ? <span title={e.userAgent ?? ''}>{e.device.browser} · {e.device.os} · {e.device.deviceType}</span>
                    : <span className="text-gray-300">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4">
          <p className="text-xs text-gray-500">Page {page} of {totalPages}</p>
          <div className="flex gap-2">
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1 border border-gray-300 rounded text-sm disabled:opacity-40 hover:bg-gray-50">Previous</button>
            <button disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 border border-gray-300 rounded text-sm disabled:opacity-40 hover:bg-gray-50">Next</button>
          </div>
        </div>
      )}
    </div>
  );
}

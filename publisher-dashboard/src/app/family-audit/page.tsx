'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { adminFetch, AdminApiError, toQueryString } from '@/lib/api';
import FrontendAuthAudit from './FrontendAuthAudit';

// ─── Types ───────────────────────────────────────────────────────────────────

interface FamilyPerson {
  name: string;
  alive: boolean;
}

type FamilyData = Record<string, FamilyPerson[]>;

interface AuditEntry {
  id: string;
  familyId: string | null;
  label: string | null;
  version: number;
  action: 'CREATED' | 'UPDATED' | 'DELETED' | string;
  createdAt: string;
  beforeData: FamilyData | null;
  afterData: FamilyData;
  user: { id: string; name: string; email: string } | null;
}

interface PaginatedAudit {
  data: AuditEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface AuditUser {
  id: string;
  name: string;
  email: string;
}

const FIELD_LABELS: Record<string, string> = {
  spouse: "Wife's / Husband's Name",
  sonsInLaw: "Son(s)-in-Law / Son's Wife",
  daughtersInLaw: "Daughter(s)-in-Law / Daughter's Husband",
  brothers: 'Brother(s)',
  sisters: 'Sister(s)',
  sons: 'Son(s)',
  daughters: 'Daughter(s)',
  grandchildren: "Grandchildren's",
};

const ACTIONS = ['CREATED', 'UPDATED', 'DELETED'] as const;
const PAGE_SIZES = [10, 20, 50];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function renderData(data: FamilyData | null | undefined) {
  if (!data || Object.keys(data).length === 0) {
    return <p className="text-xs text-gray-400 italic">No data</p>;
  }
  return (
    <div className="space-y-2">
      {Object.entries(FIELD_LABELS).map(([key, label]) => {
        const list = data[key];
        if (!list || list.length === 0) return null;
        return (
          <div key={key}>
            <p className="text-xs font-semibold text-gray-600">{label}</p>
            <ul className="text-xs text-gray-800 list-disc list-inside">
              {list.map((p, i) => (
                <li key={i}>
                  {p.name} <span className={p.alive ? 'text-green-700' : 'text-gray-500'}>({p.alive ? 'Alive' : 'Deceased'})</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function pageWindow(page: number, totalPages: number): (number | '…')[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set<number>([1, totalPages, page - 1, page, page + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) out.push('…');
    out.push(sorted[i]);
  }
  return out;
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function FamilyAuditPage() {
  const { token, hasRole } = useAuth();
  const isAdmin = hasRole('ADMIN');
  const [tab, setTab] = useState<'family' | 'auth'>('family');
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);

  // Filters
  const [users, setUsers] = useState<AuditUser[]>([]);
  const [userId, setUserId] = useState('');
  const [action, setAction] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load filterable users once
  useEffect(() => {
    if (!token) return;
    adminFetch<{ data: AuditUser[] }>('/public-auth/admin/family-audit/users', { token })
      .then((d) => setUsers(d.data))
      .catch(() => {});
  }, [token]);

  // Debounce keyword search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setQ(searchInput.trim());
      setPage(1);
    }, 400);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [searchInput]);

  const fetchAudit = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setListError('');
    try {
      const qs = toQueryString({ page, pageSize, userId, action, q });
      const data = await adminFetch<PaginatedAudit>(`/public-auth/admin/family-audit${qs}`, { token });
      setEntries(data.data);
      setTotal(data.total);
      setTotalPages(data.totalPages);
      setPage(data.page);
    } catch (err) {
      setListError(err instanceof AdminApiError ? err.message : 'Failed to load audit trail');
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, userId, action, q]);

  useEffect(() => {
    fetchAudit();
  }, [fetchAudit]);

  const resetFilters = () => {
    setUserId('');
    setAction('');
    setSearchInput('');
    setQ('');
    setPage(1);
  };

  const hasFilters = !!(userId || action || q);

  const [deletingId, setDeletingId] = useState<string | null>(null);

  const deleteEntry = async (entry: AuditEntry) => {
    if (!token || !isAdmin) return;
    const label = entry.label ? ` "${entry.label}"` : '';
    if (!window.confirm(`Delete this ${entry.action} audit entry${label}? This cannot be undone.`)) return;
    setDeletingId(entry.id);
    setListError('');
    try {
      await adminFetch(`/public-auth/admin/family-audit/${entry.id}`, { token, method: 'DELETE' });
      await fetchAudit();
    } catch (err) {
      setListError(err instanceof AdminApiError ? err.message : 'Failed to delete audit entry');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Audit Trail</h1>
          <p className="text-sm text-gray-500 mt-1">
            Family details history and frontend sign-in / sign-up activity
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-4 border-b border-gray-200" role="tablist" aria-label="Audit sections">
        {([
          { id: 'family', label: 'Family Details' },
          { id: 'auth', label: 'Frontend Sign-in / Sign-up' },
        ] as const).map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2.5 text-sm font-medium rounded-t-lg -mb-px border-b-2 min-h-[44px] ${
              tab === t.id
                ? 'border-blue-600 text-blue-700 bg-white'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'auth' ? (
        <FrontendAuthAudit />
      ) : (
      <>
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm text-gray-500">
          Version history of saved obituary family details — {total} entr{total === 1 ? 'y' : 'ies'}
        </p>
        <button
          onClick={fetchAudit}
          className="px-4 py-2 bg-blue-600 text-white rounded text-sm hover:bg-blue-700 min-h-[44px]"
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
          placeholder="Search label, user, or member name…"
          className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <select
          value={userId}
          onChange={(e) => { setUserId(e.target.value); setPage(1); }}
          className="border border-gray-300 rounded px-3 py-2 text-sm bg-white"
        >
          <option value="">All users</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} ({u.email})
            </option>
          ))}
        </select>
        <select
          value={action}
          onChange={(e) => { setAction(e.target.value); setPage(1); }}
          className="border border-gray-300 rounded px-3 py-2 text-sm bg-white"
        >
          <option value="">All actions</option>
          {ACTIONS.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
        {hasFilters && (
          <button
            onClick={resetFilters}
            className="px-3 py-2 border border-gray-300 rounded text-sm text-gray-600 hover:bg-gray-50"
          >
            Clear
          </button>
        )}
      </div>

      {listError && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded p-3 mb-4 text-sm">{listError}</div>
      )}

      {loading ? (
        <p className="text-gray-500">Loading…</p>
      ) : entries.length === 0 ? (
        <div className="bg-white rounded-lg shadow p-8 text-center text-gray-500">
          {hasFilters ? 'No audit entries match the current filters.' : 'No family detail saves recorded yet.'}
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => (
            <div key={entry.id} className="bg-white rounded-lg shadow overflow-hidden">
              <button
                onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}
                className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-gray-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-bold ${
                      entry.action === 'CREATED'
                        ? 'bg-green-100 text-green-800'
                        : entry.action === 'DELETED'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-blue-100 text-blue-800'
                    }`}
                  >
                    {entry.action}
                  </span>
                  <span className="text-sm font-medium">v{entry.version}</span>
                  {entry.label && (
                    <span className="text-xs bg-gray-100 text-gray-700 px-2 py-0.5 rounded truncate max-w-[180px]">
                      {entry.label}
                    </span>
                  )}
                  <span className="text-sm text-gray-700 truncate">
                    {entry.user ? `${entry.user.name} (${entry.user.email})` : 'Unknown user'}
                  </span>
                </div>
                <span className="text-xs text-gray-500 shrink-0 ml-4">
                  {new Date(entry.createdAt).toLocaleString()}
                </span>
              </button>

              {expanded === entry.id && (
                <div className="border-t border-gray-100 px-4 py-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <h3 className="text-xs font-bold text-gray-500 uppercase mb-2">Before (v{entry.version - 1})</h3>
                      {renderData(entry.beforeData)}
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-gray-500 uppercase mb-2">After (v{entry.version})</h3>
                      {renderData(entry.afterData)}
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="mt-4 pt-3 border-t border-gray-100 flex justify-end">
                      <button
                        onClick={() => deleteEntry(entry)}
                        disabled={deletingId === entry.id}
                        className="px-3 py-1.5 min-h-[40px] text-xs font-medium text-red-600 border border-red-200 rounded hover:bg-red-50 disabled:opacity-50"
                      >
                        {deletingId === entry.id ? 'Deleting…' : 'Delete entry'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-6">
          <div className="flex items-center gap-2 text-sm text-gray-600">
            <span>Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
              className="border border-gray-300 rounded px-2 py-1 text-sm bg-white"
            >
              {PAGE_SIZES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="px-3 py-1.5 border rounded text-sm disabled:opacity-40"
            >
              Previous
            </button>
            {pageWindow(page, totalPages).map((p, i) =>
              p === '…' ? (
                <span key={`e${i}`} className="px-2 text-gray-400">…</span>
              ) : (
                <button
                  key={p}
                  onClick={() => setPage(p)}
                  disabled={loading}
                  className={`px-3 py-1.5 border rounded text-sm ${
                    p === page ? 'bg-blue-600 text-white border-blue-600' : 'hover:bg-gray-50'
                  }`}
                >
                  {p}
                </button>
              ),
            )}
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="px-3 py-1.5 border rounded text-sm disabled:opacity-40"
            >
              Next
            </button>
          </div>
          <span className="text-sm text-gray-500">Page {page} of {totalPages}</span>
        </div>
      )}
      </>
      )}
    </div>
  );
}

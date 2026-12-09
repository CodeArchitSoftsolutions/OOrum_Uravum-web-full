'use client';

import { useCallback, useEffect, useState } from 'react';
import { adminFetch, AdminApiError, toQueryString } from '@/lib/api';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import SearchInput from '@/components/ui/SearchInput';
import { useToast } from '@/components/Toast';

interface TributeObituary {
  id: string;
  name: string;
  slug: string;
  status: string;
}

interface Tribute {
  id: string;
  displayName: string;
  content: string;
  sticker: string | null;
  status: string;
  createdAt: string;
  obituaryId: string;
  frontendUserId: string | null;
  obituary: TributeObituary;
  frontendUser: { id: string; name: string; email: string } | null;
}

interface PaginatedTributes {
  data: Tribute[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface Props {
  token: string;
  obituary: { id: string; name: string; status: string; dateOfDeath: string | null; submitterName: string | null };
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const STATUS_BADGE: Record<string, string> = {
  PENDING: 'bg-yellow-100 text-yellow-700',
  APPROVED: 'bg-green-100 text-green-700',
  FLAGGED: 'bg-orange-100 text-orange-700',
  REJECTED: 'bg-red-100 text-red-700',
};

export default function ObituaryTributesModal({ token, obituary, canEdit, canDelete, onClose }: Props) {
  const { showToast } = useToast();
  const [tributes, setTributes] = useState<Tribute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Tribute | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchTributes = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params: Record<string, unknown> = { obituaryId: obituary.id, page, pageSize };
      if (statusFilter) params.status = statusFilter;
      if (search) params.search = search;
      const data = await adminFetch<PaginatedTributes>(`/tributes/admin${toQueryString(params)}`, { token });
      setTributes(data.data);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load tributes');
    } finally {
      setLoading(false);
    }
  }, [token, obituary.id, page, pageSize, statusFilter, search]);

  useEffect(() => { fetchTributes(); }, [fetchTributes]);

  const setStatus = async (id: string, action: 'approve' | 'reject') => {
    try {
      await adminFetch(`/tributes/${id}/${action}`, { token, method: 'PUT' });
      await fetchTributes();
      showToast(`Tribute ${action === 'approve' ? 'approved' : 'rejected'}`);
    } catch (err) {
      showToast(err instanceof AdminApiError ? err.message : 'Action failed', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await adminFetch(`/tributes/${deleteTarget.id}`, { token, method: 'DELETE' });
      setDeleteTarget(null);
      await fetchTributes();
      showToast('Tribute deleted');
    } catch (err) {
      showToast(err instanceof AdminApiError ? err.message : 'Failed to delete tribute', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal onClose={onClose} title={`Tributes — ${obituary.name}`} maxWidth="max-w-3xl">
      {/* Related obituary summary */}
      <div className="mb-4 rounded-lg bg-gray-50 border border-gray-200 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className={`px-2 py-0.5 rounded text-xs font-medium ${STATUS_BADGE[obituary.status] || 'bg-gray-100 text-gray-600'}`}>{obituary.status}</span>
          {obituary.dateOfDeath && <span className="text-gray-600">Died {new Date(obituary.dateOfDeath).toLocaleDateString('en-US', { timeZone: 'UTC' })}</span>}
          {obituary.submitterName && <span className="text-gray-500">Submitted by {obituary.submitterName}</span>}
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="w-full sm:w-64">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search tributes..." />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="border border-gray-300 rounded px-2 py-1.5 text-sm"
        >
          <option value="">All statuses</option>
          <option value="PENDING">Pending</option>
          <option value="FLAGGED">Flagged</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      {error && <div className="bg-red-50 text-red-600 p-3 rounded mb-4 text-sm">{error}</div>}

      {/* Tribute list */}
      {loading ? (
        <p className="text-sm text-gray-400 py-8 text-center">Loading…</p>
      ) : tributes.length === 0 ? (
        <p className="text-sm text-gray-400 py-8 text-center">No tributes match the current filters.</p>
      ) : (
        <div className="space-y-3">
          {tributes.map((t) => (
            <div key={t.id} className="border border-gray-200 rounded-lg p-3">
              <div className="flex items-start gap-3">
                {t.sticker && <span className="text-2xl leading-none shrink-0">{t.sticker}</span>}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-gray-800">{t.displayName}</span>
                    {t.frontendUser?.email && <span className="text-gray-400">({t.frontendUser.email})</span>}
                    <span className="text-gray-400">·</span>
                    <time className="text-gray-400">{formatDate(t.createdAt)}</time>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${STATUS_BADGE[t.status] || 'bg-gray-100 text-gray-600'}`}>{t.status}</span>
                  </div>
                  {t.content && <p className="mt-1.5 text-sm text-gray-700 whitespace-pre-wrap break-words">{t.content}</p>}
                  <div className="mt-2 flex gap-2">
                    {canEdit && t.status !== 'APPROVED' && (
                      <button onClick={() => setStatus(t.id, 'approve')} className="text-green-700 bg-green-50 px-2 py-0.5 rounded text-xs font-medium hover:bg-green-100">Approve</button>
                    )}
                    {canEdit && t.status !== 'REJECTED' && (
                      <button onClick={() => setStatus(t.id, 'reject')} className="text-yellow-700 bg-yellow-50 px-2 py-0.5 rounded text-xs font-medium hover:bg-yellow-100">Reject</button>
                    )}
                    {canDelete && (
                      <button onClick={() => setDeleteTarget(t)} className="text-red-600 hover:underline text-xs px-1">Delete</button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {tributes.length > 0 && (
        <Pagination
          page={page}
          totalPages={totalPages}
          total={total}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
          pageSizeOptions={[10, 20, 50]}
        />
      )}

      {/* Delete confirm */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4" onClick={() => !deleting && setDeleteTarget(null)} role="dialog" aria-modal="true">
          <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-gray-900 text-center mb-2">Delete tribute?</h3>
            <p className="text-sm text-gray-500 text-center mb-5">
              This permanently removes the tribute by <span className="font-medium">{deleteTarget.displayName}</span>. This cannot be undone.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setDeleteTarget(null)} disabled={deleting} className="flex-1 bg-gray-100 text-gray-700 px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-gray-200 disabled:opacity-50">Cancel</button>
              <button onClick={handleDelete} disabled={deleting} className="flex-1 bg-red-600 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50">
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

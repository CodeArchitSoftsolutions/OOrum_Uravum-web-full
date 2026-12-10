'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionsContext';
import { adminFetch, AdminApiError, toQueryString } from '@/lib/api';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import SearchInput from '@/components/ui/SearchInput';
import EmptyState from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { ToastContainer, useToast } from '@/components/Toast';

interface Tribute {
  id: string;
  displayName: string;
  content: string;
  sticker: string | null;
  status: string;
  createdAt: string;
  obituary: { id: string; name: string; slug: string; status: string };
  frontendUser: { id: string; name: string; email: string } | null;
}

interface PaginatedTributes {
  data: Tribute[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-yellow-100 text-yellow-700',
  APPROVED: 'bg-green-100 text-green-700',
  FLAGGED: 'bg-orange-100 text-orange-700',
  REJECTED: 'bg-red-100 text-red-700',
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function TributesManagement() {
  const { token } = useAuth();
  const { canAccess, canAction } = usePermissions();
  const canDelete = canAction('obituaries', 'delete');
  const { toasts, showToast, dismiss } = useToast();
  const [tributes, setTributes] = useState<Tribute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<Tribute | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchTributes = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const qs = toQueryString({ search: search || undefined, page, pageSize });
      const data = await adminFetch<PaginatedTributes>(`/tributes/admin${qs}`, { token });
      setTributes(data.data);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load tributes');
    } finally {
      setLoading(false);
    }
  }, [token, search, page, pageSize]);

  useEffect(() => {
    void fetchTributes();
  }, [fetchTributes]);

  const handleDelete = async () => {
    if (!token || !deleteTarget || !canDelete) return;
    setDeleting(true);
    try {
      await adminFetch(`/tributes/${deleteTarget.id}`, { token, method: 'DELETE' });
      setDeleteTarget(null);
      showToast('Tribute deleted');
      if (tributes.length === 1 && page > 1) {
        setPage((current) => current - 1);
      } else {
        await fetchTributes();
      }
    } catch (err) {
      showToast(err instanceof AdminApiError ? err.message : 'Failed to delete tribute', 'error');
    } finally {
      setDeleting(false);
    }
  };

  if (!canAccess('obituaries')) {
    return (
      <div>
        <h1 className="text-2xl font-bold mb-4">Tributes</h1>
        <p className="text-red-600">Obituary access required.</p>
      </div>
    );
  }

  return (
    <div>
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold">Tributes</h1>
          <p className="mt-1 text-sm text-gray-500">User tributes appear as soon as they are submitted.</p>
        </div>
        <SearchInput
          value={search}
          onChange={(value) => { setSearch(value); setPage(1); }}
          placeholder="Search tribute, user, or obituary…"
          className="w-72"
        />
      </div>

      {error && (
        <div className="mb-4 flex items-center justify-between rounded bg-red-50 p-3 text-sm text-red-600">
          <span>{error}</span>
          <button onClick={() => void fetchTributes()} className="text-red-700 underline text-xs">Retry</button>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="space-y-2 rounded-lg bg-white p-4 shadow">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ))}
        </div>
      ) : tributes.length === 0 ? (
        <EmptyState message="No tributes found." />
      ) : (
        <div className="space-y-3">
          {tributes.map((tribute) => (
            <article key={tribute.id} className="rounded-lg bg-white p-4 shadow">
              <div className="flex items-start gap-3">
                {tribute.sticker && <span className="text-2xl leading-none">{tribute.sticker}</span>}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold text-sm">{tribute.displayName}</span>
                    {tribute.frontendUser?.email && (
                      <span className="text-xs text-gray-400">{tribute.frontendUser.email}</span>
                    )}
                    <time className="text-xs text-gray-400">{formatDate(tribute.createdAt)}</time>
                    <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_COLORS[tribute.status] || 'bg-gray-100 text-gray-600'}`}>
                      {tribute.status}
                    </span>
                  </div>
                  {tribute.content && (
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-700">{tribute.content}</p>
                  )}
                  <p className="mt-2 text-xs text-gray-500">For: {tribute.obituary.name}</p>
                </div>
                {canDelete && (
                  <button
                    onClick={() => setDeleteTarget(tribute)}
                    className="shrink-0 text-xs text-red-600 hover:underline"
                  >
                    Delete
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && tributes.length > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          totalPages={totalPages}
          onPageChange={setPage}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          pageSizeOptions={[10, 20, 50]}
        />
      )}

      {deleteTarget && (
        <Modal
          onClose={() => !deleting && setDeleteTarget(null)}
          title="Delete tribute?"
          maxWidth="max-w-sm"
          hideClose
        >
          <p className="mb-5 text-sm text-gray-600">
            Permanently delete the tribute by <span className="font-medium">{deleteTarget.displayName}</span>? This cannot be undone.
          </p>
          <div className="flex gap-3">
            <button
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
              className="flex-1 rounded bg-gray-100 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={() => void handleDelete()}
              disabled={deleting || !canDelete}
              className="flex-1 rounded bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

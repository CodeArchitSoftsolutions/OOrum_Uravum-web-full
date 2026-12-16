'use client';

import { useEffect, useState, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionsContext';
import { adminFetch, AdminApiError, toQueryString } from '@/lib/api';
import { ToastContainer, useToast } from '@/components/Toast';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import SearchInput from '@/components/ui/SearchInput';
import { TableSkeleton } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import ColumnFilter from '@/components/ui/ColumnFilter';

// ─── Types ───────────────────────────────────────────────────────────────────

interface Tag {
  id: string;
  name: string;
  slug: string;
  _count?: { articles: number };
}

interface Paginated<T> { data: T[]; total: number; page: number; pageSize: number; totalPages: number; }

// ─── Component ───────────────────────────────────────────────────────────────

export default function TagsPage() {
  const { token } = useAuth();
  const { canAction } = usePermissions();
  const { toasts, showToast, dismiss } = useToast();
  const [tags, setTags] = useState<Paginated<Tag> | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [hasArticlesFilter, setHasArticlesFilter] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Tag | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [listError, setListError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Inline editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editError, setEditError] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  // Delete state
  const [deleteError, setDeleteError] = useState('');

  const canCreate = canAction('tags', 'create');
  const canEditTag = canAction('tags', 'edit');
  const canDeleteTag = canAction('tags', 'delete');
  const canEdit = canCreate || canEditTag || canDeleteTag;

  // ─── Fetch tags ────────────────────────────────────────────────────────────

  const fetchTags = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setListError('');
    try {
      const qs = toQueryString({ page, pageSize, search: search || undefined, hasArticles: hasArticlesFilter || undefined });
      const data = await adminFetch<Paginated<Tag>>(`/tags${qs}`, { token });
      setTags(data);
    } catch (err) {
      setListError(err instanceof AdminApiError ? err.message : 'Failed to load tags');
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, search, hasArticlesFilter]);

  useEffect(() => {
    if (token) fetchTags();
  }, [fetchTags, token]);

  // ─── Create handler ────────────────────────────────────────────────────────

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      await adminFetch('/tags', {
        token: token!,
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setName('');
      setShowForm(false);
      fetchTags();
      showToast('Tag created');
    } catch (err) {
      setFormError(err instanceof AdminApiError ? err.message : 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Inline edit handlers ──────────────────────────────────────────────────

  const startEditing = (tag: Tag) => {
    setEditingId(tag.id);
    setEditName(tag.name);
    setEditError('');
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditName('');
    setEditError('');
  };

  const saveEdit = async () => {
    if (!editingId || !editName.trim()) return;
    setEditError('');
    setEditSaving(true);
    try {
      await adminFetch(`/tags/${editingId}`, {
        token: token!,
        method: 'PUT',
        body: JSON.stringify({ name: editName.trim() }),
      });
      cancelEditing();
      fetchTags();
      showToast('Tag updated');
    } catch (err) {
      setEditError(err instanceof AdminApiError ? err.message : 'Failed to save');
    } finally {
      setEditSaving(false);
    }
  };

  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveEdit();
    } else if (e.key === 'Escape') {
      cancelEditing();
    }
  };

  // ─── Delete handler ────────────────────────────────────────────────────────

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await adminFetch(`/tags/${deleteTarget.id}`, {
        token: token!,
        method: 'DELETE',
      });
      setDeleteTarget(null);
      fetchTags();
      showToast('Tag deleted');
    } catch (err) {
      setDeleteError(err instanceof AdminApiError ? err.message : 'Failed to delete tag');
    } finally {
      setDeleting(false);
    }
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div>
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
      {/* Header */}
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">Tags</h1>
        {canCreate && (
          <button
            onClick={() => { setName(''); setFormError(''); setShowForm(true); }}
            className="bg-blue-600 text-white px-4 py-2 rounded text-sm hover:bg-blue-700"
          >
            + New Tag
          </button>
        )}
      </div>

      {/* Toolbar */}
      <div className="mb-4">
        <SearchInput
          value={search}
          onChange={(v) => { setSearch(v); setPage(1); }}
          placeholder="Search tags…"
          className="w-72"
        />
      </div>

      {/* Delete error banner */}
      {deleteError && (
        <div className="bg-red-50 text-red-600 p-3 rounded mb-4 text-sm flex justify-between items-center">
          <span>{deleteError}</span>
          <button onClick={() => setDeleteError('')} className="text-red-700 underline text-xs">Dismiss</button>
        </div>
      )}

      {/* Create form modal */}
      {showForm && (
        <Modal title="New Tag" onClose={() => setShowForm(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreate} className="space-y-3">
          {formError && <p className="text-red-600 text-sm">{formError}</p>}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tag name"
            required
            className="w-full border rounded px-3 py-2 text-sm"
            aria-label="Tag name"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="bg-blue-600 text-white px-4 py-2 rounded text-sm hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Creating…' : 'Create'}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="bg-gray-200 px-4 py-2 rounded text-sm">
              Cancel
            </button>
          </div>
        </form>
        </Modal>
      )}

      {/* List error */}
      {listError && (
        <div className="bg-red-50 text-red-600 p-3 rounded mb-4 text-sm flex justify-between items-center">
          <span>{listError}</span>
          <button onClick={fetchTags} className="text-red-700 underline text-xs">Retry</button>
        </div>
      )}

      {/* Tag table */}
      {loading ? (
        <TableSkeleton rows={8} cols={canEdit ? 4 : 3} />
      ) : !tags ? (
        <EmptyState message="No tags found." />
      ) : (
        <>
        <div className="bg-white rounded-lg shadow overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-gray-100">
              <tr>
                <th className="text-left px-4 py-2">Name</th>
                <th className="text-left px-4 py-2">Slug</th>
                <th className="text-left px-4 py-2">
                  Articles
                  <div className="mt-1">
                    <ColumnFilter kind="select" value={hasArticlesFilter} onChange={(v) => { setHasArticlesFilter(v); setPage(1); }} placeholder="All"
                      options={[{ value: 'true', label: 'Has articles' }, { value: 'false', label: 'No articles' }]} />
                  </div>
                </th>
                {(canEditTag || canDeleteTag) && <th className="text-left px-4 py-2">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {tags.data.length === 0 && (
                <tr><td colSpan={(canEditTag || canDeleteTag) ? 4 : 3} className="px-4 py-8 text-center text-gray-400">No records match the current filters.</td></tr>
              )}
              {tags.data.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-2">
                    {editingId === t.id ? (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <input
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            onKeyDown={handleEditKeyDown}
                            className="border rounded px-2 py-1 text-sm w-48"
                            aria-label="Edit tag name"
                            autoFocus
                          />
                          <button
                            onClick={saveEdit}
                            disabled={editSaving}
                            className="text-green-600 hover:underline text-xs disabled:opacity-50"
                          >
                            {editSaving ? 'Saving…' : 'Save'}
                          </button>
                          <button
                            onClick={cancelEditing}
                            className="text-gray-500 hover:underline text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                        {editError && <p className="text-red-600 text-xs">{editError}</p>}
                      </div>
                    ) : canEditTag ? (
                      <button
                        onClick={() => startEditing(t)}
                        className="text-left hover:text-blue-600 hover:underline cursor-pointer"
                        title="Click to edit"
                      >
                        {t.name}
                      </button>
                    ) : (
                      t.name
                    )}
                  </td>
                  <td className="px-4 py-2 text-gray-500">{t.slug}</td>
                  <td className="px-4 py-2 text-gray-500">{t._count?.articles ?? 0}</td>
                  {(canEditTag || canDeleteTag) && (
                    <td className="px-4 py-2">
                      {canDeleteTag && (
                        <button
                          onClick={() => setDeleteTarget(t)}
                          className="text-red-600 hover:underline text-xs"
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination
          page={tags.page}
          pageSize={pageSize}
          total={tags.total}
          totalPages={tags.totalPages}
          onPageChange={setPage}
          onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
          pageSizeOptions={[10, 20, 50, 100]}
          disabled={loading}
        />
        </>
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <Modal title="Delete Tag?" onClose={() => !deleting && setDeleteTarget(null)} maxWidth="max-w-sm" hideClose>
          <p className="text-sm text-gray-600 mb-1">Delete &ldquo;{deleteTarget.name}&rdquo;?</p>
          <p className="text-xs text-red-600 mb-4 bg-red-50 rounded p-2">This cannot be undone.</p>
          <div className="flex gap-3">
            <button onClick={() => setDeleteTarget(null)} disabled={deleting} className="flex-1 bg-gray-200 px-4 py-2 rounded text-sm disabled:opacity-50">Cancel</button>
            <button onClick={handleDelete} disabled={deleting} className="flex-1 bg-red-600 text-white px-4 py-2 rounded text-sm hover:bg-red-700 disabled:opacity-50">
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

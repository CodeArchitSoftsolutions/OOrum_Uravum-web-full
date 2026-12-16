'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionsContext';
import { adminFetch, AdminApiError, toQueryString } from '@/lib/api';
import { ToastContainer, useToast } from '@/components/Toast';
import CategoryIconField, { CategoryIconSvg, resolveCategoryIconUrl, type CategoryIconKey } from '@/components/CategoryIconField';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import SearchInput from '@/components/ui/SearchInput';
import { TableSkeleton } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import ColumnFilter from '@/components/ui/ColumnFilter';
// ─── Types ───────────────────────────────────────────────────────────────────

interface Paginated<T> { data: T[]; total: number; page: number; pageSize: number; totalPages: number; }

interface TreeCategory extends Category {
  children?: { id: string; name: string; slug: string }[];
}

interface ParentCategory {
  id: string;
  name: string;
  slug: string;
}

interface Category {
  id: string;
  name: string;
  slug: string;
  path: string | null;
  description: string | null;
  iconUrl: string | null;
  iconKey: string | null;
  parentId: string | null;
  parent: ParentCategory | null;
  _count: { articles: number };
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function CategoriesPage() {
  const { token } = useAuth();
  const { canAction } = usePermissions();
  const { toasts, showToast, dismiss } = useToast();
  const [categories, setCategories] = useState<Paginated<Category> | null>(null);
  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  // Hierarchy drill-down: selected category id per dropdown level.
  // Level 0 lists parent categories; each deeper level lists the children
  // of the previous selection and only renders when it has children.
  const [selPath, setSelPath] = useState<string[]>([]);
  const [hasArticlesFilter, setHasArticlesFilter] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [listError, setListError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [parentId, setParentId] = useState('');
  const [iconUrl, setIconUrl] = useState('');
  const [iconKey, setIconKey] = useState('');
  const [iconUploading, setIconUploading] = useState(false);
  const [formError, setFormError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const canCreateCat = canAction('categories', 'create');
  const canEditCat = canAction('categories', 'edit');
  const canDeleteCat = canAction('categories', 'delete');
  const canEdit = canCreateCat || canEditCat || canDeleteCat;

  // ─── Fetch categories ──────────────────────────────────────────────────────

  const fetchCategories = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setListError('');
    try {
      const deepest = selPath[selPath.length - 1];
      const qs = toQueryString({
        page, pageSize,
        search: search || undefined,
        parentId: deepest || undefined,
        hasArticles: hasArticlesFilter || undefined,
      });
      const data = await adminFetch<Paginated<Category>>(`/categories${qs}`, { token });
      setCategories(data);
    } catch (err) {
      setListError(err instanceof AdminApiError ? err.message : 'Failed to load categories');
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, search, selPath, hasArticlesFilter]);

  // Full flat list for the parent-category dropdown (cached endpoint)
  const fetchAllCategories = useCallback(async () => {
    if (!token) return;
    try {
      const tree = await adminFetch<TreeCategory[]>('/categories', { token });
      // The endpoint returns every category at top level AND nested under its
      // parent — dedupe by id so each category appears exactly once.
      const seen = new Set<string>();
      const flat: Category[] = [];
      const walk = (nodes: TreeCategory[]) => {
        for (const n of nodes) {
          if (seen.has(n.id)) continue;
          seen.add(n.id);
          flat.push(n);
          if (n.children?.length) {
            walk(n.children as unknown as TreeCategory[]);
          }
        }
      };
      walk(tree);
      setAllCategories(flat);
    } catch { /* dropdown stays empty */ }
  }, [token]);

  useEffect(() => {
    if (token) {
      fetchCategories();
      fetchAllCategories();
    }
  }, [fetchCategories, fetchAllCategories, token]);

  // ─── Hierarchy helpers (built from the full flat category list) ────────────

  const childrenMap = useMemo(() => {
    const map = new Map<string, Category[]>();
    for (const c of allCategories) {
      if (c.parentId) {
        const arr = map.get(c.parentId) ?? [];
        arr.push(c);
        map.set(c.parentId, arr);
      }
    }
    for (const arr of map.values()) arr.sort((a, b) => a.name.localeCompare(b.name));
    return map;
  }, [allCategories]);

  // Level-0 options: every category that has at least one child.
  const parentOptions = useMemo(
    () => allCategories.filter((c) => childrenMap.has(c.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [allCategories, childrenMap],
  );

  const selectAtLevel = (level: number, id: string) => {
    setSelPath((prev) => [...prev.slice(0, level), ...(id ? [id] : [])]);
    setPage(1);
  };

  // ─── Form helpers ──────────────────────────────────────────────────────────

  const resetForm = () => {
    setName('');
    setDescription('');
    setParentId('');
    setIconUrl('');
    setIconKey('');
    setEditingId(null);
    setFormError('');
    setShowForm(false);
  };

  const openEditForm = (cat: Category) => {
    setEditingId(cat.id);
    setName(cat.name);
    setDescription(cat.description || '');
    setParentId(cat.parentId || '');
    setIconUrl(cat.iconUrl || '');
    setIconKey(cat.iconKey || '');
    setFormError('');
    setShowForm(true);
  };

  // ─── Submit handler ────────────────────────────────────────────────────────

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);

    const body: Record<string, unknown> = {
      name,
      description: description || undefined,
      parentId: parentId || undefined,
      // Send null (not undefined) to clear an icon on edit.
      iconUrl: iconUrl || null,
      iconKey: iconKey || null,
    };

    try {
      if (editingId) {
        await adminFetch(`/categories/${editingId}`, {
          token: token!,
          method: 'PUT',
          body: JSON.stringify(body),
        });
      } else {
        await adminFetch('/categories', {
          token: token!,
          method: 'POST',
          body: JSON.stringify(body),
        });
      }
      resetForm();
      fetchCategories();
      fetchAllCategories();
      showToast(editingId ? 'Category updated' : 'Category created');
    } catch (err) {
      if (err instanceof AdminApiError) {
        setFormError(err.message);
      } else {
        setFormError('Network error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Delete handler ────────────────────────────────────────────────────────

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await adminFetch(`/categories/${deleteTarget.id}`, {
        token: token!,
        method: 'DELETE',
      });
      setDeleteTarget(null);
      fetchCategories();
      fetchAllCategories();
      showToast('Category deleted');
    } catch (err) {
      if (err instanceof AdminApiError && err.code === 'HAS_ARTICLES') {
        setDeleteError(err.message);
      } else if (err instanceof AdminApiError) {
        setDeleteError(err.message);
      } else {
        setDeleteError('Failed to delete category');
      }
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
        <h1 className="text-2xl font-bold">Categories</h1>
        {canCreateCat && (
          <button
            onClick={() => { resetForm(); setShowForm(true); }}
            className="bg-blue-600 text-white px-4 py-2 rounded text-sm hover:bg-blue-700"
          >
            + New Category
          </button>
        )}
      </div>

      {/* Toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput
          value={search}
          onChange={(v) => { setSearch(v); setPage(1); }}
          placeholder="Search categories…"
          className="w-72"
        />
        {/* Hierarchy drill-down: each level appears only when the previous
            selection has children. "All" resets to the unfiltered list. */}
        {(() => {
          const levels: number[] = [0];
          for (let i = 0; i < selPath.length; i++) {
            if (childrenMap.has(selPath[i])) levels.push(i + 1);
          }
          return levels.map((lvl) => {
            const parentId = lvl > 0 ? selPath[lvl - 1] : null;
            const options = lvl === 0 ? parentOptions : (childrenMap.get(parentId as string) ?? []);
            const parentName = parentId ? allCategories.find((c) => c.id === parentId)?.name ?? '' : '';
            return (
              <select
                key={lvl}
                value={selPath[lvl] ?? ''}
                onChange={(e) => selectAtLevel(lvl, e.target.value)}
                className="border rounded px-3 py-2 text-sm bg-white"
                aria-label={lvl === 0 ? 'Parent category' : `Sub-category level ${lvl + 1}`}
              >
                <option value="">{lvl === 0 ? 'All Categories' : `All in ${parentName}`}</option>
                {options.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            );
          });
        })()}
      </div>

      {/* Delete error banner */}
      {deleteError && (
        <div className="bg-red-50 text-red-600 p-3 rounded mb-4 text-sm flex justify-between items-center">
          <span>{deleteError}</span>
          <button onClick={() => setDeleteError('')} className="text-red-700 underline text-xs">Dismiss</button>
        </div>
      )}

      {/* Create/Edit form modal */}
      {showForm && (
        <Modal
          title={editingId ? 'Edit Category' : 'New Category'}
          onClose={resetForm}
        >
        <form onSubmit={handleSubmit} className="space-y-3">
          {formError && <p className="text-red-600 text-sm">{formError}</p>}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name"
            required
            className="w-full border rounded px-3 py-2 text-sm"
            aria-label="Category name"
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            className="w-full border rounded px-3 py-2 text-sm"
            aria-label="Category description"
          />
          <select
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            className="border rounded px-3 py-2 text-sm"
            aria-label="Parent category"
          >
            <option value="">No parent</option>
            {allCategories
              .filter((c) => c.id !== editingId)
              .map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
          </select>
          <CategoryIconField
            iconUrl={iconUrl}
            iconKey={iconKey}
            onIconUrlChange={setIconUrl}
            onIconKeyChange={setIconKey}
            onUploadingChange={setIconUploading}
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={submitting || iconUploading}
              className="bg-blue-600 text-white px-4 py-2 rounded text-sm hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={resetForm} className="bg-gray-200 px-4 py-2 rounded text-sm">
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
          <button onClick={fetchCategories} className="text-red-700 underline text-xs">Retry</button>
        </div>
      )}

      {/* Category table */}
      {loading ? (
        <TableSkeleton rows={8} cols={canEdit ? 7 : 6} />
      ) : !categories ? (
        <EmptyState message="No categories found." />
      ) : (
        <>
        <div className="bg-white rounded-lg shadow overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-gray-100">
              <tr>
                <th className="text-left px-4 py-2 w-14">Icon</th>
                <th className="text-left px-4 py-2">Name</th>
                <th className="text-left px-4 py-2">Slug</th>
                <th className="text-left px-4 py-2">Description</th>
                <th className="text-left px-4 py-2">Parent</th>
                <th className="text-left px-4 py-2">
                  Articles
                  <div className="mt-1">
                    <ColumnFilter kind="select" value={hasArticlesFilter} onChange={(v) => { setHasArticlesFilter(v); setPage(1); }} placeholder="All"
                      options={[{ value: 'true', label: 'Has articles' }, { value: 'false', label: 'No articles' }]} />
                  </div>
                </th>
                {canEdit && <th className="text-left px-4 py-2">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {categories.data.length === 0 && (
                <tr><td colSpan={canEdit ? 7 : 6} className="px-4 py-8 text-center text-gray-400">No records match the current filters.</td></tr>
              )}
              {categories.data.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded border bg-gray-50 overflow-hidden">
                      {resolveCategoryIconUrl(c.iconUrl) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={resolveCategoryIconUrl(c.iconUrl) as string} alt="" className="h-5 w-5 object-contain" />
                      ) : c.iconKey ? (
                        <CategoryIconSvg iconKey={c.iconKey as CategoryIconKey} className="h-4 w-4 text-gray-600" />
                      ) : (
                        <span className="text-[10px] text-gray-300">—</span>
                      )}
                    </span>
                  </td>
                  <td className="px-4 py-2">{c.name}</td>
                  <td className="px-4 py-2 text-gray-500">{c.slug}</td>
                  <td className="px-4 py-2 text-gray-500 truncate max-w-xs">{c.description || '—'}</td>
                  <td className="px-4 py-2 text-gray-500">{c.parent?.name || '—'}</td>
                  <td className="px-4 py-2 text-gray-500">{c._count?.articles ?? 0}</td>
                  {canEdit && (
                    <td className="px-4 py-2 flex gap-2">
                      {canEditCat && (
                      <button
                        onClick={() => openEditForm(c)}
                        className="text-blue-600 hover:underline text-xs"
                      >
                        Edit
                      </button>
                      )}
                      {canDeleteCat && (
                        <button
                          onClick={() => setDeleteTarget(c)}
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
          page={categories.page}
          pageSize={pageSize}
          total={categories.total}
          totalPages={categories.totalPages}
          onPageChange={setPage}
          onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
          pageSizeOptions={[10, 20, 50, 100]}
          disabled={loading}
        />
        </>
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <Modal title="Delete Category?" onClose={() => !deleting && setDeleteTarget(null)} maxWidth="max-w-sm" hideClose>
          <p className="text-sm text-gray-600 mb-1">Delete &ldquo;{deleteTarget.name}&rdquo;?</p>
          <p className="text-xs text-red-600 mb-4 bg-red-50 rounded p-2">This cannot be undone. Categories with articles cannot be deleted.</p>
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

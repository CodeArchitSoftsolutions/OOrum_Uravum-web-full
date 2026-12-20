'use client';

import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionsContext';
import { adminFetch, AdminApiError, toQueryString } from '@/lib/api';
import RichTextEditor from '@/components/RichTextEditor';
import ImageUploadField from '@/components/ImageUploadField';
import { ToastContainer, useToast } from '@/components/Toast';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Pagination from '@/components/ui/Pagination';
import { TableSkeleton } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import CategoryCascadeSelect, { flattenCategoryTree, type CategoryNode } from '@/components/CategoryCascadeSelect';
import ColumnFilter from '@/components/ui/ColumnFilter';

const UPLOADS_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/api$/, '');

// ─── Types ───────────────────────────────────────────────────────────────────

interface Author {
  id: string;
  name: string;
  slug: string;
}

interface Category {
  id: string;
  name: string;
  slug: string;
  parentId?: string | null;
}

interface Tag {
  id: string;
  name: string;
  slug: string;
}

interface Article {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  isBreaking: boolean;
  showImage: boolean;
  featuredImage: string | null;
  publishedAt: string | null;
  viewCount?: number;
  updatedAt: string;
  author: Author;
  category: Category;
  categoryId: string;
  tags: Tag[];
}

interface PaginatedArticles {
  data: Article[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

type ArticleStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

// ─── Field errors type ───────────────────────────────────────────────────────

interface FieldErrors {
  title?: string[];
  content?: string[];
  excerpt?: string[];
  categoryId?: string[];
  tagIds?: string[];
  featuredImage?: string[];
  isBreaking?: string[];
  status?: string[];
}

// ─── Component ───────────────────────────────────────────────────────────────

// Snapshot of the article form used to detect unsaved changes.
const formSnapshot = (t: string, c: string, e: string, cat: string, tags: string[], img: string, brk: boolean, st: string, si = true, pub = '') =>
  JSON.stringify([t, c, e, cat, [...tags].sort(), img, brk, st, si, pub]);
const EMPTY_FORM_SNAPSHOT = formSnapshot('', '', '', '', [], '', false, 'DRAFT');

export default function ArticlesPage() {
  const { token, user } = useAuth();
  const { canAction } = usePermissions();
  const { toasts, showToast, dismiss } = useToast();

  // List state
  const [articles, setArticles] = useState<PaginatedArticles | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');

  // Delete state
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteTitle, setDeleteTitle] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formExcerpt, setFormExcerpt] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formTagIds, setFormTagIds] = useState<string[]>([]);
  const [formFeaturedImage, setFormFeaturedImage] = useState('');
  const [formIsBreaking, setFormIsBreaking] = useState(false);
  const [formShowImage, setFormShowImage] = useState(true);
  const [formStatus, setFormStatus] = useState<ArticleStatus>('DRAFT');
  const [formPublishedAt, setFormPublishedAt] = useState('');
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [formBaseline, setFormBaseline] = useState(EMPTY_FORM_SNAPSHOT);

  // Image upload state
  const [uploadingImage, setUploadingImage] = useState(false);

  // Dropdown data
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [authors, setAuthors] = useState<Author[]>([]);

  // Column filters (server-side)
  const [filterSearch, setFilterSearch] = useState('');
  const [filterAuthorId, setFilterAuthorId] = useState('');
  const [filterCategoryId, setFilterCategoryId] = useState('');

  const isAuthor = user?.role === 'AUTHOR';

  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const isFormDirty = showForm && formSnapshot(
    formTitle, formContent, formExcerpt, formCategoryId, formTagIds,
    formFeaturedImage, formIsBreaking, formStatus, formShowImage, formPublishedAt,
  ) !== formBaseline;

  // Footer Cancel bypasses Modal's built-in dirty check, so it confirms here.
  // Escape/backdrop/✕ go through Modal's own styled confirm and call onClose
  // (resetForm) directly — no double prompt.
  const requestCloseForm = () => {
    if (isFormDirty) {
      setConfirmDiscard(true);
      return;
    }
    resetForm();
  };

  // ─── Fetch articles ──────────────────────────────────────────────────────

  const fetchArticles = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setListError('');
    try {
      // '' (All tab) maps to status=all — single server-paginated request
      const data = await adminFetch<PaginatedArticles>(
        `/articles${toQueryString({
          page, pageSize, status: statusFilter || 'all',
          search: filterSearch || undefined,
          authorId: filterAuthorId || undefined,
          categoryId: filterCategoryId || undefined,
        })}`,
        { token },
      );
      setArticles(data);
    } catch (err) {
      setListError(err instanceof AdminApiError ? err.message : 'Failed to load articles');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, statusFilter, filterSearch, filterAuthorId, filterCategoryId, token]);

  // ─── Fetch categories and tags for dropdowns ─────────────────────────────

  const fetchDropdownData = useCallback(async () => {
    if (!token) return;
    try {
      const [cats, tgs, auths] = await Promise.all([
        adminFetch<CategoryNode[]>('/categories', { token }),
        adminFetch<Tag[]>('/tags', { token }),
        adminFetch<Author[]>('/authors', { token }),
      ]);
      setCategories(flattenCategoryTree(cats));
      setTags(tgs);
      setAuthors(auths);
    } catch {
      // Silently fail — dropdowns will be empty
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      fetchArticles();
      fetchDropdownData();
    }
  }, [fetchArticles, fetchDropdownData, token]);

  // ─── Form helpers ────────────────────────────────────────────────────────

  const resetForm = () => {
    setFormBaseline(EMPTY_FORM_SNAPSHOT);
    setFormTitle('');
    setFormContent('');
    setFormExcerpt('');
    setFormCategoryId('');
    setFormTagIds([]);
    setFormFeaturedImage('');
    setFormIsBreaking(false);
    setFormShowImage(true);
    setFormStatus('DRAFT');
    setFormPublishedAt('');
    setEditingId(null);
    setFormError('');
    setFieldErrors({});
    setShowForm(false);
  };

  const openEditForm = (article: Article) => {
    setEditingId(article.id);
    setFormTitle(article.title);
    setFormContent(article.content);
    setFormExcerpt(article.excerpt || '');
    setFormCategoryId(article.categoryId || article.category?.id || '');
    setFormTagIds(article.tags?.map((t) => t.id) || []);
    setFormFeaturedImage(article.featuredImage || '');
    setFormIsBreaking(article.isBreaking);
    setFormShowImage(article.showImage !== false);
    setFormStatus(article.status);
    setFormPublishedAt(article.publishedAt ? new Date(article.publishedAt).toISOString().slice(0, 16) : '');
    setFormBaseline(formSnapshot(
      article.title, article.content, article.excerpt || '',
      article.categoryId || article.category?.id || '',
      article.tags?.map((t) => t.id) || [],
      article.featuredImage || '', article.isBreaking, article.status,
      article.showImage !== false,
      article.publishedAt ? new Date(article.publishedAt).toISOString().slice(0, 16) : '',
    ));
    setFormError('');
    setFieldErrors({});
    setShowForm(true);
  };

  // ─── Submit handler ──────────────────────────────────────────────────────

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFieldErrors({});
    setSubmitting(true);

    const body: Record<string, unknown> = {
      title: formTitle,
      content: formContent,
      categoryId: formCategoryId,
      status: formStatus,
    };
    if (formExcerpt) body.excerpt = formExcerpt;
    if (formTagIds.length > 0) body.tagIds = formTagIds;
    if (formFeaturedImage) body.featuredImage = formFeaturedImage;
    body.isBreaking = formIsBreaking;
    body.showImage = formShowImage;
    body.publishedAt = formPublishedAt ? new Date(formPublishedAt).toISOString() : null;

    try {
      if (editingId) {
        const updated = await adminFetch<Article>(`/articles/${editingId}`, {
          token: token!,
          method: 'PUT',
          body: JSON.stringify(body),
        });
        // Update local state directly — no re-fetch needed
        setArticles(prev => prev ? {
          ...prev,
          data: prev.data.map(a => a.id === editingId ? updated : a),
        } : null);
      } else {
        const created = await adminFetch<Article>('/articles', {
          token: token!,
          method: 'POST',
          body: JSON.stringify(body),
        });
        // Prepend new article to list
        setArticles(prev => prev ? {
          ...prev,
          data: [created, ...prev.data].slice(0, pageSize),
          total: prev.total + 1,
          totalPages: Math.ceil((prev.total + 1) / pageSize),
        } : null);
      }
      resetForm();
      showToast(editingId ? 'Article updated successfully' : 'Article created successfully');
    } catch (err) {
      if (err instanceof AdminApiError) {
        setFormError(err.message);
        if (err.code === 'VALIDATION_ERROR' && err.details) {
          setFieldErrors(err.details as FieldErrors);
        }
      } else {
        setFormError('Network error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Inline status change ────────────────────────────────────────────────

  const handleStatusChange = async (id: string, newStatus: string) => {
    if (!token) return;
    // Optimistic update — change status locally first
    setArticles(prev => prev ? {
      ...prev,
      data: prev.data.map(a => a.id === id ? { ...a, status: newStatus as Article['status'] } : a),
    } : null);
    try {
      await adminFetch(`/articles/${id}`, {
        token,
        method: 'PUT',
        body: JSON.stringify({ status: newStatus }),
      });
      // No re-fetch needed — local state is already correct
    } catch {
      // On error revert by re-fetching
      fetchArticles();
      showToast('Failed to update status', 'error');
    }
  };

  // ─── Delete article ──────────────────────────────────────────────────────

  const confirmDelete = (article: Article) => {
    setDeleteId(article.id);
    setDeleteTitle(article.title);
  };

  const handleDelete = async () => {
    if (!deleteId || !token) return;
    setDeleting(true);

    // Optimistic update — remove from local state immediately
    setArticles(prev => prev ? {
      ...prev,
      data: prev.data.filter(a => a.id !== deleteId),
      total: prev.total - 1,
      totalPages: Math.max(1, Math.ceil((prev.total - 1) / pageSize)),
    } : null);
    const idToDelete = deleteId;
    setDeleteId(null);
    setDeleteTitle('');

    try {
      await adminFetch(`/articles/${idToDelete}`, {
        token,
        method: 'DELETE',
      });
      showToast('Article deleted successfully');
      // No re-fetch — local state is already up-to-date
    } catch (err) {
      // Revert optimistic update on error by re-fetching from server
      fetchArticles();
      showToast(err instanceof AdminApiError ? err.message : 'Failed to delete article', 'error');
    } finally {
      setDeleting(false);
    }
  };

  // ─── Tag toggle helper ───────────────────────────────────────────────────

  const toggleTag = (tagId: string) => {
    setFormTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
  };

  // ─── Can edit check (AUTHOR can only edit own articles) ──────────────────

  const canEditArticle = (article: Article): boolean => {
    if (!isAuthor) return true; // ADMIN and EDITOR can edit any
    return article.author?.id === user?.id;
  };

  // Category filter options indented by hierarchy depth for readability.
  const categoryFilterOptions = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    return categories
      .map((c) => {
        let depth = 0;
        let cur: CategoryNode | undefined = c;
        const seen = new Set<string>();
        while (cur?.parentId) {
          const p = byId.get(cur.parentId);
          if (!p || seen.has(p.id)) break;
          seen.add(p.id);
          depth++;
          cur = p;
        }
        return { value: c.id, label: `${'   '.repeat(depth)}${c.name}` };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [categories]);

  // ─── Status badge ────────────────────────────────────────────────────────

  const statusBadge = (status: string) => {
    const colors: Record<string, string> = {
      DRAFT: 'bg-yellow-100 text-yellow-800',
      PUBLISHED: 'bg-green-100 text-green-800',
      ARCHIVED: 'bg-gray-100 text-gray-600',
    };
    return (
      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${colors[status] || 'bg-gray-100'}`}>
        {status}
      </span>
    );
  };

  // ─── Render ──────────────────────────────────────────────────────────────

  return (
    <div>
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
      {/* Header */}
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">Articles</h1>
        <div className="flex gap-2 items-center">
          <button
            onClick={() => fetchArticles()}
            disabled={loading}
            className="text-gray-500 hover:text-gray-700 p-2 rounded-lg hover:bg-gray-100 transition-colors"
            aria-label="Refresh articles list"
            title="Refresh"
          >
            <svg className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
          {canAction('articles', 'create') && (
          <button
            onClick={() => { resetForm(); setShowForm(true); }}
            className="bg-blue-600 text-white px-4 py-2 rounded text-sm hover:bg-blue-700"
          >
            + New Article
          </button>
          )}
        </div>
      </div>

      {/* Status filter tabs */}
      <div className="flex gap-3 mb-4">
        {[
          { value: '', label: 'All' },
          { value: 'DRAFT', label: 'Draft' },
          { value: 'PUBLISHED', label: 'Published' },
          { value: 'ARCHIVED', label: 'Archived' },
        ].map((tab) => (
          <button
            key={tab.value}
            onClick={() => { setStatusFilter(tab.value); setPage(1); }}
            className={`px-3 py-1 rounded text-sm ${
              statusFilter === tab.value
                ? 'bg-blue-600 text-white'
                : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Create/Edit form modal */}
      {showForm && (
        <Modal
          title={editingId ? 'Edit Article' : 'New Article'}
          onClose={resetForm}
          isDirty={isFormDirty}
          maxWidth="max-w-6xl"
          footer={
            <div className="flex gap-2 justify-end">
              <button
                type="submit"
                form="article-form"
                disabled={submitting || uploadingImage}
                className="bg-blue-600 text-white px-6 py-2.5 rounded text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {uploadingImage ? 'Uploading image…' : submitting ? 'Saving…' : editingId ? 'Save Changes' : 'Create Article'}
              </button>
              <button
                type="button"
                onClick={requestCloseForm}
                className="bg-gray-200 px-6 py-2.5 rounded text-sm font-medium hover:bg-gray-300"
              >
                Cancel
              </button>
            </div>
          }
        >
        <form id="article-form" onSubmit={handleSubmit} className="space-y-4">

          {formError && <p className="text-red-600 text-sm">{formError}</p>}

          {/* Title */}
          <div>
            <label htmlFor="article-title" className="block text-sm font-medium text-gray-700 mb-1">Title *</label>
            <input
              id="article-title"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="Title"
              required
              className="w-full border rounded px-3 py-2.5 min-h-[44px] text-sm"
            />
            {fieldErrors.title && (
              <p className="text-red-600 text-xs mt-1">{fieldErrors.title.join(', ')}</p>
            )}
          </div>

          {/* Content */}
          <div>
            <label className="block text-sm text-gray-600 mb-1">Content</label>
            <RichTextEditor
              value={formContent}
              onChange={setFormContent}
              placeholder="Write your article content..."
              rows={16}
            />
            {fieldErrors.content && (
              <p className="text-red-600 text-xs mt-1">{fieldErrors.content.join(', ')}</p>
            )}
          </div>

          {/* Excerpt */}
          <div>
            <label htmlFor="article-excerpt" className="block text-sm font-medium text-gray-700 mb-1">Excerpt (optional)</label>
            <textarea
              id="article-excerpt"
              value={formExcerpt}
              onChange={(e) => setFormExcerpt(e.target.value)}
              placeholder="Excerpt (optional)"
              rows={2}
              className="w-full border rounded px-3 py-2 text-sm"
            />
            {fieldErrors.excerpt && (
              <p className="text-red-600 text-xs mt-1">{fieldErrors.excerpt.join(', ')}</p>
            )}
          </div>

          {/* Category cascade: parent → sub-category → … */}
          <div>
            <CategoryCascadeSelect
              categories={categories}
              value={formCategoryId}
              onChange={setFormCategoryId}
              disabled={submitting}
              className="space-y-2"
            />
            {fieldErrors.categoryId && (
              <p className="text-red-600 text-xs mt-1">{fieldErrors.categoryId.join(', ')}</p>
            )}
          </div>

          {/* Tags multi-select */}
          <div>
            <label className="block text-sm text-gray-600 mb-1">Tags</label>
            <div className="flex flex-wrap gap-2 border rounded px-3 py-2 min-h-[38px]">
              {tags.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleTag(t.id)}
                  className={`px-2 py-0.5 rounded text-xs ${
                    formTagIds.includes(t.id)
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  }`}
                  aria-label={`Tag ${t.name}`}
                  aria-pressed={formTagIds.includes(t.id)}
                >
                  {t.name}
                </button>
              ))}
              {tags.length === 0 && <span className="text-gray-400 text-xs">No tags available</span>}
            </div>
            {fieldErrors.tagIds && (
              <p className="text-red-600 text-xs mt-1">{fieldErrors.tagIds.join(', ')}</p>
            )}
          </div>

          {/* Featured image */}
          <ImageUploadField
            label="Featured Image"
            value={formFeaturedImage}
            onChange={setFormFeaturedImage}
            onUploadingChange={setUploadingImage}
            prefer="medium"
          />
          {fieldErrors.featuredImage && (
            <p className="text-red-600 text-xs mt-1">{fieldErrors.featuredImage.join(', ')}</p>
          )}

          {/* Publish date + Breaking news toggle + Status */}
          <div>
            <label htmlFor="article-published-at" className="block text-sm font-medium text-gray-700 mb-1">
              Publish date <span className="text-gray-400 font-normal">(shown on the article page)</span>
            </label>
            <input
              id="article-published-at"
              type="datetime-local"
              value={formPublishedAt}
              onChange={(e) => setFormPublishedAt(e.target.value)}
              className="border rounded px-3 py-2 text-sm"
            />
            <p className="text-xs text-gray-400 mt-1">Leave empty to use the publish time automatically.</p>
          </div>

          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={formIsBreaking}
                onChange={(e) => setFormIsBreaking(e.target.checked)}
                aria-label="Breaking news"
              />
              Breaking news
            </label>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={formShowImage}
                onChange={(e) => setFormShowImage(e.target.checked)}
                aria-label="Show featured image on article page"
              />
              Show photo on article page
            </label>

            <select
              value={formStatus}
              onChange={(e) => setFormStatus(e.target.value as ArticleStatus)}
              className="border rounded px-3 py-2 text-sm"
              aria-label="Article status"
            >
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>

        </form>
        </Modal>
      )}

      {/* List error */}
      {listError && (
        <div className="bg-red-50 text-red-600 p-3 rounded mb-4 text-sm flex justify-between items-center">
          <span>{listError}</span>
          <button onClick={fetchArticles} className="text-red-700 underline text-xs">Retry</button>
        </div>
      )}

      {/* Article list — table stays mounted so column filters remain usable
          even when the current filter set returns zero rows. */}
      {loading ? (
        <TableSkeleton rows={8} cols={7} />
      ) : !articles ? (
        <EmptyState message="No articles found." />
      ) : (
        <>
          <div className="bg-white rounded-lg shadow overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-gray-100">
                <tr>
                  <th className="text-left px-4 py-2">
                    Title
                    <div className="mt-1"><ColumnFilter value={filterSearch} onChange={(v) => { setFilterSearch(v); setPage(1); }} placeholder="Filter title…" /></div>
                  </th>
                  <th className="text-left px-4 py-2">
                    Author
                    <div className="mt-1">
                      <ColumnFilter kind="select" value={filterAuthorId} onChange={(v) => { setFilterAuthorId(v); setPage(1); }} placeholder="All authors"
                        options={authors.map((a) => ({ value: a.id, label: a.name }))} />
                    </div>
                  </th>
                  <th className="text-left px-4 py-2">
                    Category
                    <div className="mt-1">
                      <ColumnFilter kind="select" value={filterCategoryId} onChange={(v) => { setFilterCategoryId(v); setPage(1); }} placeholder="All categories"
                        options={categoryFilterOptions} />
                    </div>
                  </th>
                  <th className="text-left px-4 py-2">Status</th>
                  <th className="text-left px-4 py-2">Views</th>
                  <th className="text-left px-4 py-2">Updated</th>
                  <th className="text-left px-4 py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {articles.data.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-400">No records match the current filters.</td></tr>
                )}
                {articles.data.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2 max-w-xs truncate">{a.title}</td>
                    <td className="px-4 py-2">{a.author?.name}</td>
                    <td className="px-4 py-2">{a.category?.name}</td>
                    <td className="px-4 py-2">
                      {canEditArticle(a) && canAction('articles', 'publish') ? (
                        <select
                          value={a.status}
                          onChange={(e) => handleStatusChange(a.id, e.target.value)}
                          className="border rounded px-2 py-1 text-xs"
                          aria-label={`Status for ${a.title}`}
                        >
                          <option value="DRAFT">Draft</option>
                          <option value="PUBLISHED">Published</option>
                          <option value="ARCHIVED">Archived</option>
                        </select>
                      ) : (
                        statusBadge(a.status)
                      )}
                    </td>
                    <td className="px-4 py-2 text-gray-600">
                      {(a.viewCount ?? 0).toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-gray-500">
                      {new Date(a.updatedAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2">
                        {canEditArticle(a) && canAction('articles', 'edit') && (
                          <button
                            onClick={() => openEditForm(a)}
                            className="text-blue-600 hover:underline text-xs"
                          >
                            Edit
                          </button>
                        )}
                        {canAction('articles', 'delete') && (
                          <button
                            onClick={() => confirmDelete(a)}
                            className="text-red-500 hover:underline text-xs"
                            aria-label={`Delete ${a.title}`}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pagination
            page={articles.page}
            pageSize={pageSize}
            total={articles.total}
            totalPages={articles.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
            pageSizeOptions={[10, 20, 50, 100]}
            disabled={loading}
          />
        </>
      )}

      {/* Discard-changes confirmation (footer Cancel path) */}
      <ConfirmDialog
        open={confirmDiscard}
        title="Discard unsaved changes?"
        message="You have unsaved changes. Discard them?"
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={() => { setConfirmDiscard(false); resetForm(); }}
        onCancel={() => setConfirmDiscard(false)}
      />

      {/* Delete confirmation modal */}
      {deleteId && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
          onClick={() => !deleting && setDeleteId(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
        >
          <div
            className="bg-white rounded-xl shadow-xl max-w-sm w-full p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-center w-12 h-12 mx-auto mb-4 rounded-full bg-red-100">
              <svg className="w-6 h-6 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>
            <h3 id="delete-modal-title" className="text-lg font-bold text-gray-900 text-center mb-2">
              Delete Article?
            </h3>
            <p className="text-sm text-gray-500 text-center mb-1">
              You are about to permanently delete:
            </p>
            <p className="text-sm font-medium text-gray-800 text-center mb-6 line-clamp-2 px-2">
              &ldquo;{deleteTitle}&rdquo;
            </p>
            <p className="text-xs text-red-600 text-center mb-6 bg-red-50 rounded-lg p-2">
              ⚠ This cannot be undone. The article will be permanently removed from the database.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setDeleteId(null)}
                disabled={deleting}
                className="flex-1 bg-gray-100 text-gray-700 px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-gray-200 disabled:opacity-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="flex-1 bg-red-600 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
              >
                {deleting ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Deleting…
                  </>
                ) : 'Delete Article'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

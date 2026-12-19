'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionsContext';
import { adminFetch, AdminApiError, toQueryString } from '@/lib/api';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import SearchInput from '@/components/ui/SearchInput';
import CategoryCascadeSelect, { flattenCategoryTree, type CategoryNode } from '@/components/CategoryCascadeSelect';
import RichTextEditor from '@/components/RichTextEditor';
import ImageUploadField from '@/components/ImageUploadField';
import { CardGridSkeleton } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import { ToastContainer, useToast } from '@/components/Toast';

interface Paginated<T> { data: T[]; total: number; page: number; pageSize: number; totalPages: number; }

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

interface VideoCat {
  id: string;
  name: string;
  slug: string;
}

interface Tag {
  id: string;
  name: string;
  slug: string;
}

interface VideoPost {
  id: string;
  title: string;
  description: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  metaKeywords: string | null;
  videoUrl: string;
  thumbnailUrl: string | null;
  platform: string;
  active: boolean;
  order: number;
  categoryId: string | null;
  category: VideoCat | null;
  articleCategoryId: string | null;
  articleCategory: { id: string; name: string; slug: string } | null;
  tags: { tag: Tag }[];
  publishedAt: string;
}

function getThumbnail(video: VideoPost): string {
  if (video.thumbnailUrl) return video.thumbnailUrl;
  const ytMatch = video.videoUrl.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch) return `https://img.youtube.com/vi/${ytMatch[1]}/mqdefault.jpg`;
  return '';
}

function getEmbedUrl(videoUrl: string): string {
  const ytMatch = videoUrl.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch) return `https://www.youtube.com/embed/${ytMatch[1]}`;
  const vimeoMatch = videoUrl.match(/vimeo\.com\/(\d+)/);
  if (vimeoMatch) return `https://player.vimeo.com/video/${vimeoMatch[1]}`;
  const dmMatch = videoUrl.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/);
  if (dmMatch) return `https://www.dailymotion.com/embed/video/${dmMatch[1]}`;
  return videoUrl;
}

function detectPlatform(url: string): string {
  if (/youtube\.com|youtu\.be/.test(url)) return 'youtube';
  if (/vimeo\.com/.test(url)) return 'vimeo';
  if (/dailymotion\.com/.test(url)) return 'dailymotion';
  return 'other';
}

function toSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9\u0B80-\u0BFF]+/g, '-').replace(/^-|-$/g, '');
}

export default function VideosPage() {
  const { token } = useAuth();
  const { canAction } = usePermissions();
  const { toasts, showToast, dismiss } = useToast();
  const canCreateVideo = canAction('videos', 'create');
  const canEditVideo = canAction('videos', 'edit');
  const canDeleteVideo = canAction('videos', 'delete');
  const [videos, setVideos] = useState<Paginated<VideoPost> | null>(null);
  const [categories, setCategories] = useState<VideoCat[]>([]);
  const [articleCategories, setArticleCategories] = useState<CategoryNode[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // List state
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('');

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [metaTitle, setMetaTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [metaKeywords, setMetaKeywords] = useState('');
  const [showSeo, setShowSeo] = useState(false);
  const [videoUrl, setVideoUrl] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [platform, setPlatform] = useState('youtube');
  const [active, setActive] = useState(true);
  const [order, setOrder] = useState(0);
  const [categoryId, setCategoryId] = useState('');
  const [articleCategoryId, setArticleCategoryId] = useState('');
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Category form
  const [showCatForm, setShowCatForm] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  // Preview & delete
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Filter
  const [filterCat, setFilterCat] = useState('');

  const fetchVideos = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const qs = toQueryString({
        page, pageSize, search: search || undefined,
        categoryId: filterCat || undefined,
        active: activeFilter || undefined,
      });
      const data = await adminFetch<Paginated<VideoPost>>(`/videos${qs}`, { token });
      setVideos(data);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to fetch videos');
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, search, filterCat, activeFilter]);

  const fetchCategories = useCallback(async () => {
    if (!token) return;
    try {
      const [cats, catTree, tgs] = await Promise.all([
        adminFetch<VideoCat[]>('/videos/categories', { token }),
        adminFetch<CategoryNode[]>('/categories', { token }),
        adminFetch<Tag[]>('/tags', { token }),
      ]);
      setCategories(cats);
      setArticleCategories(flattenCategoryTree(catTree));
      setTags(tgs);
    } catch { /* taxonomy optional */ }
  }, [token]);

  useEffect(() => {
    fetchVideos();
    fetchCategories();
  }, [fetchVideos, fetchCategories]);

  const resetForm = () => {
    setTitle(''); setDescription(''); setMetaTitle(''); setMetaDescription(''); setMetaKeywords('');
    setShowSeo(false); setVideoUrl(''); setThumbnailUrl(''); setPlatform('youtube');
    setActive(true); setOrder(0); setCategoryId(''); setArticleCategoryId(''); setTagIds([]);
    setEditingId(null); setShowForm(false);
  };

  const handleEdit = (v: VideoPost) => {
    setTitle(v.title); setDescription(v.description || '');
    setMetaTitle(v.metaTitle || ''); setMetaDescription(v.metaDescription || ''); setMetaKeywords(v.metaKeywords || '');
    setShowSeo(!!(v.metaTitle || v.metaDescription || v.metaKeywords));
    setVideoUrl(v.videoUrl); setThumbnailUrl(v.thumbnailUrl || '');
    setPlatform(v.platform); setActive(v.active); setOrder(v.order);
    setCategoryId(v.categoryId || '');
    setArticleCategoryId(v.articleCategoryId || '');
    setTagIds(v.tags?.map((t) => t.tag.id) || []);
    setEditingId(v.id); setShowForm(true);
  };

  const toggleTag = (tagId: string) => {
    setTagIds((prev) => prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSubmitting(true); setError(''); setSuccess('');
    const body = {
      title, description: description || undefined,
      metaTitle: metaTitle || null, metaDescription: metaDescription || null, metaKeywords: metaKeywords || null,
      videoUrl, thumbnailUrl: thumbnailUrl || undefined, platform, active, order,
      categoryId: categoryId || null,
      articleCategoryId: articleCategoryId || null,
      tagIds,
    };
    try {
      if (editingId) {
        await adminFetch(`/videos/${editingId}`, { method: 'PUT', token, body: JSON.stringify(body) });
        setSuccess('Video updated');
      } else {
        await adminFetch('/videos', { method: 'POST', token, body: JSON.stringify(body) });
        setSuccess('Video created');
      }
      resetForm(); fetchVideos();
    } catch (err) { setError(err instanceof AdminApiError ? err.message : 'Failed to save'); }
    finally { setSubmitting(false); }
  };

  const handleDelete = async (id: string) => {
    if (!token) return;
    try {
      await adminFetch(`/videos/${id}`, { method: 'DELETE', token });
      setSuccess('Video deleted'); setDeleteId(null); fetchVideos();
    } catch (err) { setError(err instanceof AdminApiError ? err.message : 'Failed to delete'); }
  };

  const handleCreateCat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !newCatName.trim()) return;
    try {
      await adminFetch('/videos/categories', {
        method: 'POST', token,
        body: JSON.stringify({ name: newCatName.trim(), slug: toSlug(newCatName.trim()) }),
      });
      setNewCatName(''); setShowCatForm(false); setSuccess('Category created'); fetchCategories(); fetchVideos();
    } catch (err) { setError(err instanceof AdminApiError ? err.message : 'Failed to create category'); }
  };

  const handleDeleteCat = async (id: string) => {
    if (!token) return;
    try {
      await adminFetch(`/videos/categories/${id}`, { method: 'DELETE', token });
      setSuccess('Category deleted'); fetchCategories(); fetchVideos();
    } catch (err) { setError(err instanceof AdminApiError ? err.message : 'Failed to delete category'); }
  };

  const filteredVideos = videos?.data ?? [];

  return (
    <div className="max-w-6xl mx-auto">
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">🎬 Video Posts</h1>
          <p className="text-sm text-gray-500 mt-1">Manage video content from YouTube, Vimeo, and other platforms</p>
        </div>
        <div className="flex gap-2">
          {canCreateVideo && (
          <button onClick={() => setShowCatForm(!showCatForm)} className="bg-gray-100 text-gray-700 px-3 py-2 rounded-lg text-sm font-medium hover:bg-gray-200 transition-colors">
            📁 Categories
          </button>
          )}
          {canCreateVideo && (
          <button onClick={() => { resetForm(); setShowForm(true); }} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors">
            + Add Video
          </button>
          )}
        </div>
      </div>

      {/* Toolbar: search + filters */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <SearchInput
          value={search}
          onChange={(v) => { setSearch(v); setPage(1); }}
          placeholder="Search videos…"
          className="w-64"
        />
        <div className="flex gap-1">
          {[
            { value: '', label: 'All' },
            { value: 'true', label: 'Active' },
            { value: 'false', label: 'Inactive' },
          ].map((opt) => (
            <button
              key={opt.value}
              onClick={() => { setActiveFilter(opt.value); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                activeFilter === opt.value ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">{error}</div>}
      {success && <div className="mb-4 p-3 bg-green-50 border border-green-200 text-green-700 rounded-lg text-sm">{success}</div>}

      {/* Category Management */}
      {showCatForm && (
        <div className="mb-6 bg-white rounded-xl shadow-sm border p-5">
          <h2 className="text-base font-semibold mb-3">Video Categories</h2>
          {canCreateVideo && (
          <form onSubmit={handleCreateCat} className="flex gap-2 mb-4">
            <input type="text" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="New category name" required className="flex-1 border rounded-lg px-3 py-2 text-sm" />
            <button type="submit" className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700">Add</button>
          </form>
          )}
          {categories.length === 0 ? (
            <p className="text-xs text-gray-400">No categories yet</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <div key={c.id} className="flex items-center gap-1.5 bg-gray-100 rounded-full px-3 py-1.5">
                  <span className="text-sm font-medium">{c.name}</span>
                  {canDeleteVideo && <button onClick={() => handleDeleteCat(c.id)} className="text-red-400 hover:text-red-600 text-xs" title="Delete">✕</button>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create/Edit Form modal */}
      {showForm && (
        <Modal
          title={editingId ? 'Edit Video' : 'Add New Video'}
          onClose={resetForm}
        >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Title *</label>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} required className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500" placeholder="Video title" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Video URL *</label>
            <input type="url" value={videoUrl} onChange={(e) => { setVideoUrl(e.target.value); setPlatform(detectPlatform(e.target.value)); }} required className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500" placeholder="https://www.youtube.com/watch?v=..." />
            <p className="text-xs text-gray-400 mt-1">Supports YouTube, Vimeo, Dailymotion URLs</p>
          </div>
          {videoUrl && (
            <div className="rounded-lg overflow-hidden border bg-gray-50">
              <div className="aspect-video"><iframe src={getEmbedUrl(videoUrl)} className="w-full h-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen title="Preview" /></div>
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Description / Content</label>
            <RichTextEditor
              value={description}
              onChange={setDescription}
              placeholder="Write a detailed description — headings, lists, images and links supported…"
              rows={14}
            />
            <p className="text-xs text-gray-400 mt-1">Use the toolbar to format text, insert images and links. This content appears on the video page.</p>
          </div>

          {/* Thumbnail image */}
          <ImageUploadField
            label="Thumbnail image (optional)"
            value={thumbnailUrl}
            onChange={setThumbnailUrl}
            onUploadingChange={setUploadingImage}
            prefer="large"
          />
          <p className="text-xs text-gray-400 -mt-2">Leave empty to auto-use the video platform thumbnail (e.g. YouTube).</p>

          {/* Page settings (SEO) */}
          <div className="border rounded-lg">
            <button
              type="button"
              onClick={() => setShowSeo(!showSeo)}
              className="w-full flex items-center justify-between px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 rounded-lg"
              aria-expanded={showSeo}
            >
              <span>Page settings (SEO)</span>
              <span className="text-gray-400 text-xs">{showSeo ? '▲' : '▼'}</span>
            </button>
            {showSeo && (
              <div className="px-4 pb-4 space-y-3 border-t pt-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Meta title</label>
                  <input type="text" value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} maxLength={500} className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="Browser/search title (defaults to video title)" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Meta description</label>
                  <textarea value={metaDescription} onChange={(e) => setMetaDescription(e.target.value)} maxLength={5000} rows={2} className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="Search result snippet (~155 chars)" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Meta keywords</label>
                  <input type="text" value={metaKeywords} onChange={(e) => setMetaKeywords(e.target.value)} maxLength={500} className="w-full border rounded-lg px-3 py-2 text-sm" placeholder="keyword1, keyword2, …" />
                </div>
              </div>
            )}
          </div>
          {/* Site category: appears on /category/[slug] listings */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Category (site)</label>
            <CategoryCascadeSelect
              categories={articleCategories}
              value={articleCategoryId}
              onChange={setArticleCategoryId}
              disabled={submitting}
              className="space-y-2"
            />
            <p className="text-xs text-gray-400 mt-1">Video will appear under this category on the website</p>
          </div>

          {/* Tags multi-select */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Tags</label>
            <div className="flex flex-wrap gap-2 border rounded-lg px-3 py-2 min-h-[38px]">
              {tags.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleTag(t.id)}
                  className={`px-2 py-0.5 rounded text-xs ${
                    tagIds.includes(t.id) ? 'bg-blue-600 text-white' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  }`}
                  aria-pressed={tagIds.includes(t.id)}
                >
                  {t.name}
                </button>
              ))}
              {tags.length === 0 && <span className="text-gray-400 text-xs">No tags available</span>}
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Video category</label>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm">
                <option value="">None</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <p className="text-xs text-gray-400 mt-1">Videos page filter only</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Platform</label>
              <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm">
                <option value="youtube">YouTube</option>
                <option value="vimeo">Vimeo</option>
                <option value="dailymotion">Dailymotion</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Order</label>
              <input type="number" value={order} onChange={(e) => setOrder(parseInt(e.target.value) || 0)} className="w-full border rounded-lg px-3 py-2 text-sm" />
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                <span className="text-sm font-medium text-gray-700">Active</span>
              </label>
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <button type="submit" disabled={submitting || uploadingImage} className="bg-blue-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50">{uploadingImage ? 'Uploading image…' : submitting ? 'Saving…' : editingId ? 'Update Video' : 'Add Video'}</button>
            <button type="button" onClick={resetForm} className="bg-gray-200 text-gray-700 px-6 py-2 rounded-lg text-sm font-medium hover:bg-gray-300">Cancel</button>
          </div>
        </form>
        </Modal>
      )}

      {/* Filter by category */}
      {categories.length > 0 && (
        <div className="flex gap-2 mb-4 flex-wrap">
          <button onClick={() => { setFilterCat(''); setPage(1); }} className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${!filterCat ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>All</button>
          {categories.map((c) => (
            <button key={c.id} onClick={() => { setFilterCat(c.id); setPage(1); }} className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${filterCat === c.id ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              {c.name}
            </button>
          ))}
        </div>
      )}

      {/* Video List */}
      {loading ? (
        <CardGridSkeleton count={pageSize > 20 ? 12 : 8} />
      ) : filteredVideos.length === 0 ? (
        <EmptyState message={filterCat || search || activeFilter ? 'No videos match your filters.' : 'No videos yet. Add your first video post.'} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredVideos.map((v) => {
            const thumb = getThumbnail(v);
            return (
              <div key={v.id} className="bg-white rounded-xl shadow-sm border overflow-hidden hover:shadow-md transition-shadow">
                <div className="relative aspect-video bg-gray-100 cursor-pointer" onClick={() => setPreviewId(previewId === v.id ? null : v.id)}>
                  {previewId === v.id ? (
                    <iframe src={`${getEmbedUrl(v.videoUrl)}?autoplay=1`} className="w-full h-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen title={v.title} />
                  ) : thumb ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={thumb} alt={v.title} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-12 h-12 rounded-full bg-red-600/90 flex items-center justify-center shadow-lg">
                          <svg className="w-6 h-6 text-white ml-0.5" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-200 to-gray-300"><span className="text-4xl">🎬</span></div>
                  )}
                  <div className="absolute top-2 left-2 flex gap-1">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold text-white ${v.platform === 'youtube' ? 'bg-red-600' : v.platform === 'vimeo' ? 'bg-blue-500' : v.platform === 'dailymotion' ? 'bg-blue-700' : 'bg-gray-600'}`}>{v.platform.toUpperCase()}</span>
                    {v.articleCategory && <span className="px-2 py-0.5 rounded text-[10px] font-bold text-white bg-blue-600">{v.articleCategory.name}</span>}
                    {!v.articleCategory && v.category && <span className="px-2 py-0.5 rounded text-[10px] font-bold text-white bg-purple-600">{v.category.name}</span>}
                  </div>
                  <div className="absolute top-2 right-2">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold text-white ${v.active ? 'bg-green-500' : 'bg-gray-400'}`}>{v.active ? 'Active' : 'Inactive'}</span>
                  </div>
                </div>
                <div className="p-4">
                  <h3 className="font-semibold text-sm line-clamp-2 mb-1">{v.title}</h3>
                  {v.description && <p className="text-xs text-gray-500 line-clamp-2 mb-2">{stripHtml(v.description)}</p>}
                  {v.tags?.length > 0 && (
                    <div className="flex flex-wrap gap-1 mb-2">
                      {v.tags.map((t) => (
                        <span key={t.tag.id} className="px-1.5 py-0.5 rounded text-[10px] bg-gray-100 text-gray-600">{t.tag.name}</span>
                      ))}
                    </div>
                  )}
                  <p className="text-[10px] text-gray-400 mb-3 truncate">{v.videoUrl}</p>
                  <div className="flex gap-2">
                    {canEditVideo && <button onClick={() => handleEdit(v)} className="flex-1 bg-blue-50 text-blue-600 px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-blue-100">Edit</button>}
                    {canDeleteVideo && <button onClick={() => setDeleteId(v.id)} className="flex-1 bg-red-50 text-red-600 px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-red-100">Delete</button>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {videos && videos.total > 0 && (
        <Pagination
          page={videos.page}
          pageSize={pageSize}
          total={videos.total}
          totalPages={videos.totalPages}
          onPageChange={setPage}
          onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
          pageSizeOptions={[10, 20, 50, 100]}
          disabled={loading}
        />
      )}

      {/* Delete Modal */}
      {deleteId && (
        <Modal title="Delete Video?" onClose={() => setDeleteId(null)} maxWidth="max-w-sm" hideClose>
          <p className="text-sm text-gray-600 mb-4">This cannot be undone.</p>
          <div className="flex gap-3">
            <button onClick={() => handleDelete(deleteId)} className="flex-1 bg-red-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-red-700">Delete</button>
            <button onClick={() => setDeleteId(null)} className="flex-1 bg-gray-200 text-gray-700 py-2 rounded-lg text-sm font-medium hover:bg-gray-300">Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

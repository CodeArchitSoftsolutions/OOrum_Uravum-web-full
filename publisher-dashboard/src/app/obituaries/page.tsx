'use client';

import { Fragment, useEffect, useRef, useState, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/contexts/PermissionsContext';
import { adminFetch, AdminApiError, toQueryString } from '@/lib/api';
import ObituaryWizard, { type ObituaryDraft, type WizardPhase } from '@/components/ObituaryWizard';
import ObituaryImage from '@/components/ObituaryImage';
import ObituaryPosterImage from '@/components/ObituaryPosterImage';
import ObituaryTributesModal from '@/components/ObituaryTributesModal';
import { ToastContainer, useToast } from '@/components/Toast';
import Pagination from '@/components/ui/Pagination';
import SearchInput from '@/components/ui/SearchInput';
import { TableSkeleton } from '@/components/ui/Skeleton';
import ColumnFilter from '@/components/ui/ColumnFilter';
import TributesManagement from '@/components/TributesManagement';
import type { PosterData } from '@/components/tribute-poster/layout';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

interface Obituary {
  id: string;
  name: string;
  content: string;
  status: string;
  submitterName: string | null;
  submitterEmail: string | null;
  createdBy: { id: string; name: string; email: string } | null;
  reviewedBy: { id: string; name: string; email: string } | null;
  sourceUrl: string | null;
  imageUrl: string | null;
  imageMimeType: string | null;
  posterImageMimeType: string | null;
  posterData: PosterData | null;
  publishedAt: string;
  createdAt: string;
  firstName: string | null;
  middleName: string | null;
  surname: string | null;
  otherNames: string | null;
  dateOfBirth: string | null;
  dateOfDeath: string | null;
  placeOfBirth: string | null;
  lastResidentialAddress: string | null;
  fatherName: string | null;
  motherName: string | null;
  maritalStatus: string | null;
  spouseName: string | null;
  brothersNames: string | null;
  sistersNames: string | null;
  fatherInLawName: string | null;
  motherInLawName: string | null;
  sonsNames: string | null;
  daughtersNames: string | null;
  sonsInLawNames: string | null;
  daughtersInLawNames: string | null;
  grandchildrenNames: string | null;
  occupations: string | null;
  hobbiesInterests: string | null;
  communityActivities: string | null;
  otherDetails: string | null;
  lifeStory: string | null;
}

interface PaginatedResponse {
  data: Obituary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface ObituaryCounts {
  all: number;
  pending: number;
  approved: number;
  rejected: number;
  frontend: number;
  frontendPending: number;
  frontendApproved: number;
  frontendRejected: number;
}

function truncate(text: string, max = 80): string {
  return text.length <= max ? text : text.slice(0, max) + '…';
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDateOnly(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

const reviewFields: Array<[keyof Obituary, string]> = [
  ['firstName', 'First name'],
  ['middleName', 'Middle name'],
  ['surname', 'Surname'],
  ['otherNames', 'Other names'],
  ['dateOfBirth', 'Date of birth'],
  ['dateOfDeath', 'Date of death'],
  ['placeOfBirth', 'Place of birth'],
  ['lastResidentialAddress', 'Last residential address'],
  ['fatherName', 'Father'],
  ['motherName', 'Mother'],
  ['maritalStatus', 'Marital status'],
  ['spouseName', 'Spouse'],
  ['brothersNames', 'Brothers'],
  ['sistersNames', 'Sisters'],
  ['fatherInLawName', 'Father-in-law'],
  ['motherInLawName', 'Mother-in-law'],
  ['sonsNames', 'Sons'],
  ['daughtersNames', 'Daughters'],
  ['sonsInLawNames', 'Sons-in-law'],
  ['daughtersInLawNames', 'Daughters-in-law'],
  ['grandchildrenNames', 'Grandchildren'],
  ['occupations', 'Occupations'],
  ['hobbiesInterests', 'Hobbies and interests'],
  ['communityActivities', 'Community activities'],
  ['otherDetails', 'Other details'],
  ['lifeStory', 'Life story'],
  ['sourceUrl', 'Source URL'],
];

export default function ObituariesPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<'obituaries' | 'tributes'>(() =>
    searchParams.get('tab') === 'tributes' ? 'tributes' : 'obituaries',
  );
  const { token } = useAuth();
  const { canAction } = usePermissions();
  const canReview = canAction('obituaries', 'publish');
  const canCreateObit = canAction('obituaries', 'create');
  const canEditObit = canAction('obituaries', 'edit');
  const canDeleteObit = canAction('obituaries', 'delete');
  const { toasts, showToast, dismiss } = useToast();
  const [obituaries, setObituaries] = useState<Obituary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [sourceFilter, setSourceFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [counts, setCounts] = useState<ObituaryCounts>({
    all: 0, pending: 0, approved: 0, rejected: 0,
    frontend: 0, frontendPending: 0, frontendApproved: 0, frontendRejected: 0,
  });
  const [expandedReviewId, setExpandedReviewId] = useState<string | null>(null);
  const [imageLoadError, setImageLoadError] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Obituary | null>(null);
  const [tributeTarget, setTributeTarget] = useState<Obituary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [approvalTargetId, setApprovalTargetId] = useState<string | null>(null);
  const [formInitial, setFormInitial] = useState<ObituaryDraft>({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitInFlight = useRef(false);

  const fetchCounts = useCallback(async () => {
    if (!token) return;
    try {
      const countRequests = [
        adminFetch<PaginatedResponse>('/obituaries?pageSize=1', { token }),
        adminFetch<PaginatedResponse>('/obituaries?pageSize=1&status=PENDING', { token }),
        adminFetch<PaginatedResponse>('/obituaries?pageSize=1&status=APPROVED', { token }),
        adminFetch<PaginatedResponse>('/obituaries?pageSize=1&status=REJECTED', { token }),
      ];
      if (canReview) {
        countRequests.push(
          adminFetch<PaginatedResponse>('/obituaries?pageSize=1&source=frontend', { token }),
          adminFetch<PaginatedResponse>('/obituaries?pageSize=1&source=frontend&status=PENDING', { token }),
          adminFetch<PaginatedResponse>('/obituaries?pageSize=1&source=frontend&status=APPROVED', { token }),
          adminFetch<PaginatedResponse>('/obituaries?pageSize=1&source=frontend&status=REJECTED', { token }),
        );
      }
      const results = await Promise.all(countRequests);
      setCounts({
        all: results[0].total,
        pending: results[1].total,
        approved: results[2].total,
        rejected: results[3].total,
        frontend: results[4]?.total ?? 0,
        frontendPending: results[5]?.total ?? 0,
        frontendApproved: results[6]?.total ?? 0,
        frontendRejected: results[7]?.total ?? 0,
      });
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load obituary counts');
    }
  }, [token, canReview]);

  const fetchObituaries = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const params: Record<string, unknown> = { page, pageSize };
      if (sourceFilter) params.source = sourceFilter;
      if (statusFilter) params.status = statusFilter;
      if (search) params.search = search;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;
      const qs = toQueryString(params);
      const data = await adminFetch<PaginatedResponse>(`/obituaries${qs}`, { token });
      setObituaries(data.data);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, sourceFilter, statusFilter, search, dateFrom, dateTo]);

  useEffect(() => {
    setActiveTab(searchParams.get('tab') === 'tributes' ? 'tributes' : 'obituaries');
  }, [searchParams]);
  useEffect(() => {
    if (token && activeTab === 'obituaries') fetchObituaries();
  }, [activeTab, fetchObituaries, token]);
  useEffect(() => {
    if (token && activeTab === 'obituaries') fetchCounts();
  }, [activeTab, fetchCounts, token]);

  const selectTab = (tab: 'obituaries' | 'tributes') => {
    setActiveTab(tab);
    router.replace(tab === 'tributes' ? '/obituaries?tab=tributes' : '/obituaries', { scroll: false });
  };

  const resetForm = () => {
    setEditingId(null);
    setApprovalTargetId(null);
    setFormInitial({});
    setFormError('');
    setShowForm(false);
  };

  const openEdit = (o: Obituary) => {
    setEditingId(o.id);
    setApprovalTargetId(null);
    setFormInitial({
      ...o,
      firstName: o.firstName || (!o.middleName && !o.surname ? o.name : ''),
      publishedAt: o.publishedAt,
    });
    setFormError('');
    setShowForm(true);
  };

  const openReviewForm = (o: Obituary) => {
    setEditingId(o.id);
    setApprovalTargetId(o.id);
    setFormInitial({
      ...o,
      firstName: o.firstName || (!o.middleName && !o.surname ? o.name : ''),
      content: '',
      publishedAt: o.publishedAt,
    });
    setFormError('');
    setShowForm(true);
  };

  // Wizard step 1 (edit/approve): persist the entered details without changing
  // review status, then advance to the publication step. Step 2 submits the
  // publication fields; create mode submits everything in one POST.
  const handleWizardSubmit = async (formData: FormData, phase: WizardPhase): Promise<boolean> => {
    if (submitInFlight.current) return false;
    submitInFlight.current = true;
    if (!token) {
      submitInFlight.current = false;
      setFormError('Your session has expired. Sign in again to save this obituary.');
      return false;
    }
    setFormError('');
    setSubmitting(true);
    try {
      if (phase === 'details') {
        await adminFetch(`/obituaries/${editingId}`, { token, method: 'PUT', body: formData });
        showToast('Details saved');
        return true;
      }
      if (approvalTargetId) formData.append('status', 'APPROVED');
      const isCreate = !editingId;
      await adminFetch(isCreate ? '/obituaries' : `/obituaries/${editingId}`, {
        token,
        method: isCreate ? 'POST' : 'PUT',
        body: formData,
      });
      resetForm();
      await Promise.all([fetchObituaries(), fetchCounts()]);
      showToast(approvalTargetId
        ? 'Obituary reviewed and approved for publication'
        : editingId ? 'Obituary updated successfully' : 'Obituary created successfully');
      return true;
    } catch (err) {
      setFormError(err instanceof AdminApiError ? err.message : 'Could not save obituary. Check your connection and try again.');
      return false;
    } finally {
      submitInFlight.current = false;
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    try {
      await adminFetch(`/obituaries/${id}`, { token: token!, method: 'PUT', body: JSON.stringify({ status }) });
      await Promise.all([fetchObituaries(), fetchCounts()]);
      showToast(`Obituary ${status.toLowerCase()}`);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : `Failed to ${status.toLowerCase()} obituary`);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !token) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await adminFetch(`/obituaries/${deleteTarget.id}`, { token, method: 'DELETE' });
      setDeleteTarget(null);
      await Promise.all([fetchObituaries(), fetchCounts()]);
      showToast('Obituary deleted');
    } catch (err) {
      setDeleteError(err instanceof AdminApiError ? err.message : 'Failed to delete obituary');
    } finally {
      setDeleting(false);
    }
  };

  const statusBadge = (s: string) => {
    switch (s) {
      case 'PENDING': return 'bg-yellow-100 text-yellow-700';
      case 'APPROVED': return 'bg-green-100 text-green-700';
      case 'REJECTED': return 'bg-red-100 text-red-700';
      default: return 'bg-gray-100 text-gray-600';
    }
  };

  return (
    <div>
      <div className="mb-6 flex gap-2 border-b border-gray-200" aria-label="Obituary sections">
        <button
          onClick={() => selectTab('obituaries')}
          aria-pressed={activeTab === 'obituaries'}
          className={`border-b-2 px-4 py-2 text-sm font-medium ${activeTab === 'obituaries' ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          Obituaries
        </button>
        <button
          onClick={() => selectTab('tributes')}
          aria-pressed={activeTab === 'tributes'}
          className={`border-b-2 px-4 py-2 text-sm font-medium ${activeTab === 'tributes' ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
        >
          Tributes
        </button>
      </div>
      {activeTab === 'tributes' ? (
        <TributesManagement />
      ) : (
      <>
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold">Obituaries</h1>
          {counts.pending > 0 && (
            <p className="text-xs text-yellow-600 mt-1">⚠ {counts.pending} pending approval</p>
          )}
        </div>
        {canCreateObit && <button onClick={() => { resetForm(); setShowForm(true); }} className="bg-blue-600 text-white px-4 py-2 rounded text-sm hover:bg-blue-700">+ New Obituary</button>}
      </div>

      {error && <div className="bg-red-50 text-red-600 p-3 rounded mb-4 text-sm">{error}</div>}

      {/* Search + status filter tabs */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="w-full sm:w-72">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search by name or submitter..." />
        </div>
        <div className="flex gap-2 flex-wrap">
        {canReview && (
          <>
            <button
              onClick={() => { setSourceFilter(''); setStatusFilter(''); setPage(1); }}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${sourceFilter === '' ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
            >
              All submissions
            </button>
            <button
              onClick={() => { setSourceFilter('frontend'); setStatusFilter(''); setPage(1); }}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${sourceFilter === 'frontend' ? 'bg-gray-800 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
            >
              Frontend submissions ({counts.frontend})
            </button>
            <span className="mx-1 border-l border-gray-300" aria-hidden="true" />
          </>
        )}
        {[
          {
            key: '',
            label: 'All',
            count: sourceFilter === 'frontend' ? counts.frontend : counts.all,
          },
          ...(canReview ? [
            {
              key: 'PENDING',
              label: '⏳ Pending',
              count: sourceFilter === 'frontend' ? counts.frontendPending : counts.pending,
            },
            {
              key: 'REJECTED',
              label: '❌ Rejected',
              count: sourceFilter === 'frontend' ? counts.frontendRejected : counts.rejected,
            },
          ] : []),
          {
            key: 'APPROVED',
            label: '✅ Approved',
            count: sourceFilter === 'frontend' ? counts.frontendApproved : counts.approved,
          },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => { setStatusFilter(tab.key); setPage(1); }}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${statusFilter === tab.key ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
          >
            {tab.label} ({tab.count})
          </button>
        ))}
        </div>
      </div>

      {/* Wizard: step 1 details → step 2 review & publish */}
      {showForm && (
        <ObituaryWizard
          key={approvalTargetId || editingId || 'new'}
          mode={approvalTargetId ? 'approve' : editingId ? 'edit' : 'create'}
          title={approvalTargetId
            ? 'Review & publish submission'
            : editingId ? 'Edit obituary' : 'New obituary'}
          initial={formInitial}
          existingImageUrl={editingId
            ? obituaries.find((obituary) => obituary.id === editingId)?.imageUrl || ''
            : ''}
          existingObituaryId={editingId || approvalTargetId || undefined}
          submitting={submitting}
          error={formError}
          onCancel={resetForm}
          onSubmit={handleWizardSubmit}
          />
      )}

      {/* Table */}
      {loading ? <TableSkeleton cols={6} rows={pageSize} /> : (
        <div className="bg-white rounded-lg shadow overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-gray-100">
              <tr>
                <th className="text-left px-4 py-2">Image</th>
                <th className="text-left px-4 py-2">Name</th>
                <th className="text-left px-4 py-2">Submitted By</th>
                <th className="text-left px-4 py-2">Status</th>
                <th className="text-left px-4 py-2">
                  Death / Publish Date
                  <div className="mt-1 flex gap-1">
                    <ColumnFilter kind="date" value={dateFrom} onChange={(v) => { setDateFrom(v); setPage(1); }} placeholder="From" className="w-[7.5rem]" />
                    <ColumnFilter kind="date" value={dateTo} onChange={(v) => { setDateTo(v); setPage(1); }} placeholder="To" className="w-[7.5rem]" />
                  </div>
                </th>
                <th className="text-left px-4 py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {obituaries.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No records match the current filters.</td></tr>
              )}
              {obituaries.map((o) => (
                <Fragment key={o.id}>
                <tr key={o.id} className={o.status === 'PENDING' ? 'bg-yellow-50/50' : ''}>
                  <td className="px-4 py-2">
                    {o.posterImageMimeType ? (
                      <ObituaryPosterImage obituaryId={o.id} imageUrl={o.imageUrl} alt={o.name} className="w-12 h-12 object-cover rounded" />
                    ) : o.imageUrl || o.imageMimeType ? (
                      <ObituaryImage obituaryId={o.id} imageUrl={o.imageUrl} alt={o.name} className="w-12 h-12 object-cover rounded" />
                    ) : <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-4 py-2">
                    <p className="font-medium">{o.name}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{truncate(o.content)}</p>
                  </td>
                  <td className="px-4 py-2 text-xs text-gray-500">
                    <div>
                      <p className="font-medium text-gray-700">{o.createdBy?.name || o.submitterName || 'Admin'}</p>
                      <p className="text-gray-400">{o.createdBy ? 'CMS' : 'Frontend'}</p>
                      {o.submitterEmail && <p>{o.submitterEmail}</p>}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${statusBadge(o.status)}`}>{o.status}</span>
                  </td>
                  <td className="px-4 py-2 text-gray-500 text-xs">
                    {o.dateOfDeath ? (
                      <>
                        <p className="font-medium text-gray-700">{formatDateOnly(o.dateOfDeath)}</p>
                        <p className="text-gray-400">pub {formatDate(o.publishedAt)}</p>
                      </>
                    ) : formatDate(o.publishedAt)}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex gap-1 flex-wrap">
                      {canReview && expandedReviewId === o.id && o.status === 'PENDING' && (
                        <>
                          <button onClick={() => openReviewForm(o)} className="bg-green-50 text-green-700 px-2 py-1 rounded text-xs font-medium hover:bg-green-100">Prepare publication</button>
                          <button onClick={() => handleStatusChange(o.id, 'REJECTED')} className="bg-red-50 text-red-700 px-2 py-1 rounded text-xs font-medium hover:bg-red-100">❌ Reject</button>
                        </>
                      )}
                      {canReview && expandedReviewId === o.id && o.status === 'REJECTED' && (
                        <button onClick={() => openReviewForm(o)} className="bg-green-50 text-green-700 px-2 py-1 rounded text-xs font-medium hover:bg-green-100">Prepare to republish</button>
                      )}
                      {canReview && o.status === 'APPROVED' && (
                        <button onClick={() => handleStatusChange(o.id, 'REJECTED')} className="bg-yellow-50 text-yellow-700 px-2 py-1 rounded text-xs font-medium hover:bg-yellow-100">Unpublish</button>
                      )}
                      {canEditObit && <button onClick={() => openEdit(o)} className="text-blue-600 hover:underline text-xs px-1">Edit</button>}
                      <button
                        onClick={() => {
                          setImageLoadError(false);
                          setExpandedReviewId((current) => current === o.id ? null : o.id);
                        }}
                        className="text-gray-600 hover:underline text-xs px-1"
                        aria-expanded={expandedReviewId === o.id}
                      >
                        {expandedReviewId === o.id ? 'Hide details' : 'Review details'}
                      </button>
                      <button
                        onClick={() => setTributeTarget(o)}
                        className="text-purple-600 hover:underline text-xs px-1"
                        title="View and moderate tributes"
                      >
                        Tribute
                      </button>
                      {canDeleteObit && (
                      <button
                        onClick={() => {
                          setDeleteError('');
                          setDeleteTarget(o);
                        }}
                        className="text-red-600 hover:underline text-xs px-1"
                      >
                        Delete
                      </button>
                      )}
                    </div>
                  </td>
                </tr>
                {expandedReviewId === o.id && (
                  <tr className="bg-gray-50">
                    <td colSpan={6} className="px-4 py-4">
                      <h3 className="font-semibold text-sm mb-3">Submission details</h3>
                      <p className="text-sm text-gray-600 mb-3">
                        Submitted by: {o.submitterName || 'Admin'}{o.submitterEmail ? ` (${o.submitterEmail})` : ''}
                        {o.createdBy && <span className="text-gray-400"> · Posted by {o.createdBy.name} ({o.createdBy.email})</span>}
                        {o.reviewedBy && <span className="text-gray-400"> · Reviewed by {o.reviewedBy.name}</span>}
                      </p>
                      {(o.imageUrl || o.imageMimeType) && (
                        <div className="mb-4">
                          {imageLoadError ? (
                            <p role="status" className="text-sm text-red-600">
                              Image could not be loaded. Verify the image URL and the encryption key used when it was uploaded.
                            </p>
                          ) : (
                            <ObituaryImage
                              obituaryId={o.id}
                              imageUrl={o.imageUrl}
                              alt={o.name}
                              onError={() => setImageLoadError(true)}
                              className="max-h-64 max-w-full rounded object-contain"
                            />
                          )}
                        </div>
                      )}
                      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
                        {reviewFields.filter(([field]) => Boolean(o[field])).map(([field, label]) => {
                          const value = o[field];
                          const text = field === 'dateOfBirth' || field === 'dateOfDeath'
                            ? formatDateOnly(String(value))
                            : String(value);
                          return (
                            <div key={field}>
                              <dt className="text-xs font-semibold text-gray-500">{label}</dt>
                              <dd className="text-sm whitespace-pre-line break-words">{text}</dd>
                            </div>
                          );
                        })}
                        {o.imageUrl && (
                          <div>
                            <dt className="text-xs font-semibold text-gray-500">Image URL</dt>
                            <dd className="text-sm break-all">{o.imageUrl}</dd>
                          </div>
                        )}
                      </dl>
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {obituaries.length > 0 && (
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

      {tributeTarget && token && (
        <ObituaryTributesModal
          token={token}
          obituary={tributeTarget}
          canDelete={canDeleteObit}
          onClose={() => setTributeTarget(null)}
        />
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
          onClick={() => {
            if (!deleting) {
              setDeleteTarget(null);
              setDeleteError('');
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-obituary-title"
        >
          <div
            className="bg-white rounded-xl shadow-xl max-w-sm w-full p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-center w-12 h-12 mx-auto mb-4 rounded-full bg-red-100">
              <svg className="w-6 h-6 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>
            <h2 id="delete-obituary-title" className="text-lg font-bold text-gray-900 text-center mb-2">
              Delete obituary?
            </h2>
            <p className="text-sm text-gray-500 text-center mb-1">
              You are about to permanently delete:
            </p>
            <p className="text-sm font-medium text-gray-800 text-center mb-5 break-words">
              &ldquo;{deleteTarget.name}&rdquo;
            </p>
            <p className="text-xs text-red-600 text-center mb-5 bg-red-50 rounded-lg p-2">
              This cannot be undone. The obituary will be permanently removed.
            </p>
            {deleteError && (
              <p role="alert" className="text-sm text-red-700 text-center mb-4">
                {deleteError}
              </p>
            )}
            <div className="flex gap-3">
              <button
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError('');
                }}
                autoFocus
                disabled={deleting}
                className="flex-1 bg-gray-100 text-gray-700 px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-gray-200 disabled:opacity-50 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="flex-1 bg-red-600 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50 transition-colors"
              >
                {deleting ? 'Deleting…' : 'Delete Obituary'}
              </button>
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import ObituaryImage from '@/components/ObituaryImage';
import ObituaryPosterModal from '@/components/ObituaryPosterModal';
import type { PosterPostPayload } from '@/components/tribute-poster/TributePosterMaker';
import type { PosterData, PosterValues, PosterValuesInit, PosterPhotoView, Honorific } from '@/components/tribute-poster/layout';
import { useAuth } from '@/contexts/AuthContext';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

export interface ObituaryDraft {
  name?: string | null;
  content?: string | null;
  imageUrl?: string | null;
  publishedAt?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  surname?: string | null;
  otherNames?: string | null;
  dateOfBirth?: string | null;
  dateOfDeath?: string | null;
  placeOfBirth?: string | null;
  lastResidentialAddress?: string | null;
  fatherName?: string | null;
  motherName?: string | null;
  maritalStatus?: string | null;
  spouseName?: string | null;
  brothersNames?: string | null;
  sistersNames?: string | null;
  fatherInLawName?: string | null;
  motherInLawName?: string | null;
  sonsNames?: string | null;
  daughtersNames?: string | null;
  sonsInLawNames?: string | null;
  daughtersInLawNames?: string | null;
  grandchildrenNames?: string | null;
  occupations?: string | null;
  hobbiesInterests?: string | null;
  communityActivities?: string | null;
  otherDetails?: string | null;
  lifeStory?: string | null;
  submitterName?: string | null;
  submitterEmail?: string | null;
  sourceUrl?: string | null;
  /** Set when the obituary photo is stored encrypted (vs an external imageUrl). */
  imageMimeType?: string | null;
  /** Set when a tribute poster image exists, even if posterData is missing. */
  posterImageMimeType?: string | null;
  /** Saved tribute poster state: field values + photo view (JSON column). */
  posterData?: PosterData | null;
}

type DetailKey = Exclude<keyof ObituaryDraft, 'name' | 'content' | 'imageUrl' | 'publishedAt' | 'posterData'>;

const sections: Array<{ title: string; fields: Array<{ key: DetailKey; label: string; multiline?: boolean }> }> = [
  {
    title: 'Personal Information',
    fields: [
      { key: 'firstName', label: 'First name' },
      { key: 'middleName', label: 'Middle name' },
      { key: 'surname', label: 'Last name / surname' },
      { key: 'otherNames', label: 'Other names' },
      { key: 'dateOfBirth', label: 'Date of birth' },
      { key: 'dateOfDeath', label: 'Date of death' },
      { key: 'placeOfBirth', label: 'Place of birth' },
      { key: 'lastResidentialAddress', label: 'Last residential address', multiline: true },
    ],
  },
  {
    title: 'Family Details',
    fields: [
      { key: 'fatherName', label: 'Father’s name' },
      { key: 'motherName', label: 'Mother’s name' },
      { key: 'maritalStatus', label: 'Marital status' },
      { key: 'spouseName', label: 'Spouse’s name' },
      { key: 'brothersNames', label: 'Brothers’ names', multiline: true },
      { key: 'sistersNames', label: 'Sisters’ names', multiline: true },
      { key: 'fatherInLawName', label: 'Father-in-law’s name' },
      { key: 'motherInLawName', label: 'Mother-in-law’s name' },
      { key: 'sonsNames', label: 'Sons’ names', multiline: true },
      { key: 'daughtersNames', label: 'Daughters’ names', multiline: true },
      { key: 'sonsInLawNames', label: 'Sons-in-law’s names', multiline: true },
      { key: 'daughtersInLawNames', label: 'Daughters-in-law’s names', multiline: true },
      { key: 'grandchildrenNames', label: 'Grandchildren’s names', multiline: true },
    ],
  },
  {
    title: 'Life and Community',
    fields: [
      { key: 'occupations', label: 'Occupation(s)', multiline: true },
      { key: 'hobbiesInterests', label: 'Hobbies and interests', multiline: true },
      { key: 'communityActivities', label: 'Community activities', multiline: true },
      { key: 'otherDetails', label: 'Other details', multiline: true },
      { key: 'lifeStory', label: 'Submitted life story', multiline: true },
    ],
  },
  {
    title: 'Submission & Source',
    fields: [
      { key: 'submitterName', label: 'Submitted by (name)' },
      { key: 'submitterEmail', label: 'Submitted by (email)' },
      { key: 'sourceUrl', label: 'Source URL' },
    ],
  },
];

const detailKeys = sections.flatMap((section) => section.fields.map((field) => field.key));
const detailLabels = new Map<DetailKey, string>(
  sections.flatMap((section) => section.fields.map((field) => [field.key, field.label] as [DetailKey, string])),
);

function dateInputValue(value: string | null | undefined): string {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value.slice(0, 10) : parsed.toISOString().slice(0, 10);
}

// Strip a leading honorific/title so the poster name does not repeat it
// (அமரர் / திருமதி / திரு / செல்வி / செல்வன் / Mr / Mrs / Ms / Dr).
const HONORIFIC_PREFIX = /^(?:அமரர்|திருமதி|திரு|செல்வி|செல்வன்|Mr|Mrs|Ms|Dr)\.?\s+/i;
function stripHonorific(name: string): string {
  return name.trim().replace(HONORIFIC_PREFIX, '').trim();
}

function formatDay(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export type WizardMode = 'create' | 'edit' | 'approve';
export type WizardPhase = 'details' | 'publication';

interface ObituaryWizardProps {
  mode: WizardMode;
  title: string;
  initial: ObituaryDraft;
  existingImageUrl?: string;
  /** Id of the obituary being edited — its encrypted photo needs an authed fetch. */
  existingObituaryId?: string;
  submitting: boolean;
  error?: string;
  onCancel: () => void;
  onSubmit: (formData: FormData, phase: WizardPhase) => Promise<boolean>;
}

export default function ObituaryWizard({
  mode,
  title,
  initial,
  existingImageUrl = '',
  existingObituaryId,
  submitting,
  error,
  onCancel,
  onSubmit,
}: ObituaryWizardProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [saving, setSaving] = useState(false);
  const busy = submitting || saving;

  const initialFields = useMemo(() => {
    const values: Record<string, string> = {
      name: initial.name || '',
      content: initial.content || '',
      imageUrl: initial.imageUrl || '',
      publishedAt: initial.publishedAt ? new Date(initial.publishedAt).toISOString().slice(0, 16) : '',
    };
    for (const key of detailKeys) {
      const value = initial[key];
      values[key] = key === 'dateOfBirth' || key === 'dateOfDeath'
        ? dateInputValue(value)
        : key === 'maritalStatus'
          ? value?.toLowerCase() || ''
          : value || '';
    }
    return values;
  }, [initial]);

  const [values, setValues] = useState(initialFields);
  const [nameManual, setNameManual] = useState(() => {
    if (!initial.name?.trim()) return false;
    const composed = [initial.firstName, initial.middleName, initial.surname]
      .map((part) => part?.trim() ?? '')
      .filter(Boolean)
      .join(' ') || (initial.otherNames?.trim() ?? '');
    return initial.name.trim() !== composed;
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewError, setImagePreviewError] = useState(false);
  const imagePreviewUrl = useMemo(
    () => imageFile ? URL.createObjectURL(imageFile) : existingImageUrl || values.imageUrl,
    [existingImageUrl, imageFile, values.imageUrl],
  );
  // Encrypted photos stored on the obituary need an authenticated fetch —
  // rendered via ObituaryImage instead of a plain <img>. Only attempt it when
  // a stored photo actually exists (imageMimeType set), matching the frontend
  // which prefers the stored photo over imageUrl.
  const showStoredPhoto = !imageFile && !!existingObituaryId && Boolean(initial.imageMimeType);

  // ─── Tribute poster state ────────────────────────────────────────────────
  const { token } = useAuth();
  const [posterOpen, setPosterOpen] = useState(false);
  const [poster, setPoster] = useState<{
    file: File;
    values: PosterValues;
    view: PosterPhotoView | null;
    previewUrl: string;
    /** Photo chosen inside the designer — uploaded as posterPhoto when set. */
    photoFile: File | null;
    photoKind: 'custom' | 'obituary';
  } | null>(null);
  const [posterRemoved, setPosterRemoved] = useState(false);
  const [storedPosterUrl, setStoredPosterUrl] = useState<string | null>(null);
  const [storedPosterFailed, setStoredPosterFailed] = useState(false);

  const savedPosterData = useMemo<PosterData | null>(() => {
    const raw = initial.posterData;
    if (!raw || typeof raw !== 'object') return null;
    const candidate = raw as Partial<PosterData>;
    return candidate.values && typeof candidate.values === 'object' ? (candidate as PosterData) : null;
  }, [initial.posterData]);

  // A poster counts as saved when either its values JSON or its rendered
  // image exists — older rows may have the image without posterData.
  const storedPosterExists = Boolean(savedPosterData) || Boolean(initial.posterImageMimeType);

  // When editing an obituary that already has a poster, fetch its image for the
  // thumbnail (the endpoint needs the staff Bearer token for non-public rows).
  useEffect(() => {
    if (!storedPosterExists || !existingObituaryId || !token || poster || storedPosterUrl) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/obituaries/${existingObituaryId}/poster`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`poster fetch failed: ${res.status}`);
        objectUrl = URL.createObjectURL(await res.blob());
        if (!cancelled) setStoredPosterUrl(objectUrl);
      } catch {
        if (!cancelled) setStoredPosterFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedPosterExists, existingObituaryId, token]);

  const posterPreviewUrl = poster?.previewUrl || storedPosterUrl;
  const hasPoster = Boolean(poster) || (!posterRemoved && storedPosterExists);

  // Values the designer opens with: the saved poster's own values when editing,
  // otherwise prefilled once from the obituary fields (dates stay YYYY-MM-DD).
  const posterInitialValues = (): PosterValuesInit => {
    if (poster?.values) return poster.values;
    if (savedPosterData?.values) return savedPosterData.values;
    const name = stripHonorific(composedName || publicationName);
    const marital = (values.maritalStatus || '').toLowerCase();
    const honorific: Honorific = marital === 'married' || marital === 'widowed' ? 'mrs' : 'none';
    return {
      language: 'ta',
      honorific,
      born: values.dateOfBirth || '',
      died: values.dateOfDeath || '',
      ta: { name },
      en: { name },
    };
  };

  const handlePosterDone = (payload: PosterPostPayload) => {
    setPoster({
      file: payload.file,
      values: payload.values,
      view: payload.view,
      previewUrl: URL.createObjectURL(payload.blob),
      photoFile: payload.photoFile ?? null,
      photoKind: payload.photoFile ? 'custom' : 'obituary',
    });
    setPosterRemoved(false);
    setPosterOpen(false);
  };

  const removePoster = () => {
    setPoster((current) => {
      if (current) URL.revokeObjectURL(current.previewUrl);
      return null;
    });
    setPosterRemoved(true);
    setPosterOpen(false);
  };

  const composedName = [values.firstName, values.middleName, values.surname]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ') || values.otherNames.trim();
  const publicationName = nameManual ? values.name.trim() : composedName;
  const today = new Date().toISOString().slice(0, 10);
  // New entries and approvals require the core obituary fields; plain edits may be partial.
  const requireCoreFields = mode !== 'edit';

  const updateValue = (key: string, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const buildDetailsFormData = () => {
    const fd = new FormData();
    for (const key of detailKeys) fd.append(key, values[key] || '');
    return fd;
  };

  const buildPublicationFormData = (includeDetails: boolean) => {
    const fd = includeDetails ? buildDetailsFormData() : new FormData();
    fd.append('name', publicationName);
    fd.append('content', values.content);
    fd.append('imageUrl', values.imageUrl);
    if (values.publishedAt) fd.append('publishedAt', new Date(values.publishedAt).toISOString());
    if (imageFile) fd.append('image', imageFile);
    // Tribute poster: '' clears it; otherwise the rendered JPEG + the values
    // and photo view (original-photo pixels) are stored for later re-editing.
    if (posterRemoved) {
      fd.append('posterData', '');
    } else if (poster) {
      fd.append('poster', poster.file);
      if (poster.photoFile) fd.append('posterPhoto', poster.photoFile);
      fd.append('posterData', JSON.stringify({
        values: poster.values,
        view: poster.view,
        photo: poster.photoKind,
      }));
    }
    return fd;
  };

  const goNext = async () => {
    if (mode === 'create') {
      setStep(2);
      return;
    }
    setSaving(true);
    try {
      const ok = await onSubmit(buildDetailsFormData(), 'details');
      if (ok) setStep(2);
    } finally {
      setSaving(false);
    }
  };

  const finish = async () => {
    setSaving(true);
    try {
      await onSubmit(buildPublicationFormData(mode === 'create'), 'publication');
    } finally {
      setSaving(false);
    }
  };

  const detailSummary = detailKeys
    .map((key) => {
      const raw = values[key] || '';
      if (!raw.trim()) return null;
      const isDate = key === 'dateOfBirth' || key === 'dateOfDeath';
      return { key, label: detailLabels.get(key) ?? key, text: isDate ? formatDay(raw) : raw };
    })
    .filter((entry): entry is { key: DetailKey; label: string; text: string } => entry !== null);

  const stepTitle = step === 1 ? 'Obituary details' : 'Review & publish';
  const primaryLabel = step === 1
    ? mode === 'create' ? 'Continue' : 'Save details & continue'
    : mode === 'approve' ? 'Publish obituary'
      : mode === 'edit' ? 'Save changes'
        : 'Publish obituary';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={() => { if (!busy) onCancel(); }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold">{title}</h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Step {step} of 2 — {stepTitle}
              {mode === 'approve' && step === 2 ? ' · approving submission' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="ml-4 text-2xl leading-none text-gray-400 hover:text-gray-600 disabled:opacity-50"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {error && <p role="alert" className="mb-4 rounded bg-red-50 p-3 text-sm text-red-600">{error}</p>}

          {step === 1 && (
            <form id="obituary-wizard-step1" onSubmit={(event) => { event.preventDefault(); void goNext(); }} className="space-y-6">
              {sections.map((section) => (
                <section key={section.title} className="space-y-4">
                  <h3 className="border-b pb-2 font-semibold">{section.title}</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {section.fields.map(({ key, label, multiline }) => {
                      const isDate = key === 'dateOfBirth' || key === 'dateOfDeath';
                      const required = requireCoreFields && (key === 'firstName' || key === 'dateOfDeath');
                      return (
                        <div key={key} className={multiline ? 'sm:col-span-2' : undefined}>
                          <label htmlFor={`obituary-${key}`} className="mb-1 block text-sm font-medium">{label}</label>
                          {key === 'maritalStatus' ? (
                            <select
                              id={`obituary-${key}`}
                              value={values[key]}
                              onChange={(event) => updateValue(key, event.target.value)}
                              className="w-full rounded border px-3 py-2 text-sm"
                            >
                              <option value="">Select marital status</option>
                              {['married', 'single', 'widowed', 'divorced', 'other'].map((status) => (
                                <option key={status} value={status}>{status.charAt(0).toUpperCase() + status.slice(1)}</option>
                              ))}
                            </select>
                          ) : multiline ? (
                            <textarea
                              id={`obituary-${key}`}
                              value={values[key]}
                              onChange={(event) => updateValue(key, event.target.value)}
                              rows={key === 'lifeStory' ? 5 : 3}
                              className="w-full resize-y rounded border px-3 py-2 text-sm"
                            />
                          ) : (
                            <input
                              id={`obituary-${key}`}
                              type={isDate ? 'date' : 'text'}
                              value={values[key]}
                              onChange={(event) => updateValue(key, event.target.value)}
                              required={required}
                              max={key === 'dateOfDeath' ? today : key === 'dateOfBirth' ? values.dateOfDeath || today : undefined}
                              min={key === 'dateOfDeath' ? values.dateOfBirth || undefined : undefined}
                              className="w-full rounded border px-3 py-2 text-sm"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </form>
          )}

          {step === 2 && (
            <form id="obituary-wizard-step2" onSubmit={(event) => { event.preventDefault(); void finish(); }} className="space-y-6">
              <section className="space-y-4">
                <h3 className="border-b pb-2 font-semibold">Photo and Publication</h3>
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="obituary-photo" className="mb-1 block text-sm font-medium">Photo</label>
                    <input
                      id="obituary-photo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(event) => {
                        setImagePreviewError(false);
                        setImageFile(event.target.files?.[0] || null);
                      }}
                      className="w-full rounded border px-3 py-2 text-sm"
                    />
                    <p className="mt-1 text-xs text-gray-500">PNG, JPG, or WEBP; maximum 5 MB.</p>

                    {/* Tribute poster — designed in a full-screen window, saved with the obituary */}
                    <div className="mt-4">
                      <span className="mb-1 block text-sm font-medium">Tribute poster (கண்ணீர் அஞ்சலி)</span>
                      {posterPreviewUrl && !posterRemoved && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={posterPreviewUrl}
                          alt="Tribute poster preview"
                          className="mb-2 max-h-40 w-auto rounded border"
                        />
                      )}
                      {hasPoster && !posterRemoved && !savedPosterData && storedPosterFailed && (
                        <p className="mb-2 text-xs text-amber-700">A poster is saved but its preview could not be loaded.</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setPosterOpen(true)}
                          className="rounded border border-blue-600 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50"
                        >
                          {hasPoster && !posterRemoved ? 'Edit tribute poster' : 'Create tribute poster'}
                        </button>
                        {hasPoster && !posterRemoved && (
                          <button
                            type="button"
                            onClick={removePoster}
                            className="rounded border border-gray-300 px-3 py-2 text-sm text-gray-600 hover:bg-gray-50"
                          >
                            Remove poster
                          </button>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-gray-500">
                        {posterRemoved
                          ? 'The saved poster will be removed when you save.'
                          : hasPoster
                            ? 'A poster is attached — it will be replaced when you save.'
                            : 'Optional — design a “In Loving Memory” poster from these details.'}
                      </p>
                    </div>

                    <label htmlFor="obituary-image-url" className="mb-1 mt-4 block text-sm font-medium">Image URL (optional)</label>
                    <input
                      id="obituary-image-url"
                      type="text"
                      value={values.imageUrl}
                      onChange={(event) => updateValue('imageUrl', event.target.value)}
                      placeholder="https://…"
                      className="w-full rounded border px-3 py-2 text-sm"
                    />
                    <p className="mt-1 text-xs text-gray-500">External image URL; leave empty to use an uploaded photo.</p>
                    {showStoredPhoto && existingObituaryId && !imagePreviewError && (
                      <ObituaryImage
                        obituaryId={existingObituaryId}
                        alt="Obituary photo preview"
                        onError={() => setImagePreviewError(true)}
                        className="mt-3 max-h-56 max-w-full rounded object-contain"
                      />
                    )}
                    {imagePreviewUrl && !imagePreviewError && !showStoredPhoto && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={imagePreviewUrl}
                        alt="Obituary photo preview"
                        onError={() => setImagePreviewError(true)}
                        className="mt-3 max-h-56 max-w-full rounded object-contain"
                      />
                    )}
                    {(imagePreviewUrl || showStoredPhoto) && imagePreviewError && <p role="status" className="mt-2 text-sm text-red-600">The current photo could not be loaded.</p>}
                  </div>
                  <div>
                    <label htmlFor="obituary-name" className="mb-1 block text-sm font-medium">Publication name</label>
                    <input
                      id="obituary-name"
                      value={publicationName}
                      onChange={(event) => {
                        setNameManual(true);
                        updateValue('name', event.target.value);
                      }}
                      required
                      placeholder={composedName || 'First Middle Last'}
                      className="w-full rounded border px-3 py-2 text-sm"
                    />
                    <p className="mt-1 text-xs text-gray-500">
                      {nameManual
                        ? 'Custom publication name — edit freely.'
                        : 'Auto-composed from the name fields — type here to set a custom name.'}
                    </p>
                    <label htmlFor="obituary-content" className="mb-1 mt-4 block text-sm font-medium">Publication content (written by admin)</label>
                    <textarea
                      id="obituary-content"
                      value={values.content}
                      onChange={(event) => updateValue('content', event.target.value)}
                      required
                      rows={6}
                      placeholder="Write the approved obituary content for publication."
                      className="w-full resize-y rounded border px-3 py-2 text-sm"
                    />
                    <label htmlFor="obituary-published-at" className="mb-1 mt-4 block text-sm font-medium">Publication date</label>
                    <input
                      id="obituary-published-at"
                      type="datetime-local"
                      value={values.publishedAt}
                      onChange={(event) => updateValue('publishedAt', event.target.value)}
                      className="rounded border px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </section>

              <section>
                <h3 className="mb-3 border-b pb-2 font-semibold">Entered details</h3>
                {detailSummary.length === 0 ? (
                  <p className="text-sm text-gray-500">No details entered yet — go back to step 1 to add them.</p>
                ) : (
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                    {detailSummary.map(({ key, label, text }) => (
                      <div key={key}>
                        <dt className="text-xs font-semibold text-gray-500">{label}</dt>
                        <dd className="whitespace-pre-line break-words text-sm">{text}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </section>
            </form>
          )}
        </div>

        <div className="flex items-center justify-between border-t px-6 py-4">
          <div>
            {step === 2 && (
              <button
                type="button"
                onClick={() => setStep(1)}
                disabled={busy}
                className="rounded bg-gray-200 px-4 py-2 text-sm disabled:opacity-50"
              >
                ← Back to details
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="rounded bg-gray-200 px-4 py-2 text-sm disabled:opacity-50"
            >
              Cancel
            </button>
            {step === 1 ? (
              <button
                type="submit"
                form="obituary-wizard-step1"
                disabled={busy}
                className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {busy ? 'Saving…' : primaryLabel}
              </button>
            ) : (
              <button
                type="submit"
                form="obituary-wizard-step2"
                disabled={busy || !publicationName.trim() || !values.content.trim()}
                className="rounded bg-green-600 px-4 py-2 text-sm text-white hover:bg-green-700 disabled:opacity-50"
              >
                {busy ? 'Saving…' : primaryLabel}
              </button>
            )}
          </div>
        </div>
      </div>

      {posterOpen && (
        <ObituaryPosterModal
          initialValues={posterInitialValues()}
          initialView={poster?.view ?? savedPosterData?.view ?? null}
          photoFile={imageFile}
          storedImageObituaryId={!imageFile && initial.imageMimeType ? existingObituaryId : undefined}
          photoUrlFallback={!imageFile ? values.imageUrl || undefined : undefined}
          posterPhotoObituaryId={
            (poster?.photoKind === 'custom' || savedPosterData?.photo === 'custom')
              ? existingObituaryId
              : undefined
          }
          onDone={handlePosterDone}
          onClose={() => setPosterOpen(false)}
        />
      )}
    </div>
  );
}

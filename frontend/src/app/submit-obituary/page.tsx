'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useUserAuth } from '@/contexts/UserAuthContext';
import AuthModal from '@/components/ui/AuthModal';
import Breadcrumb from '@/components/ui/Breadcrumb';
import FamilyMembersInput, { FamilyPerson, serializeFamilyPersons, parseFamilyPersons } from '@/components/ui/FamilyMembersInput';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/+$/, '');

interface EditingObituary {
  id: string;
  status: string;
  hasPhoto: boolean;
}

// Obituary record fields that map 1:1 onto the form (strings)
const OBITUARY_STRING_FIELDS = [
  'middleName', 'surname', 'otherNames', 'placeOfBirth', 'lastResidentialAddress',
  'maritalStatus', 'occupations', 'hobbiesInterests', 'communityActivities', 'otherDetails',
] as const;

const FAMILY_PARSE_FIELDS = [
  'fatherName', 'motherName', 'spouseName', 'brothersNames', 'sistersNames',
  'sonsNames', 'daughtersNames', 'sonsInLawNames', 'daughtersInLawNames', 'grandchildrenNames',
  'fatherInLawName', 'motherInLawName',
] as const;

interface FormData {
  photo: File | null;
  firstName: string;
  middleName: string;
  surname: string;
  otherNames: string;
  dateOfBirth: string;
  dateOfDeath: string;
  placeOfBirth: string;
  lastResidentialAddress: string;
  fatherName: FamilyPerson[];
  motherName: FamilyPerson[];
  maritalStatus: string;
  spouseName: FamilyPerson[];
  brothersNames: FamilyPerson[];
  sistersNames: FamilyPerson[];
  fatherInLawName: FamilyPerson[];
  motherInLawName: FamilyPerson[];
  sonsNames: FamilyPerson[];
  daughtersNames: FamilyPerson[];
  sonsInLawNames: FamilyPerson[];
  daughtersInLawNames: FamilyPerson[];
  grandchildrenNames: FamilyPerson[];
  occupations: string;
  hobbiesInterests: string;
  communityActivities: string;
  otherDetails: string;
  lifeStory: string;
}

const initialFormData: FormData = {
  photo: null,
  firstName: '',
  middleName: '',
  surname: '',
  otherNames: '',
  dateOfBirth: '',
  dateOfDeath: '',
  placeOfBirth: '',
  lastResidentialAddress: '',
  fatherName: [],
  motherName: [],
  maritalStatus: '',
  spouseName: [],
  brothersNames: [],
  sistersNames: [],
  fatherInLawName: [],
  motherInLawName: [],
  sonsNames: [],
  daughtersNames: [],
  sonsInLawNames: [],
  daughtersInLawNames: [],
  grandchildrenNames: [],
  occupations: '',
  hobbiesInterests: '',
  communityActivities: '',
  otherDetails: '',
  lifeStory: '',
};

export const dynamic = 'force-dynamic';

export default function SubmitObituaryPage() {
  const { user, token, loading: authLoading, logout } = useUserAuth();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const now = new Date();
  const latestDateOfDeath = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const latestDateOfBirth = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
  const [formData, setFormData] = useState<FormData>(initialFormData);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [editingObituary, setEditingObituary] = useState<EditingObituary | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [draftMessage, setDraftMessage] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropZoneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  // Auth goes through the HttpOnly session cookie (credentials:'include');
  // a legacy Bearer token is attached only while an old session migrates.
  const authRequest = useCallback(
    (extra?: RequestInit): RequestInit => ({
      credentials: 'include',
      ...extra,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(extra?.headers as Record<string, string> | undefined),
      },
    }),
    [token],
  );

  const applyObituaryToForm = (obit: Record<string, unknown>) => {
    setFormData((prev) => {
      const next: Record<string, unknown> = { ...prev, photo: null };
      next.firstName = (obit.firstName as string) || '';
      for (const f of OBITUARY_STRING_FIELDS) {
        next[f] = (obit[f] as string | null) ?? '';
      }
      next.dateOfBirth = typeof obit.dateOfBirth === 'string' ? obit.dateOfBirth.slice(0, 10) : '';
      next.dateOfDeath = typeof obit.dateOfDeath === 'string' ? obit.dateOfDeath.slice(0, 10) : '';
      for (const f of FAMILY_PARSE_FIELDS) {
        next[f] = parseFamilyPersons((obit[f] as string | null) ?? '');
      }
      next.lifeStory = (obit.lifeStory as string | null) || (obit.content as string | null) || '';
      return next as unknown as FormData;
    });
  };

  // Handle ?edit=<obituaryId> — load the user's saved obituary/draft back into the form
  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const editParam = params.get('edit');
    if (!editParam) return;

    let cancelled = false;
    // Deferred a tick so setEditLoading doesn't run synchronously inside the
    // effect body (react-hooks/set-state-in-effect).
    const timeoutId = setTimeout(() => {
      if (cancelled) return;
      setEditLoading(true);
      fetch(`${API_URL}/obituaries/mine/${encodeURIComponent(editParam)}`, authRequest())
        .then(async (res) => {
          if (cancelled) return;
          if (res.status === 401) {
            logout();
            return;
          }
          if (!res.ok) {
            setError('You cannot edit or access this obituary. (இந்த இரங்கலைத் திருத்த அல்லது அணுக முடியவில்லை.)');
            return;
          }
          const obit = await res.json();
          if (cancelled) return;
          applyObituaryToForm(obit);
          setEditingObituary({ id: obit.id, status: obit.status, hasPhoto: !!obit.imageMimeType });
          if (obit.imageMimeType) {
            // Owner-only photos require the session cookie — a plain <img>
            // cannot send credentials cross-origin reliably, so fetch the
            // bytes and preview via blob URL.
            fetch(`${API_URL}/obituaries/${obit.id}/image`, authRequest())
              .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('image fetch failed'))))
              .then((blob) => { if (!cancelled) setImagePreview(URL.createObjectURL(blob)); })
              .catch(() => { /* preview stays empty */ });
          }
        })
        .catch(() => { if (!cancelled) setError('Could not load obituary. (இரங்கலை ஏற்ற முடியவில்லை.)'); })
        .finally(() => { if (!cancelled) setEditLoading(false); });
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, authRequest]);

  const handleFileChange = (file: File | null) => {
    if (!file) {
      setFormData(prev => ({ ...prev, photo: null }));
      setImagePreview(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // Validate file type
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      setError('Only PNG, JPG, JPEG, or WEBP images are allowed (PNG, JPG, JPEG அல்லது WEBP மட்டுமே அனுமதிக்கப்படும்)');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // Validate file size (5MB)
    if (file.size > 5 * 1024 * 1024) {
      setError('Image must be less than 5MB (படம் 5MB-க்கும் குறைவாக இருக்க வேண்டும்)');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setFormData(prev => ({ ...prev, photo: file }));
    setImagePreview(URL.createObjectURL(file));
    setError('');
  };

  const handleInputChange = (field: keyof FormData, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    // Clear field error when user starts typing
    if (fieldErrors[field]) {
      setFieldErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[field];
        return newErrors;
      });
    }
  };

  const handleFamilyChange = (field: keyof FormData, value: FamilyPerson[]) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleDateOfDeathChange = (value: string) => {
    handleInputChange('dateOfDeath', value);
    if (value && value > latestDateOfDeath) {
      setFieldErrors(prev => ({ ...prev, dateOfDeath: 'Date of death cannot be in the future' }));
    }
  };

  const handleDateOfBirthChange = (value: string) => {
    handleInputChange('dateOfBirth', value);
    if (value && value > latestDateOfBirth) {
      setFieldErrors(prev => ({ ...prev, dateOfBirth: 'Date of birth must be before today' }));
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer.files[0];
    if (file) handleFileChange(file);
  };

  const handleClear = () => {
    const hasData = Object.values(formData).some(val =>
      Array.isArray(val) ? val.length > 0 : typeof val === 'string' ? val.trim() !== '' : val !== null
    );

    if (hasData) {
      setConfirmClear(true);
      return;
    }
    doClear();
  };

  const doClear = () => {
    setConfirmClear(false);
    setEditingObituary(null);
    setDraftMessage('');
    setFormData(initialFormData);
    setImagePreview(null);
    setFieldErrors({});
    setError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    // Drop ?edit=/?family= so a refresh starts a fresh form instead of reloading the saved record
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  };

  const submitObituary = async (mode: 'submit' | 'draft') => {
    if (authLoading) return;
    setError('');
    setFieldErrors({});
    setDraftMessage('');
    setSubmitting(true);

    try {
      const fd = new FormData();

      // Required fields
      fd.append('firstName', formData.firstName);
      fd.append('dateOfDeath', formData.dateOfDeath);

      // Optional fields
      if (formData.photo) fd.append('photo', formData.photo);
      if (formData.middleName) fd.append('middleName', formData.middleName);
      if (formData.surname) fd.append('surname', formData.surname);
      if (formData.otherNames) fd.append('otherNames', formData.otherNames);
      if (formData.dateOfBirth) fd.append('dateOfBirth', formData.dateOfBirth);
      if (formData.placeOfBirth) fd.append('placeOfBirth', formData.placeOfBirth);
      if (formData.lastResidentialAddress) fd.append('lastResidentialAddress', formData.lastResidentialAddress);
      if (formData.fatherName.length) fd.append('fatherName', serializeFamilyPersons(formData.fatherName));
      if (formData.motherName.length) fd.append('motherName', serializeFamilyPersons(formData.motherName));
      if (formData.maritalStatus) fd.append('maritalStatus', formData.maritalStatus);
      if (formData.spouseName.length) fd.append('spouseName', serializeFamilyPersons(formData.spouseName));
      if (formData.brothersNames.length) fd.append('brothersNames', serializeFamilyPersons(formData.brothersNames));
      if (formData.sistersNames.length) fd.append('sistersNames', serializeFamilyPersons(formData.sistersNames));
      if (formData.fatherInLawName.length) fd.append('fatherInLawName', serializeFamilyPersons(formData.fatherInLawName));
      if (formData.motherInLawName.length) fd.append('motherInLawName', serializeFamilyPersons(formData.motherInLawName));
      if (formData.sonsNames.length) fd.append('sonsNames', serializeFamilyPersons(formData.sonsNames));
      if (formData.daughtersNames.length) fd.append('daughtersNames', serializeFamilyPersons(formData.daughtersNames));
      if (formData.sonsInLawNames.length) fd.append('sonsInLawNames', serializeFamilyPersons(formData.sonsInLawNames));
      if (formData.daughtersInLawNames.length) fd.append('daughtersInLawNames', serializeFamilyPersons(formData.daughtersInLawNames));
      if (formData.grandchildrenNames.length) fd.append('grandchildrenNames', serializeFamilyPersons(formData.grandchildrenNames));
      if (formData.occupations) fd.append('occupations', formData.occupations);
      if (formData.hobbiesInterests) fd.append('hobbiesInterests', formData.hobbiesInterests);
      if (formData.communityActivities) fd.append('communityActivities', formData.communityActivities);
      if (formData.otherDetails) fd.append('otherDetails', formData.otherDetails);
      if (formData.lifeStory) fd.append('lifeStory', formData.lifeStory);

      const isEdit = !!editingObituary;
      const url = mode === 'draft'
        ? (isEdit ? `${API_URL}/obituaries/mine/${editingObituary!.id}?draft=1` : `${API_URL}/obituaries/drafts`)
        : (isEdit ? `${API_URL}/obituaries/mine/${editingObituary!.id}` : `${API_URL}/obituaries/submit`);
      const res = await fetch(url, authRequest({
        method: isEdit ? 'PUT' : 'POST',
        body: fd,
      }));

      if (res.status === 401) {
        logout();
        setAuthModalOpen(true);
        throw new Error('Session expired. Please log in again. (உள்நுழைவு காலாவதியானது. மீண்டும் உள்நுழையவும்.)');
      }

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.error?.details) {
          const details = data.error.details as Record<string, string[]>;
          setFieldErrors(Object.fromEntries(
            Object.entries(details).map(([field, messages]) => [field, messages[0] ?? 'Invalid value']),
          ));
          throw new Error('Please fix the errors above (மேலே உள்ள பிழைகளைச் சரிசெய்யவும்)');
        }
        throw new Error(data.error?.message || 'Submission failed (சமர்ப்பிப்பு தோல்வியடைந்தது)');
      }

      if (mode === 'draft') {
        const saved = await res.json().catch(() => null);
        if (saved?.id) {
          setEditingObituary({ id: saved.id, status: 'DRAFT', hasPhoto: !!saved.imageMimeType });
        }
        setDraftMessage('Draft saved — your data is private. Keep editing, then click Submit when ready.');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setSuccess(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed. Please try again. (சமர்ப்பிப்பு தோல்வியடைந்தது. மீண்டும் முயற்சிக்கவும்.)');
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-12 text-center">
        <Breadcrumb items={[
          { label: 'Home (முகப்பு)', href: '/' },
          { label: 'Obituary (அஞ்சலி)', href: '/obituary' },
          { label: 'Obituary Information Form (இரங்கல் தகவல் படிவம்)' },
        ]} />
        <div className="mt-6 bg-green-50 rounded-2xl p-8 border border-green-200">
          <div className="text-5xl mb-4">✅</div>
          <h1 className="text-xl font-bold text-green-800 mb-2">
            {editingObituary?.status === 'DRAFT' ? 'Draft Submitted for Review!' : editingObituary ? 'Obituary Updated!' : 'Submission Successful!'}
          </h1>
          <p className="text-sm text-green-700 mb-4">
            {editingObituary
              ? 'Your obituary was updated. Changes were sent back for admin review. (உங்கள் இரங்கல் புதுப்பிக்கப்பட்டது. மாற்றங்கள் நிர்வாக அங்கீகாரத்திற்காக மறு மதிப்பாய்வுக்கு அனுப்பப்படும்.)'
              : 'Your obituary has been submitted successfully. It will be published after admin approval.'}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href={editingObituary ? '/profile' : '/'} className="inline-block bg-accent-red text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-accent-red/90">
              {editingObituary ? 'Go to Profile (சுயவிவரத்திற்குச் செல்)' : 'Return to Home (முகப்புக்குத் திரும்பு)'}
            </Link>
            {!editingObituary && (
              <Link href="/submit-obituary" className="inline-block border border-accent-red text-accent-red px-6 py-2 rounded-lg text-sm font-medium hover:bg-accent-red/5">
                New Obituary (புதிய இரங்கல்)
              </Link>
            )}
          </div>
        </div>
      </main>
    );
  }

  if (!authLoading && !user) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-12">
        <Breadcrumb items={[
          { label: 'Home (முகப்பு)', href: '/' },
          { label: 'Obituary (அஞ்சலி)', href: '/obituary' },
          { label: 'Obituary Information Form' },
        ]} />
        <div className="mt-6 bg-card-bg rounded-2xl shadow-sm p-8 border border-yellow-200/50 text-center">
          <h1 className="text-2xl font-bold text-accent-red mb-3">Obituary Information Form (இரங்கல் தகவல் படிவம்)</h1>
          <p className="text-sm text-foreground/70 mb-6">
            Log in or sign up to submit the obituary form. (இரங்கல் படிவத்தை சமர்ப்பிக்க உள்நுழையவும் அல்லது பதிவு செய்யவும்.)
          </p>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="inline-block bg-accent-red text-white px-6 py-2.5 rounded-lg text-sm font-bold hover:bg-accent-red/90"
          >
            Log In / Sign Up (உள்நுழைய / பதிவு செய்க)
          </button>
        </div>
        <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <Breadcrumb items={[
        { label: 'Home (முகப்பு)', href: '/' },
        { label: 'Obituary (அஞ்சலி)', href: '/obituary' },
        { label: 'Obituary Information Form (இரங்கல் தகவல் படிவம்)' },
      ]} />

      <div className="bg-card-bg rounded-2xl shadow-sm p-6 sm:p-8 md:p-10 border border-yellow-200/50">
        {/* Header */}
        <div className="mb-6">
          <span className="inline-block px-3 py-1 bg-yellow-100 text-yellow-800 text-xs font-bold rounded-full mb-3">
            OBITUARY FORM (இரங்கல் படிவம்)
          </span>
          <h1 className="text-3xl font-bold text-accent-red mb-2">Obituary Information Form (இரங்கல் தகவல் படிவம்)</h1>
          <p className="text-sm text-foreground/60">Complete information required to prepare an obituary notice (இரங்கல் அறிவிப்பைத் தயாரிக்கத் தேவையான முழுத் தகவல்களையும் நிரப்பவும்.)</p>
          <div className="w-full h-px bg-yellow-200 mt-4" />
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 mb-6 text-sm">{error}</div>
        )}
        {user && (
          <p className="mb-4 text-sm text-foreground/60" role="status">
            Submitting as {user.name} ({user.email}) (சமர்ப்பிப்பவர்: {user.name} ({user.email}))
          </p>
        )}

        {editingObituary && editingObituary.status === 'DRAFT' && (
          <div className="mb-6 rounded-xl border border-yellow-300 bg-yellow-50 p-4">
            <h3 className="text-sm font-bold text-yellow-900">Draft (வரைவு) — visible only to you (உங்களுக்கு மட்டுமே தெரியும்)</h3>
            <p className="text-xs text-yellow-800/80 mt-0.5">
              This draft is private and will not appear on the site. Click &quot;Submit&quot; below to send it for admin review. (வரைவு உங்களுக்கு மட்டும் தெரியும். கீழே உள்ள &quot;சமர்ப்பி&quot; பொத்தானை அழுத்தி நிர்வாக மதிப்பாய்வுக்கு அனுப்பவும்.)
            </p>
          </div>
        )}
        {draftMessage && (
          <div className="mb-6 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800" role="status">
            {draftMessage}
          </div>
        )}
        {editingObituary && editingObituary.status !== 'DRAFT' && (
          <div className="mb-6 rounded-xl border border-blue-200 bg-blue-50/60 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-blue-900">Editing Obituary (இரங்கலைத் திருத்துகிறது)</h3>
              <p className="text-xs text-blue-800/70 mt-0.5">
                Status: {editingObituary.status} — click Update below to resubmit; edits go back for admin review. (நிலை: திருத்தங்களைப் புதுப்பிக்க கீழே உள்ள Update ஐ அழுத்தவும்; மாற்றங்கள் மீண்டும் நிர்வாக மதிப்பாய்வுக்கு செல்லும்.)
              </p>
            </div>
            <Link href="/profile" className="text-xs text-blue-700 underline shrink-0">Cancel edit (ரத்துசெய் / திருத்தத்தை ரத்து செய்)</Link>
          </div>
        )}
        {editLoading && (
          <div className="mb-6 rounded-xl border border-foreground/10 bg-foreground/5 p-4 text-sm text-foreground/60">
            Loading obituary details... (இரங்கல் விவரங்கள் ஏற்றப்படுகின்றன...)
          </div>
        )}

        <form onSubmit={(e) => { e.preventDefault(); submitObituary('submit'); }} className="space-y-8">
          {/* SECTION 1: Deceased Photo Upload */}
          <div>
            <h2 className="text-lg font-bold text-accent-red mb-4 border-b border-yellow-200 pb-2">
              Deceased Photo (இறந்தவரின் புகைப்படம்)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Upload Zone */}
              <div
                ref={dropZoneRef}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-yellow-300 rounded-lg p-6 cursor-pointer hover:border-accent-red hover:bg-red-50/20 transition-colors text-center"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter') fileInputRef.current?.click(); }}
              >
                <svg className="w-10 h-10 text-accent-red mx-auto mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                </svg>
                <p className="text-sm text-foreground mb-1">Click to upload photo or drag & drop (புகைப்படத்தை பதிவேற்ற கிளிக் செய்யவும் அல்லது இழுத்து விடவும்)</p>
                <p className="text-xs text-foreground/50">PNG, JPG, JPEG or WEBP (Max: 5MB) (அதிகபட்சம் 5MB)</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/jpg,image/webp"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                />
              </div>

              {/* Photo Preview */}
              <div className="bg-yellow-50/50 border border-yellow-200 rounded-lg p-4 flex items-center justify-center min-h-[160px]">
                {imagePreview ? (
                  <div className="relative w-full">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={imagePreview} alt="Preview (முன்னோட்டம்)" className="w-full h-auto rounded-lg" />
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleFileChange(null); }}
                      className="absolute top-2 right-2 bg-red-500 text-white p-1 rounded-full hover:bg-red-600 transition-colors"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                ) : (
                  <div className="text-center">
                    <svg className="w-12 h-12 text-foreground/30 mx-auto mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                    </svg>
                    <p className="text-sm text-foreground/50">No image selected (படம் தேர்ந்தெடுக்கப்படவில்லை)</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* SECTION 2: Personal Details */}
          <div>
            <h2 className="text-lg font-bold text-accent-red mb-4 border-b border-yellow-200 pb-2">
              Personal Details (தனிப்பட்ட விவரங்கள்)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="firstName" className="block text-sm font-medium mb-1">
                  First Name (பெயர்) <span className="text-red-500">*</span>
                </label>
                <input
                  id="firstName"
                  type="text"
                  value={formData.firstName}
                  onChange={(e) => handleInputChange('firstName', e.target.value)}
                  required
                  placeholder="First name (முதல் பெயர்)"
                  className={`w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red ${fieldErrors.firstName ? 'border-red-500' : ''}`}
                  aria-invalid={!!fieldErrors.firstName}
                  aria-describedby={fieldErrors.firstName ? 'firstName-error' : undefined}
                />
                {fieldErrors.firstName && (
                  <p id="firstName-error" className="text-xs text-red-500 mt-1">{fieldErrors.firstName}</p>
                )}
              </div>
              <div>
                <label htmlFor="middleName" className="block text-sm font-medium mb-1">Middle Name (இடைப் பெயர்)</label>
                <input
                  id="middleName"
                  type="text"
                  value={formData.middleName}
                  onChange={(e) => handleInputChange('middleName', e.target.value)}
                  placeholder="Middle name (இடைப் பெயர்)"
                  className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red"
                />
              </div>
              <div>
                <label htmlFor="surname" className="block text-sm font-medium mb-1">Surname (குடும்பப் பெயர்)</label>
                <input
                  id="surname"
                  type="text"
                  value={formData.surname}
                  onChange={(e) => handleInputChange('surname', e.target.value)}
                  placeholder="Surname (குடும்பப் பெயர்)"
                  className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red"
                />
              </div>
              <div>
                <label htmlFor="otherNames" className="block text-sm font-medium mb-1">Any Other Names / Known As (மற்ற பெயர்கள் / அழைக்கப்படும் பெயர்)</label>
                <input
                  id="otherNames"
                  type="text"
                  value={formData.otherNames}
                  onChange={(e) => handleInputChange('otherNames', e.target.value)}
                  placeholder="Other names (மற்ற பெயர்கள்)"
                  className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red"
                />
              </div>
              <div>
                <label htmlFor="dateOfBirth" className="block text-sm font-medium mb-1">Date of Birth (பிறந்த தேதி)</label>
                <input
                  id="dateOfBirth"
                  type="date"
                  max={latestDateOfBirth}
                  value={formData.dateOfBirth}
                  onChange={(e) => handleDateOfBirthChange(e.target.value)}
                  placeholder="dd/mm/yyyy"
                  className={`w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red ${fieldErrors.dateOfBirth ? 'border-red-500' : ''}`}
                  aria-invalid={!!fieldErrors.dateOfBirth}
                  aria-describedby={fieldErrors.dateOfBirth ? 'dateOfBirth-error' : undefined}
                />
                {fieldErrors.dateOfBirth && (
                  <p id="dateOfBirth-error" className="text-xs text-red-500 mt-1">{fieldErrors.dateOfBirth}</p>
                )}
              </div>
              <div>
                <label htmlFor="dateOfDeath" className="block text-sm font-medium mb-1">
                  Date of Death (இறந்த தேதி) <span className="text-red-500">*</span>
                </label>
                <input
                  id="dateOfDeath"
                  type="date"
                  max={latestDateOfDeath}
                  value={formData.dateOfDeath}
                  onChange={(e) => handleDateOfDeathChange(e.target.value)}
                  required
                  placeholder="dd/mm/yyyy"
                  className={`w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red ${fieldErrors.dateOfDeath ? 'border-red-500' : ''}`}
                  aria-invalid={!!fieldErrors.dateOfDeath}
                  aria-describedby={fieldErrors.dateOfDeath ? 'dateOfDeath-error' : undefined}
                />
                {fieldErrors.dateOfDeath && (
                  <p id="dateOfDeath-error" className="text-xs text-red-500 mt-1">{fieldErrors.dateOfDeath}</p>
                )}
              </div>
              <div className="md:col-span-2">
                <label htmlFor="placeOfBirth" className="block text-sm font-medium mb-1">Place / Address of Birth (பிறந்த இடம் / முகவரி)</label>
                <input
                  id="placeOfBirth"
                  type="text"
                  value={formData.placeOfBirth}
                  onChange={(e) => handleInputChange('placeOfBirth', e.target.value)}
                  placeholder="Place of birth (பிறந்த இடம்)"
                  className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red"
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="lastResidentialAddress" className="block text-sm font-medium mb-1">Last Residential Address (கடைசி குடியிருப்பு முகவரி)</label>
                <textarea
                  id="lastResidentialAddress"
                  value={formData.lastResidentialAddress}
                  onChange={(e) => handleInputChange('lastResidentialAddress', e.target.value)}
                  rows={3}
                  placeholder="Last residential address (கடைசி குடியிருப்பு முகவரி)"
                  className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red resize-y"
                />
              </div>
            </div>
          </div>

          {/* SECTION 3: Parents */}
          <div>
            <h2 className="text-lg font-bold text-accent-red mb-4 border-b border-yellow-200 pb-2">
              Parents (பெற்றோர்)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FamilyMembersInput
                id="fatherName"
                label="Father's Name (தந்தையின் பெயர்)"
                value={formData.fatherName}
                onChange={(v) => handleFamilyChange('fatherName', v)}
                placeholder="Father's name (தந்தையின் பெயர்)"
              />
              <FamilyMembersInput
                id="motherName"
                label="Mother's Name (தாயின் பெயர்)"
                value={formData.motherName}
                onChange={(v) => handleFamilyChange('motherName', v)}
                placeholder="Mother's name (தாயின் பெயர்)"
              />
            </div>
          </div>

          {/* SECTION 4: Marital & Family Details */}
          <div>
            <h2 className="text-lg font-bold text-accent-red mb-4 border-b border-yellow-200 pb-2">
              Marital & Family (திருமண & குடும்ப விவரங்கள்)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="maritalStatus" className="block text-sm font-medium mb-1">Marital Status (திருமண நிலை)</label>
                <select
                  id="maritalStatus"
                  value={formData.maritalStatus}
                  onChange={(e) => handleInputChange('maritalStatus', e.target.value)}
                  className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red"
                >
                  <option value="">Select status (நிலை தேர்ந்தெடுக்கவும்)</option>
                  <option value="single">Single (திருமணமாகாதவர்)</option>
                  <option value="married">Married (திருமணமானவர்)</option>
                  <option value="widowed">Widowed (விதவை)</option>
                  <option value="divorced">Divorced (விவாகரத்து)</option>
                </select>
              </div>
              <div>
                <FamilyMembersInput
                  id="spouseName"
                  label="Spouse's Name (மனைவி / கணவர் பெயர்)"
                  value={formData.spouseName}
                  onChange={(v) => handleFamilyChange('spouseName', v)}
                  placeholder="Spouse's name (மனைவி / கணவர் பெயர்)"
                />
              </div>
              <div className="md:col-span-2">
                <FamilyMembersInput
                  id="brothersNames"
                  label="Brother(s) Names (சகோதரர் பெயர்கள்)"
                  value={formData.brothersNames}
                  onChange={(v) => handleFamilyChange('brothersNames', v)}
                  placeholder="Brothers' names (சகோதரர் பெயர்கள்)"
                />
              </div>
              <div className="md:col-span-2">
                <FamilyMembersInput
                  id="sistersNames"
                  label="Sister(s) Names (சகோதரி பெயர்கள்)"
                  value={formData.sistersNames}
                  onChange={(v) => handleFamilyChange('sistersNames', v)}
                  placeholder="Sisters' names (சகோதரி பெயர்கள்)"
                />
              </div>
              <FamilyMembersInput
                id="fatherInLawName"
                label="Father-in-Law's Name (மூத்தோர் பெயர்)"
                value={formData.fatherInLawName}
                onChange={(v) => handleFamilyChange('fatherInLawName', v)}
                placeholder="Father-in-law's name (மூத்தோர் பெயர்)"
              />
              <FamilyMembersInput
                id="motherInLawName"
                label="Mother-in-Law's Name (மூத்தோ பெயர்)"
                value={formData.motherInLawName}
                onChange={(v) => handleFamilyChange('motherInLawName', v)}
                placeholder="Mother-in-law's name (மூத்தோ பெயர்)"
              />
            </div>
          </div>

          {/* SECTION 5: Children */}
          <div>
            <h2 className="text-lg font-bold text-accent-red mb-4 border-b border-yellow-200 pb-2">
              Children (குழந்தைகள்)
            </h2>
            <div className="space-y-4">
              <FamilyMembersInput
                id="sonsNames"
                label="Son(s) Names (மகன் பெயர்கள்)"
                value={formData.sonsNames}
                onChange={(v) => handleFamilyChange('sonsNames', v)}
                placeholder="Sons' names (மகன் பெயர்கள்)"
              />
              <FamilyMembersInput
                id="daughtersNames"
                label="Daughter(s) Names (மகள் பெயர்கள்)"
                value={formData.daughtersNames}
                onChange={(v) => handleFamilyChange('daughtersNames', v)}
                placeholder="Daughters' names (மகள் பெயர்கள்)"
              />
              <FamilyMembersInput
                id="sonsInLawNames"
                label="Son(s)-in-Law Names (மருமகன் பெயர்கள்)"
                value={formData.sonsInLawNames}
                onChange={(v) => handleFamilyChange('sonsInLawNames', v)}
                placeholder="Sons-in-law names (மருமகன் பெயர்கள்)"
              />
              <FamilyMembersInput
                id="daughtersInLawNames"
                label="Daughter(s)-in-Law Names (மருமகள் / மருமகன் பெயர்கள்)"
                value={formData.daughtersInLawNames}
                onChange={(v) => handleFamilyChange('daughtersInLawNames', v)}
                placeholder="Daughters-in-law names (மருமகள் பெயர்கள்)"
              />
              <FamilyMembersInput
                id="grandchildrenNames"
                label="Grandchildren's Names (பேரன் / பேத்தி பெயர்கள்)"
                value={formData.grandchildrenNames}
                onChange={(v) => handleFamilyChange('grandchildrenNames', v)}
                placeholder="Grandchildren's names (பேரன் / பேத்தி பெயர்கள்)"
              />
            </div>
          </div>

          {/* SECTION 6: Life & Background */}
          <div>
            <h2 className="text-lg font-bold text-accent-red mb-4 border-b border-yellow-200 pb-2">
              Life & Background (வாழ்க்கை & பின்னணி)
            </h2>
            <div className="space-y-4">
              <div>
                <label htmlFor="occupations" className="block text-sm font-medium mb-1">Occupation(s) (தொழில் / தொழில்கள்)</label>
                <textarea
                  id="occupations"
                  value={formData.occupations}
                  onChange={(e) => handleInputChange('occupations', e.target.value)}
                  rows={2}
                  placeholder="Occupations (தொழில்கள்)"
                  className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red resize-y"
                />
              </div>
              <div>
                <label htmlFor="hobbiesInterests" className="block text-sm font-medium mb-1">Hobbies / Interests (பொழுதுபோக்குகள் / ஆர்வங்கள்)</label>
                <textarea
                  id="hobbiesInterests"
                  value={formData.hobbiesInterests}
                  onChange={(e) => handleInputChange('hobbiesInterests', e.target.value)}
                  rows={2}
                  placeholder="Hobbies and interests (பொழுதுபோக்குகள் / ஆர்வங்கள்)"
                  className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red resize-y"
                />
              </div>
              <div>
                <label htmlFor="communityActivities" className="block text-sm font-medium mb-1">Community, Religious, Social Activities (சமூக / மத / பிற நடவடிக்கைகள்)</label>
                <textarea
                  id="communityActivities"
                  value={formData.communityActivities}
                  onChange={(e) => handleInputChange('communityActivities', e.target.value)}
                  rows={2}
                  placeholder="Community activities (சமூக நடவடிக்கைகள்)"
                  className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red resize-y"
                />
              </div>
              <div>
                <label htmlFor="otherDetails" className="block text-sm font-medium mb-1">Any Other Important Details (மற்ற முக்கிய விவரங்கள்)</label>
                <textarea
                  id="otherDetails"
                  value={formData.otherDetails}
                  onChange={(e) => handleInputChange('otherDetails', e.target.value)}
                  rows={2}
                  placeholder="Other important details (மற்ற விவரங்கள்)"
                  className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red resize-y"
                />
              </div>
            </div>
          </div>

          {/* SECTION 7: Short Life Story */}
          <div>
            <h2 className="text-lg font-bold text-accent-red mb-4 border-b border-yellow-200 pb-2">
              Short Life Story (சுருக்கமான வாழ்க்கைக் கதை)
            </h2>
            <div>
              <label htmlFor="lifeStory" className="block text-sm font-medium mb-1">Life Story (வாழ்க்கைக் கதை)</label>
              <textarea
                id="lifeStory"
                value={formData.lifeStory}
                onChange={(e) => handleInputChange('lifeStory', e.target.value)}
                rows={8}
                placeholder="Briefly describe the person's life, experiences, and contributions to family or community. (வாழ்க்கை, அனுபவங்கள், குடும்ப / சமூக பங்களிப்புகளைச் சுருக்கமாக விவரிக்கவும்.)"
                className="w-full border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-accent-red/30 focus:border-accent-red resize-y min-h-[220px]"
              />
            </div>
          </div>

          {/* Buttons */}
          <div className="flex flex-col sm:flex-row gap-4 pt-4">
            <button
              type="button"
              onClick={handleClear}
              disabled={submitting}
              className="px-6 py-3 border-2 border-accent-red text-accent-red rounded-lg text-sm font-bold hover:bg-accent-red/5 disabled:opacity-50 transition-colors"
            >
              Clear Form (படிவத்தை அழி)
            </button>
            <button
              type="button"
              onClick={() => submitObituary('draft')}
              disabled={submitting || authLoading}
              className="px-6 py-3 border-2 border-yellow-500 text-yellow-700 rounded-lg text-sm font-bold hover:bg-yellow-50 disabled:opacity-50 transition-colors"
            >
              {submitting ? 'Saving... (சேமிக்கிறது)' : editingObituary?.status === 'DRAFT' ? 'Update Draft (வரைவைப் புதுப்பி)' : 'Save as Draft (வரைவாகச் சேமி)'}
            </button>
            <button
              type="submit"
              disabled={submitting || authLoading}
              className="flex-1 px-6 py-3 bg-accent-red text-white rounded-lg text-sm font-bold hover:bg-accent-red/90 disabled:opacity-50 transition-colors"
            >
              {submitting ? 'Submitting... (சமர்ப்பிக்கிறது)' : editingObituary?.status === 'DRAFT' ? 'Submit Draft for Review (வரைவை மதிப்பாய்வுக்கு அனுப்பு)' : editingObituary ? 'Update & Resubmit (புதுப்பித்து மீண்டும் சமர்ப்பி)' : 'Submit Obituary (இரங்கலைச் சமர்ப்பி)'}
            </button>
          </div>
        </form>
      </div>
      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      <ConfirmDialog
        isOpen={confirmClear}
        title="Start a new entry? (புதிய பதிவு தொடங்கவா?)"
        message="The form will be cleared for a new entry. Your saved draft or submitted obituary is not affected. (படிவம் காலியாகும். சேமித்த வரைவு / சமர்ப்பித்த இரங்கல் பாதிக்கப்படாது)"
        confirmLabel="Clear (அழி)"
        danger
        onConfirm={doClear}
        onCancel={() => setConfirmClear(false)}
      />
    </main>
  );
}

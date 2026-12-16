'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import TributePosterMaker, { type PosterPostPayload } from '@/components/tribute-poster/TributePosterMaker';
import type { PosterValuesInit, PosterPhotoView } from '@/components/tribute-poster/layout';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

interface ObituaryPosterModalProps {
  /** Field values to start from (read once when the modal mounts). */
  initialValues?: PosterValuesInit;
  /** Saved photo position to restore (original-photo pixels). */
  initialView?: PosterPhotoView | null;
  /** Newly uploaded obituary photo — preferred source for the poster frame. */
  photoFile?: File | null;
  /** Existing obituary id — its stored photo is fetched with the CMS token. */
  storedImageObituaryId?: string;
  /**
   * External image URL used when there is no stored photo (or it fails to
   * load). Needs CORS headers or the canvas export will be blocked.
   */
  photoUrlFallback?: string;
  /**
   * Obituary id whose stored poster-designer photo should be loaded first
   * (posterData.photo === 'custom'). Requires the staff token.
   */
  posterPhotoObituaryId?: string;
  onDone: (payload: PosterPostPayload) => void;
  onClose: () => void;
}

/**
 * Full-screen tribute poster designer opened from the obituary wizard.
 * The canvas only runs in the browser; all rendering stays client-side.
 */
export default function ObituaryPosterModal({
  initialValues,
  initialView,
  photoFile,
  storedImageObituaryId,
  photoUrlFallback,
  posterPhotoObituaryId,
  onDone,
  onClose,
}: ObituaryPosterModalProps) {
  const { token } = useAuth();
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState('');

  // Resolve the photo for the poster frame: a fresh upload wins; otherwise the
  // obituary's stored (encrypted) photo is fetched with the staff token and
  // shown through a blob URL so the canvas stays untainted.
  useEffect(() => {
    if (photoFile) {
      const url = URL.createObjectURL(photoFile);
      setPhotoUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    let objectUrl: string | null = null;
    let cancelled = false;
    const fetchBlobUrl = async (url: string) => {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`photo fetch failed: ${res.status}`);
      return URL.createObjectURL(await res.blob());
    };
    (async () => {
      try {
        // 1. Photo uploaded inside the designer on a previous save.
        if (posterPhotoObituaryId) {
          try {
            objectUrl = await fetchBlobUrl(`${API_URL}/obituaries/${posterPhotoObituaryId}/poster-photo`);
          } catch { /* fall through to the obituary photo */ }
        }
        // 2. The obituary's own stored photo.
        if (!objectUrl && storedImageObituaryId) {
          try {
            objectUrl = await fetchBlobUrl(`${API_URL}/obituaries/${storedImageObituaryId}/image`);
          } catch { /* fall through to the external URL */ }
        }
        if (cancelled) return;
        // 3. External image URL — the maker loads it with CORS; if the host
        //    does not allow it the designer's own file input still works.
        if (!objectUrl && photoUrlFallback) {
          setPhotoUrl(photoUrlFallback);
          return;
        }
        if (!objectUrl) throw new Error('no photo source');
        setPhotoUrl(objectUrl);
      } catch {
        if (!cancelled) setPhotoError('The obituary photo could not be loaded — pick a photo below instead.');
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoFile, storedImageObituaryId, photoUrlFallback, posterPhotoObituaryId, token]);

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-black/60 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tribute poster designer"
      onClick={onClose}
    >
      <div
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="text-base font-semibold">Tribute poster (கண்ணீர் அஞ்சலி)</h2>
            <p className="text-xs text-gray-500">Design the poster — it is saved with the obituary.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded text-2xl text-gray-400 hover:bg-gray-100 hover:text-gray-600"
            aria-label="Close poster designer"
          >
            ×
          </button>
        </div>
        {photoError && <p role="alert" className="border-b bg-amber-50 px-4 py-2 text-xs text-amber-800">{photoError}</p>}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <TributePosterMaker
            initialValues={initialValues}
            initialView={initialView}
            photoUrl={photoUrl}
            postLabel="Use this poster"
            showNewPoster={false}
            onPost={onDone}
          />
        </div>
      </div>
    </div>
  );
}

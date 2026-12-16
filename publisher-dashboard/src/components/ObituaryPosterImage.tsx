'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import ObituaryImage from '@/components/ObituaryImage';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

interface ObituaryPosterImageProps {
  /** Obituary id — the poster is fetched via the authenticated endpoint. */
  obituaryId: string;
  /** External image URL — last-resort fallback rendered directly. */
  imageUrl?: string | null;
  alt: string;
  className?: string;
}

/**
 * Thumbnail for the tribute poster. The rendered poster is stored encrypted
 * and served by GET /api/obituaries/:id/poster (public only for APPROVED
 * obituaries), so non-public rows need the CMS Bearer token — fetched here and
 * shown via an object URL. Falls back to the obituary photo, then imageUrl.
 */
export default function ObituaryPosterImage({ obituaryId, imageUrl, alt, className }: ObituaryPosterImageProps) {
  const { token } = useAuth();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!token) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/obituaries/${obituaryId}/poster`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`poster fetch failed: ${res.status}`);
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        if (!cancelled) setSrc(objectUrl);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [obituaryId, token]);

  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} className={className} />;
  }
  if (failed) {
    // Poster image missing/unreadable — show the regular photo instead.
    return <ObituaryImage obituaryId={obituaryId} imageUrl={imageUrl} alt={alt} className={className} />;
  }
  return null;
}

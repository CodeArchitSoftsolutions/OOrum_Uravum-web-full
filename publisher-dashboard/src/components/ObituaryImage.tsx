'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

interface ObituaryImageProps {
  /** Obituary id — used to fetch the encrypted photo via the authenticated endpoint. */
  obituaryId: string;
  /** External image URL — rendered directly without auth. */
  imageUrl?: string | null;
  alt: string;
  className?: string;
  onError?: () => void;
}

/**
 * Renders an obituary photo. Photos uploaded through the public form are stored
 * encrypted and served by GET /api/obituaries/:id/image, which requires a CMS
 * Bearer token for non-public statuses — a plain <img> cannot send that header,
 * so the bytes are fetched with auth and shown via an object URL.
 */
export default function ObituaryImage({ obituaryId, imageUrl, alt, className, onError }: ObituaryImageProps) {
  const { token } = useAuth();
  const [src, setSrc] = useState<string | null>(imageUrl || null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (imageUrl) {
      setSrc(imageUrl);
      return;
    }
    if (!token) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/obituaries/${obituaryId}/image`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`image fetch failed: ${res.status}`);
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        if (!cancelled) setSrc(objectUrl);
      } catch {
        if (!cancelled) {
          setFailed(true);
          onError?.();
        }
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obituaryId, imageUrl, token]);

  const handleError = () => {
    setFailed(true);
    onError?.();
  };

  if (failed || !src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} onError={handleError} />;
}

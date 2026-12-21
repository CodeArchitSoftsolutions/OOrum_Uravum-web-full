'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import type { Advertisement } from '@/services/api';
import { adDescriptionHtml } from '@/lib/adHtml';

export function isExternalAdUrl(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

interface Props {
  ad: Advertisement;
  onClose: () => void;
}

/** Full-detail popup for an advertisement — shown when a card is clicked. */
export default function AdDetailModal({ ad, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  const external = ad.linkUrl ? isExternalAdUrl(ad.linkUrl) : false;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Advertisement: ${ad.title}`}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b px-5 py-3.5">
          <span className="rounded-full bg-accent-red/10 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-widest text-accent-red">
            Sponsored (விளம்பரம்)
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close advertisement (விளம்பரத்தை மூடு)"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto">
          {ad.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={ad.imageUrl}
              alt={ad.title}
              style={ad.cropPosition ? { objectPosition: ad.cropPosition } : undefined}
              className="mx-auto block max-h-[60vh] w-auto max-w-full bg-gray-100 object-contain"
            />
          )}
          <div className="p-5">
            {(ad.badge || ad.metaText) && (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {ad.badge && (
                  <span className="rounded-full bg-accent-red px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white">
                    {ad.badge}
                  </span>
                )}
                {ad.metaText && <span className="text-xs font-medium text-gray-500">{ad.metaText}</span>}
              </div>
            )}
            <h2 className="text-xl font-extrabold leading-snug text-primary-dark">{ad.title}</h2>
            {ad.description && (
              <div
                className="prose prose-sm mt-3 max-w-none text-gray-700"
                // Sanitized server-side on save (sanitizeHtml in the ads route)
                dangerouslySetInnerHTML={{ __html: adDescriptionHtml(ad.description) }}
              />
            )}
          </div>
        </div>

        {/* Footer CTA */}
        {ad.linkUrl && (
          <div className="shrink-0 border-t bg-gray-50 px-5 py-4">
            {external ? (
              <a
                href={ad.linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent-red px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-accent-red/85"
              >
                {ad.linkLabel || 'Learn More'}
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14 5h5m0 0v5m0-5L10 14" />
                </svg>
              </a>
            ) : (
              <Link
                href={ad.linkUrl}
                onClick={onClose}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent-red px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-accent-red/85"
              >
                {ad.linkLabel || 'Learn More'}
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

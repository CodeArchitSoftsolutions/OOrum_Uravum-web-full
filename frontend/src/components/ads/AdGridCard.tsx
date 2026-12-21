'use client';

import { useState } from 'react';
import type { Advertisement } from '@/services/api';
import { AdIcon } from '@/components/ui/AdIcon';
import AdDetailModal from './AdDetailModal';

/**
 * Advertisement tile for the category grid — shows only the creative
 * (full picture, uncropped) with a "Sponsored" tag. Hovering or focusing
 * reveals a "Learn More" button; clicking opens the full-detail popup.
 */
export default function AdGridCard({ ad }: { ad: Advertisement }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`View advertisement: ${ad.title} (விளம்பரத்தைப் பார்க்கவும்)`}
        className="group relative block h-full w-full overflow-hidden rounded-2xl border border-foreground/10 bg-gray-50 text-left shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-accent-red/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-red"
      >
        {ad.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={ad.imageUrl}
            alt={ad.title}
            loading="lazy"
            className="absolute inset-0 h-full w-full object-contain"
          />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center bg-gray-100">
            <AdIcon name={ad.icon || 'megaphone'} className="h-12 w-12 text-accent-red/30" />
          </span>
        )}

        <span className="absolute left-2.5 top-2.5 rounded-full bg-accent-red px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
          Sponsored
        </span>
        {ad.badge && (
          <span className="absolute right-2.5 top-2.5 max-w-[70%] truncate rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
            {ad.badge}
          </span>
        )}

        {/* Hover/focus reveal — same flow as the Advertising panel cards */}
        <span
          className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
          aria-hidden="true"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-red px-5 py-2.5 text-sm font-bold text-white shadow-lg">
            {ad.linkLabel || 'Learn More'}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden="true" className="h-3.5 w-3.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6 6 6-6 6" />
            </svg>
          </span>
        </span>
      </button>

      {open && <AdDetailModal ad={ad} onClose={() => setOpen(false)} />}
    </>
  );
}

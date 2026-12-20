'use client';

import { useState } from 'react';
import type { Advertisement } from '@/services/api';
import { AdIcon } from '@/components/ui/AdIcon';
import { stripHtml } from '@/lib/seo';
import AdDetailModal from './AdDetailModal';

/**
 * Advertisement tile styled to match the category cards — used for ads beyond
 * the three shown in the homepage Advertising panel. Clicking opens the
 * full-detail popup with the advertiser's link.
 */
export default function AdGridCard({ ad }: { ad: Advertisement }) {
  const [open, setOpen] = useState(false);
  const excerpt = ad.description ? stripHtml(ad.description) : '';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`View advertisement: ${ad.title} (விளம்பரத்தைப் பார்க்கவும்)`}
        className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-foreground/10 bg-card-bg text-left shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-accent-red/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-red"
      >
        <div className="relative h-40 w-full shrink-0 overflow-hidden bg-gray-100 sm:h-48">
          {ad.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={ad.imageUrl}
              alt={ad.title}
              loading="lazy"
              style={ad.cropPosition ? { objectPosition: ad.cropPosition } : undefined}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center bg-gray-50">
              <AdIcon name={ad.icon || 'megaphone'} className="h-10 w-10 text-accent-red/40" />
            </span>
          )}
          <span className="absolute left-2.5 top-2.5 max-w-[85%] truncate rounded-full bg-accent-red px-3 py-1 text-[11px] font-bold text-white">
            Sponsored
          </span>
          {ad.badge && (
            <span className="absolute bottom-2.5 left-2.5 max-w-[85%] truncate rounded-full bg-black/60 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
              {ad.badge}
            </span>
          )}
        </div>

        <div className="flex flex-1 flex-col p-4">
          <span className="line-clamp-2 min-h-[3rem] text-[15px] font-bold leading-snug transition-colors group-hover:text-accent-red">
            {ad.title}
          </span>
          {excerpt && (
            <p className="mt-1.5 line-clamp-2 min-h-[2.75rem] text-xs leading-relaxed text-foreground/50">
              {excerpt}
            </p>
          )}
          <span className="mt-auto flex items-center gap-1.5 pt-2.5 text-[11px] font-bold text-accent-red">
            {ad.linkLabel || 'Learn More'}
            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </span>
        </div>
      </button>

      {open && <AdDetailModal ad={ad} onClose={() => setOpen(false)} />}
    </>
  );
}

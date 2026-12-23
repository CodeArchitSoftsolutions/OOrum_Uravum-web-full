'use client';

import type { Advertisement } from '@/services/api';
import AdModal from '@/components/ads/AdModal';
import { AdIcon } from '@/components/ui/AdIcon';

function ArrowGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      aria-hidden="true"
      className="h-3.5 w-3.5"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6 6 6-6 6" />
    </svg>
  );
}

/**
 * Wide banner-style ad card: the creative fills a short landscape frame,
 * "Sponsored" stays top-left, and hover/focus reveals the CTA — same
 * interaction model as the sidebar poster cards. Clicking opens the
 * shared AdDetailModal popup via AdModal.
 */
function BannerCard({ ad }: { ad: Advertisement }) {
  const hasImage = Boolean(ad.imageUrl);

  return (
    <div className="group relative h-full w-full overflow-hidden rounded-2xl border border-accent-red/20 bg-primary-dark shadow-sm transition-shadow hover:shadow-md">
      {hasImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={ad.imageUrl as string}
          alt={ad.title}
          loading="lazy"
          style={ad.cropPosition ? { objectPosition: ad.cropPosition } : undefined}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center bg-primary-dark">
          <AdIcon name={ad.icon || 'megaphone'} className="h-10 w-10 text-white/25" />
        </span>
      )}

      <span className="absolute left-3 top-3 rounded-full bg-accent-red px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white">
        Sponsored
      </span>
      {ad.badge && (
        <span className="absolute right-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/90 backdrop-blur-sm">
          {ad.badge}
        </span>
      )}

      <span
        className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100"
        aria-hidden="true"
      >
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-red px-5 py-2.5 text-sm font-bold text-white shadow-lg">
          {ad.linkLabel || 'Learn More'}
          <ArrowGlyph />
        </span>
      </span>
    </div>
  );
}

/**
 * Horizontal strip of banner ads. Renders nothing when empty so callers can
 * drop it in unconditionally. Cards share one row on wide screens and stack
 * on phones; each keeps a consistent ~3:1 landscape frame.
 */
export default function AdBannerStrip({
  ads = [],
  className = '',
}: {
  ads?: Advertisement[];
  className?: string;
}) {
  if (!ads.length) return null;

  return (
    <div className={`mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 ${className}`}>
      {ads.map((ad) => (
        <AdModal key={ad.id} ad={ad} className="block">
          <div className="aspect-[3/1] sm:aspect-[4/1]">
            <BannerCard ad={ad} />
          </div>
        </AdModal>
      ))}
    </div>
  );
}

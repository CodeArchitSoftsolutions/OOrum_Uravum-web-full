'use client';

import { useState } from 'react';
import type { Advertisement } from '@/services/api';
import AdDetailModal from './AdDetailModal';

interface Props {
  ad: Advertisement;
  /** Extra classes for the clickable wrapper (e.g. flex-1 for equal-height slots) */
  className?: string;
  children: React.ReactNode;
}

/**
 * Wraps a server-rendered ad card: clicking anywhere opens the detail popup
 * instead of navigating straight to the advertiser's link.
 */
export default function AdModal({ ad, className = '', children }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        aria-label={`View advertisement: ${ad.title} (விளம்பரத்தைப் பார்க்கவும்)`}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={`cursor-pointer text-left ${className}`}
      >
        {children}
      </div>
      {open && <AdDetailModal ad={ad} onClose={() => setOpen(false)} />}
    </>
  );
}

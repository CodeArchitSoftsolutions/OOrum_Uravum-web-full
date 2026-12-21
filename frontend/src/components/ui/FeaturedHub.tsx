'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { DEFAULT_FEATURED_HUB_TEXT, type FeaturedHubConfig } from '@/services/api';

export interface HubPost {
  id: string;
  kind: 'article' | 'video';
  title: string;
  description: string;
  href: string;
  image: string | null;
  categoryName: string;
  publishedAt: string | null;
  youtubeId?: string | null;
}

function fmtDate(d: string | null): string {
  if (!d) return '';
  return new Date(d).toLocaleDateString('ta-IN', { month: 'short', day: 'numeric' });
}

function PlayGlyph({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function ImageGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      aria-hidden="true"
      className="h-8 w-8 text-hub-card-text/30"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="m2.25 15.75 5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 012.909 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0021.75 18.75V5.25A2.25 2.25 0 0019.5 3H3.75A2.25 2.25 0 001.5 5.25v13.5A2.25 2.25 0 003.75 21z"
      />
    </svg>
  );
}

function FallbackTile({ label }: { label: string }) {
  return (
    <span className="hub-card-tile-bg flex h-full w-full flex-col items-center justify-center gap-2 px-3 text-center">
      <ImageGlyph />
      <span className="line-clamp-2 text-[11px] font-semibold text-hub-card-text/50">{label}</span>
    </span>
  );
}

function HubPostCard({ post }: { post: HubPost }) {
  const [playing, setPlaying] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);

  const isPlayable = Boolean(post.youtubeId);
  const showImage = Boolean(post.image) && !thumbFailed;

  const media = showImage ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={post.image as string}
      alt={post.title}
      loading="lazy"
      onError={() => setThumbFailed(true)}
      className="h-full w-full object-cover"
    />
  ) : (
    <FallbackTile label={post.categoryName} />
  );

  return (
    <article className="group flex h-full flex-col rounded-2xl border border-hub-card-text/10 bg-hub-card-bg p-3 shadow-sm transition-shadow hover:shadow-md sm:p-4">
      {/* aspect-video on small screens; on lg the media area flexes to fill
          whatever height the fixed-height hub panel leaves after the text. */}
      <div className="hub-card-tile-bg relative aspect-video w-full overflow-hidden rounded-xl lg:aspect-auto lg:min-h-0 lg:flex-1">
        {isPlayable && playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${post.youtubeId}?autoplay=1`}
            title={post.title}
            loading="lazy"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            className="absolute inset-0 h-full w-full border-0"
          />
        ) : isPlayable ? (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            aria-label={`Play video: ${post.title} (காணொளியை இயக்கு)`}
            className="absolute inset-0 h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-red focus-visible:ring-offset-2 focus-visible:ring-offset-hub-card-bg"
          >
            {media}
            <span className="absolute inset-0 bg-black/35 transition-colors group-hover:bg-black/50" />
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-red text-white shadow-lg transition-transform group-hover:scale-110">
                <PlayGlyph className="h-6 w-6 translate-x-0.5" />
              </span>
            </span>
          </button>
        ) : (
          <Link
            href={post.href}
            className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-red focus-visible:ring-offset-2 focus-visible:ring-offset-hub-card-bg"
          >
            {media}
            <span className="absolute inset-0 bg-black/20 transition-colors group-hover:bg-black/40" />
          </Link>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="max-w-full truncate rounded-full bg-accent-red/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-red">
          {post.categoryName}
        </span>
        {fmtDate(post.publishedAt) && (
          <span className="shrink-0 text-[10px] text-hub-card-text/40">{fmtDate(post.publishedAt)}</span>
        )}
      </div>

      <h4 className="mt-2 line-clamp-2 text-base font-bold leading-snug sm:text-lg">
        <Link
          href={post.href}
          className="text-hub-card-title transition-colors hover:text-accent-red focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-red"
        >
          {post.title}
        </Link>
      </h4>

      {post.description && (
        <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-hub-card-text/60">
          {post.description}
        </p>
      )}
    </article>
  );
}

const SHUFFLE_MS = 5000;

/* ── Two cards that rotate through the latest-post pool ────────────────────── */
function ShufflingHubCards({ posts }: { posts: HubPost[] }) {
  const [offset, setOffset] = useState(0);
  const [hoverPaused, setHoverPaused] = useState(false);

  const count = posts.length;

  // Honor prefers-reduced-motion: cards stay on the latest two posts.
  const autoPlay = useSyncExternalStore(
    useCallback((onChange) => {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }, []),
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => true,
  );

  // With 2 or fewer posts there is nothing to rotate — show them statically.
  const rotating = count > 2 && autoPlay && !hoverPaused;

  useEffect(() => {
    if (!rotating) return;
    const t = setInterval(() => setOffset((o) => o + 1), SHUFFLE_MS);
    return () => clearInterval(t);
  }, [rotating]);

  // Window of two consecutive posts, wrapping around the pool so every latest
  // post gets a turn in both card slots. `key={post.id}` remounts the card on
  // each swap, which also resets any in-progress video playback.
  const visible = count > 2
    ? [posts[offset % count], posts[(offset + 1) % count]]
    : posts.slice(0, 2);

  return (
    <div
      className={`mt-5 grid flex-1 auto-rows-[minmax(0,1fr)] gap-5 sm:grid-cols-2 ${count > 0 ? 'min-h-0' : ''}`}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocusCapture={() => setHoverPaused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setHoverPaused(false);
      }}
    >
      {visible.map((post) => (
        <div key={post.id} className="animate-fade-in-up">
          <HubPostCard post={post} />
        </div>
      ))}
    </div>
  );
}

export default function FeaturedHub({ posts = [], config }: { posts?: HubPost[]; config?: FeaturedHubConfig }) {
  const pick = (v: string | undefined, fallback: string) => (v && v.trim() ? v : fallback);
  const text = {
    badgeLabel: pick(config?.badgeLabel, DEFAULT_FEATURED_HUB_TEXT.badgeLabel),
    title: pick(config?.title, DEFAULT_FEATURED_HUB_TEXT.title),
    description: pick(config?.description, DEFAULT_FEATURED_HUB_TEXT.description),
    latestUpdateLabel: pick(config?.latestUpdateLabel, DEFAULT_FEATURED_HUB_TEXT.latestUpdateLabel),
  };
  return (
    // Padding steps down on phones: 32px of shell padding plus the inner card's
    // own padding left only ~232px of usable width inside a 360px screen.
    // Fixed height on desktop so the panel (and the Advertising panel beside
    // it, via items-stretch) is deterministic; content flexes inside it.
    <div className={`relative h-full rounded-3xl border border-hub-text/10 bg-hub-bg p-4 shadow-lg sm:p-5 lg:p-6 ${posts.length ? 'flex flex-col lg:h-[600px]' : ''}`}>
      <span className="absolute left-4 top-4 z-10 inline-flex items-center justify-center rounded-full bg-accent-red px-2.5 py-1 text-center text-[10px] font-extrabold uppercase leading-none tracking-wider text-white sm:left-5 sm:top-5">
        {text.badgeLabel}
      </span>

      <h2 className="mt-9 text-2xl font-extrabold leading-tight text-hub-title sm:mt-10 sm:text-3xl">
        {text.title}
      </h2>

      <p className="mt-3 text-sm leading-relaxed text-hub-text/70 sm:text-base">
        {text.description}
      </p>

      {posts.length > 0 && (
        <>
          <div className="my-5 h-px w-full bg-hub-text/15" aria-hidden="true" />

          <h3 className="flex items-center gap-2 whitespace-nowrap text-sm font-bold uppercase tracking-[0.18em] text-accent-red">
            <span className="h-2 w-2 rounded-full bg-accent-red" aria-hidden="true" />
            {text.latestUpdateLabel}
          </h3>

          <ShufflingHubCards posts={posts} />
        </>
      )}
    </div>
  );
}

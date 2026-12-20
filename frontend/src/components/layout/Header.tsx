'use client';

import Link from 'next/link';
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import {
  getCategories,
  getSiteSettings,
  DEFAULT_LOGO_SRC,
  resolveCategoryPath,
} from '@/services/api';
import type { Category } from '@/services/api';
import { useSiteSettingsPreview } from '@/contexts/SiteSettingsPreviewContext';
import { useUserAuth } from '@/contexts/UserAuthContext';
import AuthModal from '@/components/ui/AuthModal';
import { CategoryIcon } from '@/components/ui/CategoryIcon';

const DEFAULT_SITE_NAME = 'OORUM URAVUM';
const DEFAULT_TAGLINE   = 'ஒன்று பட்டால் உண்டு வாழ்வு';
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

interface HeaderAd {
  id: string; title: string; imageUrl: string | null;
  linkUrl: string | null; cropPosition: string | null;
}

function getCurrentDateTamil(): string {
  return new Date().toLocaleDateString('ta-IN', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });
}

/* ─── Ad Slideshow ────────────────────────────────────────────────────────── */
function HeaderAdSlideshow({ ads }: { ads: HeaderAd[] }) {
  const [current, setCurrent] = useState(0);
  const [animating, setAnimating] = useState(false);
  const count = ads.length;

  const goTo = useCallback((idx: number) => {
    if (animating) return;
    setAnimating(true);
    setTimeout(() => { setCurrent(idx); setAnimating(false); }, 280);
  }, [animating]);

  const next = useCallback(() => goTo((current + 1) % count), [current, count, goTo]);
  const prev = useCallback(() => goTo((current - 1 + count) % count), [current, count, goTo]);

  useEffect(() => {
    if (count <= 1) return;
    const t = setInterval(next, 4500);
    return () => clearInterval(t);
  }, [count, next]);

  if (!count) return null;
  const ad = ads[current];
  if (!ad.imageUrl) return null;

  const imgStyle = ad.cropPosition ? { objectPosition: ad.cropPosition } : undefined;

  return (
    <div className="relative overflow-hidden rounded-lg h-full bg-white/5 group">
      {ad.linkUrl ? (
        <a href={ad.linkUrl} target="_blank" rel="noopener noreferrer"
           className={`block w-full h-full transition-opacity duration-300 ${animating ? 'opacity-0' : 'opacity-100'}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ad.imageUrl} alt={ad.title} className="w-full h-full object-cover" style={imgStyle} />
        </a>
      ) : (
        <div className={`w-full h-full transition-opacity duration-300 ${animating ? 'opacity-0' : 'opacity-100'}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ad.imageUrl} alt={ad.title} className="w-full h-full object-cover" style={imgStyle} />
        </div>
      )}
      {count > 1 && (
        <>
          <button onClick={(e) => { e.preventDefault(); prev(); }}
            className="absolute left-1 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-black/40 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/60 z-10"
            aria-label="Previous ad (முந்தைய விளம்பரம்)">
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <button onClick={(e) => { e.preventDefault(); next(); }}
            className="absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-black/40 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/60 z-10"
            aria-label="Next ad (அடுத்த விளம்பரம்)">
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </button>
          <div className="absolute bottom-1 left-1/2 -translate-x-1/2 flex gap-1">
            {ads.map((_, i) => (
              <button key={i} onClick={() => goTo(i)}
                className={`w-1.5 h-1.5 rounded-full transition-colors ${i === current ? 'bg-white' : 'bg-white/40'}`}
                aria-label={`Ad ${i + 1} (விளம்பரம்)`} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ─── Desktop nav item with dropdown ─────────────────────────────────────────
   IMPORTANT: this menu must not sit inside any ancestor with `overflow-x-auto`
   or `overflow-y-auto`. A horizontal scroll container computes its vertical
   overflow to `auto` as well, so it clips this absolutely positioned `top-full`
   panel to the 42px nav row and the subcategories become unreachable — they
   render in the DOM but `elementFromPoint` still hits the page content behind,
   so the user sees no dropdown at all. The nav row therefore relies on
   `min-w-0` + `truncate` to stay inside the viewport instead of scrolling. ── */
function DesktopNavItem({ cat }: { cat: Category }) {
  const children = cat.children ?? [];
  const hasChildren = children.length > 0;
  const [open, setOpen] = useState(false);
  // `pinned` records that the user opened the menu from the chevron rather than
  // by hovering. Hovering already sets `open`, so without this the very next
  // click would read "already open" and close the menu again — making the
  // chevron look broken to anyone using a mouse.
  const [pinned, setPinned] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const clear = () => { if (timer.current) clearTimeout(timer.current); };
  const enter = () => { clear(); setOpen(true); };
  const leave = () => {
    clear();
    timer.current = setTimeout(() => { setOpen(false); setPinned(false); }, 160);
  };
  const toggle = () => {
    clear();
    if (open && pinned) { setOpen(false); setPinned(false); }
    else { setOpen(true); setPinned(true); }
  };
  const close = () => { clear(); setOpen(false); setPinned(false); };

  // Escape closes an open menu, so the keyboard user is never trapped in it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); clear(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const icon = <CategoryIcon iconUrl={cat.iconUrl} iconKey={cat.iconKey} className="h-3.5 w-3.5 shrink-0" mono />;

  if (!hasChildren) {
    return (
      <Link href={resolveCategoryPath(cat)}
        className="flex min-w-0 grow basis-auto items-center justify-center gap-1.5 px-3 text-[13px] font-semibold text-nav-text/85 hover:text-nav-text hover:bg-nav-text/10 transition-colors">
        {icon}
        <span className="truncate">{cat.name}</span>
      </Link>
    );
  }

  return (
    <div className="relative flex min-w-0 grow basis-auto"
      onMouseEnter={enter} onMouseLeave={leave} onFocus={enter} onBlur={leave}>
      <Link href={resolveCategoryPath(cat)}
        className="flex min-w-0 grow basis-auto items-center justify-center gap-1.5 px-3 text-[13px] font-semibold text-nav-text/85 hover:text-nav-text hover:bg-nav-text/10 transition-colors">
        {icon}
        <span className="truncate">{cat.name}</span>
      </Link>

      {/* Separate toggle so the chevron opens the subcategories without
          navigating away, which also makes them reachable by tap and keyboard. */}
      <button type="button" onClick={toggle}
        aria-expanded={open} aria-controls={`desktop-submenu-${cat.slug}`}
        aria-label={open ? `Hide subcategories of ${cat.name} (துணைப் பிரிவுகளை மறை)` : `Show subcategories of ${cat.name} (துணைப் பிரிவுகளைக் காட்டு)`}
        className="flex shrink-0 items-center px-1.5 text-nav-text/70 hover:text-nav-text transition-colors">
        <svg className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} fill="none"
          viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div id={`desktop-submenu-${cat.slug}`}
          className="absolute left-0 top-full z-50 min-w-[200px] rounded-lg bg-white py-1.5 shadow-xl ring-1 ring-black/8 animate-dropdown">
          {children.map((child) => (
            <div key={child.slug}>
              <Link href={resolveCategoryPath(child)} onClick={close}
                className="flex items-center gap-2 px-4 py-2 text-[13px] text-gray-700 hover:bg-accent-red/8 hover:text-accent-red transition-colors font-medium">
                <CategoryIcon iconUrl={child.iconUrl} iconKey={child.iconKey} className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                <span className="truncate">{child.name}</span>
              </Link>
              {(child.children ?? []).map((gc) => (
                <Link key={gc.slug} href={resolveCategoryPath(gc)} onClick={close}
                  className="flex items-center gap-2 pl-9 pr-4 py-1.5 text-[12px] text-gray-500 hover:bg-accent-red/8 hover:text-accent-red transition-colors">
                  <span className="truncate">{gc.name}</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── Mobile nav item ─────────────────────────────────────────────────────── */
function MobileNavItem({ cat, onClose }: { cat: Category; onClose: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const hasChildren = (cat.children?.length ?? 0) > 0;
  return (
    <div className="border-b border-nav-text/8">
      <div className="flex items-center">
        <Link href={resolveCategoryPath(cat)} onClick={onClose}
          className="flex flex-1 items-center gap-2 px-5 py-3 text-[13px] font-semibold text-nav-text/85 hover:text-nav-text hover:bg-nav-text/8">
          <CategoryIcon iconUrl={cat.iconUrl} iconKey={cat.iconKey} className="h-4 w-4" mono />
          {cat.name}
        </Link>
        {hasChildren && (
          <button onClick={() => setExpanded(!expanded)}
            className="px-4 py-4 text-nav-text/60 hover:text-nav-text flex items-center justify-center"
            aria-label={expanded ? `Collapse ${cat.name} (சுருக்கு)` : `Expand ${cat.name} (விரி)`}
            aria-expanded={expanded}
            aria-controls={`mobile-submenu-${cat.slug}`}>
            <svg className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </button>
        )}
      </div>
      {hasChildren && expanded && (
        <div id={`mobile-submenu-${cat.slug}`} className="bg-nav-text/5">
          {(cat.children ?? []).map((child) => (
            <div key={child.slug}>
              <Link href={resolveCategoryPath(child)} onClick={onClose}
                className="flex items-center gap-2 px-8 py-2.5 text-[12px] text-nav-text/70 hover:text-nav-text hover:bg-nav-text/10">
                <CategoryIcon iconUrl={child.iconUrl} iconKey={child.iconKey} className="h-3.5 w-3.5" mono />
                {child.name}
              </Link>
              {(child.children ?? []).map((gc) => (
                <Link key={gc.slug} href={resolveCategoryPath(gc)} onClick={onClose}
                  className="flex items-center gap-2 pl-12 pr-5 py-2 text-[11px] text-nav-text/55 hover:text-nav-text hover:bg-nav-text/10">
                  <span className="truncate">{gc.name}</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── Main Header ─────────────────────────────────────────────────────────── */
interface HeaderProps {
  initialCategories?: Category[];
  initialSiteName?: string;
  initialTagline?: string;
  initialHeaderLogo?: string;
}

export default function Header({
  initialCategories = [],
  initialSiteName,
  initialTagline,
  initialHeaderLogo,
}: HeaderProps) {
  const [menuOpen,      setMenuOpen]      = useState(false);
  const [searchOpen,    setSearchOpen]    = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [userMenuOpen,  setUserMenuOpen]  = useState(false);
  const [userMenuPos,   setUserMenuPos]   = useState<{ top: number; left: number } | null>(null);
  const userMenuDropRef = useRef<HTMLDivElement>(null);
  const [query,         setQuery]         = useState('');
  const [dateStr,       setDateStr]       = useState('');
  const [fallbackCategories, setFallbackCategories] = useState<Category[]>([]);
  const [categoriesError, setCategoriesError] = useState(false);
  const flatCategories = initialCategories.length > 0 ? initialCategories : fallbackCategories;
  // The API returns categories as a flat list whose `children` arrays only
  // carry one level — rebuild the tree from parentId links (depth-capped
  // against cycles) so grandchildren stay reachable in nav dropdowns.
  const categories = useMemo(() => {
    const byParent = new Map<string, Category[]>();
    for (const c of flatCategories) {
      if (!c.parentId) continue;
      const arr = byParent.get(c.parentId) ?? [];
      arr.push(c);
      byParent.set(c.parentId, arr);
    }
    const build = (c: Category, depth: number): Category => ({
      ...c,
      children: depth >= 10 ? [] : (byParent.get(c.id) ?? []).map((k) => build(k, depth + 1)),
    });
    return flatCategories.filter((c) => !c.parentId).map((c) => build(c, 0));
  }, [flatCategories]);
  const [siteName,      setSiteName]      = useState(initialSiteName || DEFAULT_SITE_NAME);
  const [tagline,       setTagline]       = useState(initialTagline || DEFAULT_TAGLINE);
  const [ticker,        setTicker]        = useState('');
  const [headerAds,     setHeaderAds]     = useState<HeaderAd[]>([]);
  const preview = useSiteSettingsPreview();
  const { user, logout } = useUserAuth();
  const router = useRouter();
  const userMenuRef = useRef<HTMLDivElement>(null);
  const displaySiteName = preview?.siteTitle ?? siteName;
  const displayTagline = preview?.siteTagline ?? tagline;
  const displayTicker = (preview?.headerTicker ?? ticker).trim();
  // One marquee chunk must be wider than the viewport or the -50% loop jumps.
  // Repeat the text (with separators) until it clears ~600 characters.
  const tickerChunk = useMemo(() => {
    if (!displayTicker) return '';
    const sep = '  ✦  ';
    const reps = Math.max(3, Math.ceil(600 / Math.max(1, displayTicker.length)));
    return Array.from({ length: reps }, () => displayTicker).join(sep) + sep;
  }, [displayTicker]);
  // Logo is hardcoded to the bundled palm emblem — dashboard uploads/previews are ignored.
  const displayHeaderLogo = DEFAULT_LOGO_SRC;

  useEffect(() => {
    const timer = window.setTimeout(() => setDateStr(getCurrentDateTamil()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Scroll-linked slim bar: brand rows scroll away natively; only the slim
  // mobile menubar's height is driven from scrollY inside requestAnimationFrame
  // — no React state, no flips, no transitions to retrigger.
  const slimClipRef = useRef<HTMLDivElement>(null);
  const slimInnerRef = useRef<HTMLDivElement>(null);
  const brandInnerRef = useRef<HTMLDivElement>(null);
  const heightsRef = useRef({ brand: 0, slim: 0 });
  const lastPRef = useRef(-1);

  const applyCollapse = useCallback((y: number) => {
    const { brand, slim } = heightsRef.current;
    if (!brand) return;
    // The brand rows are normal page flow — they scroll away with the document
    // natively (zero JS, zero layout animation). Only the slim mobile menubar
    // grows in as the pinned bar engages; p tracks scroll through the brand
    // block's height so the two motions line up.
    const p = Math.min(1, Math.max(0, (y - 24) / brand));
    if (Math.abs(p - lastPRef.current) < 0.0015) return;
    lastPRef.current = p;
    const sw = slimClipRef.current;
    // slim is 0 on xl+ (the bar is display:none) — skip all writes so desktop
    // scrolling does literally zero style/layout work.
    if (sw && slim) {
      sw.style.height = `${(slim * p).toFixed(1)}px`;
      sw.style.pointerEvents = p < 0.4 ? 'none' : '';
    }
  }, []);

  // Measure the natural heights after every render that could change them
  // (search bar, mobile ad, auth state, fonts) — offsetHeight reads are cheap
  // and this component only re-renders on those rare state changes.
  useLayoutEffect(() => {
    heightsRef.current.brand = brandInnerRef.current?.offsetHeight ?? 0;
    heightsRef.current.slim = slimInnerRef.current?.offsetHeight ?? 0;
    lastPRef.current = -1; // heights may have changed — force a style rewrite
    applyCollapse(Math.max(0, window.scrollY));
  });

  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = Math.max(0, window.scrollY);
        applyCollapse(y);
        if (y > 8) setUserMenuOpen(false);
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [applyCollapse]);

  useEffect(() => {
    if (initialCategories.length > 0) return;

    let active = true;
    getCategories()
      .then((loadedCategories) => {
        if (!active) return;
        setFallbackCategories(loadedCategories);
        setCategoriesError(false);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('[header] Failed to load navigation categories:', error);
        setCategoriesError(true);
      });

    return () => { active = false; };
  }, [initialCategories.length]);

  useEffect(() => {
    getSiteSettings().then((s) => {
      if (s.siteTitle)   setSiteName(s.siteTitle);
      if (s.siteTagline) setTagline(s.siteTagline);
      setTicker(s.headerTicker ?? '');
    }).catch(() => {});
    fetch(`${API_URL}/ads`)
      .then((r) => r.json())
      .then((ads: (HeaderAd & { position?: string })[]) =>
        setHeaderAds(ads.filter((a) => a.position === 'header')))
      .catch(() => {});
  }, []);

  // Close user menu on outside click — the dropdown is portaled to <body>,
  // so both the trigger wrapper and the portaled panel must be checked.
  useEffect(() => {
    function handle(e: MouseEvent) {
      const t = e.target as Node;
      if (userMenuRef.current?.contains(t)) return;
      if (userMenuDropRef.current?.contains(t)) return;
      setUserMenuOpen(false);
    }
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, []);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q) {
      router.push(`/search?q=${encodeURIComponent(q)}`);
      setQuery(''); setSearchOpen(false); setMenuOpen(false);
    }
  }

  const rootCats = categories;

  // overflow-anchor:none on the pinned bar — the slim menubar's height is
  // scroll-driven, and without this the browser's scroll anchoring compensates
  // scrollY for the resize, feeding synthetic scroll events back into the
  // animation and making the bar strobe.
  // Fragment, not a wrapping <header>: the pinned bar uses position:sticky,
  // which can only travel within its parent's box. As a direct child of <body>
  // (ThemeProvider renders a fragment) it can pin for the whole document.
  return (
    <>

      {/* Brand rows are ordinary page flow — they scroll away with the document
          natively (no JS, no layout animation, impossible to flicker). Only
          the slim menubar + nav below stay pinned. */}
      <div>
      <div ref={brandInnerRef}>

      {/* ── Row 1: top utility bar ─────────────────────────────────────────── */}
      <div className="bg-header-bg">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-1.5 text-[11px] text-header-text/55 sm:px-6 lg:px-8">
          <span className="hidden shrink-0 sm:block">{dateStr}</span>
          {displayTicker && (
            <div className="ticker-viewport min-w-0 flex-1" role="marquee" aria-label="Announcement (அறிவிப்பு)">
              <div className="ticker-track text-header-text/70">
                {[0, 1].map((copy) => (
                  <span key={copy} aria-hidden={copy === 1 || undefined} className="shrink-0">
                    {tickerChunk}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Row 2: logo + ad banner ────────────────────────────────────────── */}
      <div className="bg-header-bg border-b border-header-text/10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-3 flex items-center gap-2 sm:gap-4">
          {/* Keep the larger brand mark bounded at every breakpoint so an uploaded
              wide logo cannot push the navigation beyond the viewport. */}
          <Link href="/" className="flex min-w-0 items-center gap-3 shrink">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={displayHeaderLogo} alt={displaySiteName} width={78} height={56}
              onError={(e) => {
                if (e.currentTarget.src.endsWith(DEFAULT_LOGO_SRC)) return;
                e.currentTarget.src = DEFAULT_LOGO_SRC;
              }}
              className="h-[150px] w-auto max-w-[340px] object-contain md:h-40 md:max-w-[450px] shrink-0" />
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-base font-extrabold text-header-text tracking-wide leading-tight sm:text-xl md:text-2xl">
                {displaySiteName}
              </span>
              <span className="hidden text-[11px] text-header-text/50 tracking-wide sm:block">{displayTagline}</span>
            </div>
          </Link>

          {/* Header ad banner – desktop */}
          {headerAds.length > 0 && (
            <div className="hidden xl:block flex-1 max-w-[728px] h-[90px]">
              <HeaderAdSlideshow ads={headerAds} />
            </div>
          )}

          {/* Right controls */}
          <div className="ml-auto flex items-center gap-2 shrink-0">

            {/* Desktop user area */}
            {user ? (
              <div className="hidden md:flex items-center gap-2">
                <Link href="/submit-obituary"
                  className="flex items-center gap-1.5 bg-accent-red text-white px-3 py-2 min-h-[40px] rounded-full text-xs font-bold hover:bg-accent-red/85 transition-colors">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/obituary-icon.svg" alt="" aria-hidden="true"
                    className="h-4 w-4 shrink-0 brightness-0 invert" />
                  Submit (பதிவிடு)
                </Link>
                <div className="relative" ref={userMenuRef}>
                  <button onClick={() => {
                    if (!userMenuOpen && userMenuRef.current) {
                      const r = userMenuRef.current.getBoundingClientRect();
                      setUserMenuPos({
                        top: r.bottom + 4,
                        left: Math.max(8, Math.min(r.right - 192, window.innerWidth - 200)),
                      });
                    }
                    setUserMenuOpen(!userMenuOpen);
                  }}
                    className="flex items-center gap-2 rounded-full hover:bg-header-text/10 px-2 py-1 transition-colors">
                    <div className="w-8 h-8 rounded-full bg-accent-red flex items-center justify-center text-white text-sm font-bold">
                      {user.name.charAt(0).toUpperCase()}
                    </div>
                    <span className="text-xs text-header-text/80 max-w-[120px] truncate">{user.name}</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Below `xl` this lives inside the slide-down menu instead —
                    keeps the brand row from crowding on phones/tablets. */}
                <Link href="/submit-obituary"
                  className="hidden xl:flex items-center gap-1.5 bg-accent-red text-white px-2.5 sm:px-3 py-2 min-h-[40px] rounded-full text-[11px] sm:text-xs font-bold whitespace-nowrap hover:bg-accent-red/85 transition-colors shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/obituary-icon.svg" alt="" aria-hidden="true"
                    className="h-4 w-4 shrink-0 brightness-0 invert" />
                  Obituary (அஞ்சலி)
                </Link>
                <button onClick={() => setAuthModalOpen(true)}
                  className="hidden md:flex items-center gap-1.5 border border-header-text/20 text-header-text/80 px-3 py-2 min-h-[40px] rounded-full text-xs font-semibold hover:bg-header-text/10 transition-colors">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0" />
                  </svg>
                  Login (உள்நுழைய)
                </button>
              </>
            )}

            {/* Hamburger */}
            <button onClick={() => setMenuOpen(!menuOpen)}
              className="xl:hidden flex items-center justify-center w-11 h-11 rounded text-header-text/70 hover:text-header-text"
              aria-label={menuOpen ? 'Close menu (மெனுவை மூடு)' : 'Open menu (மெனுவைத் திற)'} aria-expanded={menuOpen}>
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                {menuOpen
                  ? <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  : <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />}
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile ad banner */}
        {headerAds.length > 0 && (
          <div className="xl:hidden border-t border-header-text/10 px-4 pb-2">
            <div className="h-[56px] rounded-lg overflow-hidden">
              <HeaderAdSlideshow ads={headerAds} />
            </div>
          </div>
        )}
      </div>
      </div>
      </div>{/* /brand rows */}

      {/* ── Pinned bar: slim menubar + search + nav + mobile menu ────────────
          This <header> is sticky AND a direct child of <body>, so it pins at
          top-0 for the entire document — sticky can't leave its parent's box,
          which is why it must not be nested inside the brand wrapper. */}
      <header className="sticky top-0 z-50 shadow-md [overflow-anchor:none]">

      {/* ── Mobile scrolled menubar ──────────────────────────────────────────
          Below `xl` the category nav is hidden and the hamburger lives in the
          brand row, so the slim bar grows in as the brand rows scroll past —
          scrollY-driven height via slimClipRef. */}
      <div ref={slimClipRef} className="overflow-hidden xl:hidden">
      <div ref={slimInnerRef}>
        <div className="bg-nav-bg border-b border-nav-text/10">
          <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2">
            <button onClick={() => setMenuOpen(!menuOpen)}
              className="flex items-center justify-center w-10 h-10 rounded text-nav-text/80 hover:text-nav-text"
              aria-label={menuOpen ? 'Close menu (மெனுவை மூடு)' : 'Open menu (மெனுவைத் திற)'} aria-expanded={menuOpen}>
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                {menuOpen
                  ? <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  : <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />}
              </svg>
            </button>
            <span className="truncate text-sm font-extrabold text-nav-text tracking-wide">
              {displaySiteName}
            </span>
          </div>
        </div>
      </div>
      </div>

      {/* ── Row 3: navigation bar ──────────────────────────────────────────── */}
      {/* Row 3 shows only from `xl`. The full category bar needs ~1200px, so it
          overflowed at both `md` (768px) and `lg` (1024px). Below `xl` the mobile
          menu button is used instead.

          This row must NOT scroll horizontally. An `overflow-x-auto` ancestor
          computes its vertical overflow to `auto` too, which clipped the
          category dropdown to the 42px row height and made every subcategory
          unreachable. Long labels now truncate (`min-w-0` + `truncate`) inside
          each item instead, which keeps the bar inside the viewport without
          clipping the menus. */}
      <nav className="bg-nav-bg hidden xl:block" aria-label="Main navigation (முதன்மை வழிசெலுத்தல்)">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex items-stretch min-h-[42px]">

            {/* Evenly distributed group — home + videos + categories */}
            <div className="min-w-0 flex-1 flex items-stretch justify-evenly px-1">
              {/* Home link with house icon */}
              <Link href="/"
                className="flex shrink-0 items-center gap-1.5 px-3 text-[13px] font-bold text-white bg-accent-red hover:bg-accent-red/85 transition-colors">
                <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M10.707 2.293a1 1 0 00-1.414 0l-7 7a1 1 0 001.414 1.414L4 10.414V17a1 1 0 001 1h2a1 1 0 001-1v-2a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 001 1h2a1 1 0 001-1v-6.586l.293.293a1 1 0 001.414-1.414l-7-7z" />
                </svg>
                Home (முகப்பு)
              </Link>
              <Link href="/videos"
                className="flex shrink-0 items-center gap-1.5 px-3 text-[13px] font-semibold text-nav-text/85 hover:text-nav-text hover:bg-nav-text/10 transition-colors">
                <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M2 6a2 2 0 012-2h6a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6zm12.553 1.106A1 1 0 0014 8v4a1 1 0 00.553.894l2 1A1 1 0 0018 13V7a1 1 0 00-1.447-.894l-2 1z" />
                </svg>
                Videos (வீடியோ)
              </Link>
              {rootCats.map((cat) => <DesktopNavItem key={cat.slug} cat={cat} />)}
              {categoriesError && categories.length === 0 && (
                <span role="status" className="self-center px-3 text-xs text-nav-text/60">
                  Failed to load categories (பிரிவுகளை ஏற்ற முடியவில்லை)
                </span>
              )}
            </div>

            {/* Right group — obituary + search */}
            <div className="flex items-stretch shrink-0">
              <Link href="/obituary"
                className="flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-semibold text-nav-text/85 hover:text-nav-text hover:bg-nav-text/10 transition-colors">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/obituary-icon.svg" alt="" aria-hidden="true"
                  className="h-4 w-4 shrink-0 brightness-0 invert" />
                Obituary (அஞ்சலி)
              </Link>
              <button
                onClick={() => setSearchOpen(!searchOpen)}
                aria-label="Search (தேடல்)"
                className="flex shrink-0 items-center justify-center w-10 text-nav-text/70 hover:text-nav-text hover:bg-nav-text/10 transition-colors">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </button>
            </div>

          </div>
        </div>
      </nav>

      {/* Expandable search bar — lives in the pinned region so it stays
          visible even after the brand rows have scrolled away. */}
      {searchOpen && (
        <div className="border-t border-nav-text/10 px-4 py-2">
          <div className="mx-auto max-w-7xl">
            <form onSubmit={handleSearch} className="flex gap-2">
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Search news... (செய்தி தேடுக...)" autoFocus
                className="flex-1 rounded-lg bg-nav-text/10 border border-nav-text/20 px-4 py-2 text-sm text-nav-text placeholder:text-nav-text/40 outline-none focus:border-accent-red/60 focus:bg-nav-text/15 transition-all" />
              <button type="submit"
                className="rounded-lg bg-accent-red px-5 py-2 text-sm font-bold text-white hover:bg-accent-red/85 transition-colors">
                Search (தேடு)
              </button>
              <button type="button" onClick={() => setSearchOpen(false)}
                className="rounded-lg border border-nav-text/20 px-3 py-2 text-sm text-nav-text/60 hover:text-nav-text hover:border-nav-text/40 transition-colors">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── Mobile slide-down menu ─────────────────────────────────────────── */}
      {menuOpen && (
        <div className="xl:hidden bg-nav-bg border-t border-nav-text/10">
          <nav aria-label="Mobile navigation (கைபேசி வழிசெலுத்தல்)">
            <Link href="/" onClick={() => setMenuOpen(false)}
              className="flex items-center gap-2 px-5 py-3 text-[13px] font-bold text-white bg-accent-red/90">
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                <path d="M10.707 2.293a1 1 0 00-1.414 0l-7 7a1 1 0 001.414 1.414L4 10.414V17a1 1 0 001 1h2a1 1 0 001-1v-2a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 001 1h2a1 1 0 001-1v-6.586l.293.293a1 1 0 001.414-1.414l-7-7z" />
              </svg>
              Home (முகப்பு)
            </Link>
            <Link href="/videos" onClick={() => setMenuOpen(false)}
              className="block px-5 py-3 text-[13px] font-semibold text-nav-text/85 hover:text-nav-text hover:bg-nav-text/8 border-b border-nav-text/8">
              Videos (வீடியோ)
            </Link>
            {rootCats.map((cat) => (
              <MobileNavItem key={cat.slug} cat={cat} onClose={() => setMenuOpen(false)} />
            ))}
            {categoriesError && categories.length === 0 && (
              <p role="status" className="px-5 py-3 text-sm text-nav-text/60">
                Failed to load categories (பிரிவுகளை ஏற்ற முடியவில்லை)
              </p>
            )}
            <Link href="/obituary" onClick={() => setMenuOpen(false)}
              className="flex items-center gap-2 px-5 py-3 text-[13px] font-semibold text-nav-text/85 hover:text-nav-text hover:bg-nav-text/8 border-b border-nav-text/8">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/obituary-icon.svg" alt="" aria-hidden="true"
                className="h-4 w-4 shrink-0 brightness-0 invert" />
              Obituary (அஞ்சலி)
            </Link>
          </nav>
          {/* Mobile search */}
          <form onSubmit={handleSearch} className="p-4">
            <div className="flex gap-2">
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Search... (தேடுக...)"
                className="flex-1 rounded-lg bg-nav-text/10 border border-nav-text/20 px-3 py-2 text-sm text-nav-text placeholder:text-nav-text/40 outline-none focus:border-accent-red/60" />
              <button type="submit"
                className="rounded-lg bg-accent-red px-4 py-2 text-sm font-bold text-white">
                Search (தேடு)
              </button>
            </div>
          </form>
          {/* Mobile auth */}
          <div className="px-4 pb-4 border-t border-nav-text/10 pt-3">
            {user ? (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-accent-red flex items-center justify-center text-white text-sm font-bold">
                    {user.name.charAt(0).toUpperCase()}
                  </div>
                  <span className="text-sm text-nav-text/80">{user.name}</span>
                </div>
                <div className="flex gap-2">
                  <Link href="/profile" onClick={() => setMenuOpen(false)}
                    className="bg-nav-text/10 text-nav-text px-3 py-1.5 rounded text-xs font-bold">
                    Profile (சுயவிவரம்)
                  </Link>
                  <Link href="/submit-obituary" onClick={() => setMenuOpen(false)}
                    className="bg-accent-red text-white px-3 py-1.5 rounded text-xs font-bold">
                    Submit (பதிவிடு)
                  </Link>
                  <button onClick={() => { logout(); setMenuOpen(false); }}
                    className="text-xs text-nav-text/60 hover:text-nav-text">
                    Logout (வெளியேறு)
                  </button>
                </div>
              </div>
            ) : (
              <button onClick={() => { setAuthModalOpen(true); setMenuOpen(false); }}
                className="w-full bg-accent-red text-white py-2.5 rounded-lg text-sm font-bold hover:bg-accent-red/85 transition-colors">
                Login / Register (உள்நுழைய / பதிவு செய்க)
              </button>
            )}
          </div>
        </div>
      )}
      </header>{/* /pinned bar */}

      {/* User menu — portaled to <body> so it can never be clipped. */}
      {user && userMenuOpen && userMenuPos && createPortal(
        <div ref={userMenuDropRef}
          className="fixed w-48 bg-white rounded-lg shadow-lg ring-1 ring-black/8 py-1 z-[70] animate-dropdown"
          style={{ top: userMenuPos.top, left: userMenuPos.left }}>
          <div className="px-3 py-2 border-b border-gray-100">
            <p className="text-sm font-semibold text-gray-900 truncate">{user.name}</p>
            <p className="text-xs text-gray-500 truncate">{user.email}</p>
          </div>
          <Link href="/profile" onClick={() => setUserMenuOpen(false)}
            className="block px-3 py-2 text-sm text-gray-700 hover:bg-gray-50">
            Profile (சுயவிவரம்)
          </Link>
          <Link href="/submit-obituary" onClick={() => setUserMenuOpen(false)}
            className="block px-3 py-2 text-sm text-gray-700 hover:bg-gray-50">
            Obituary (அஞ்சலி)
          </Link>
          <button onClick={() => { logout(); setUserMenuOpen(false); }}
            className="block w-full text-left px-3 py-2 text-sm text-red-600 hover:bg-red-50">
            Logout (வெளியேறு)
          </button>
        </div>,
        document.body,
      )}

      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </>
  );
}

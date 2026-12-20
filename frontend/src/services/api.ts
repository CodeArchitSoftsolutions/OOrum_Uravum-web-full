/**
 * API client for communicating with the Express backend.
 *
 * Uses Next.js `fetch` with cache/revalidate options for SSR/ISR support.
 * Base URL is configured via NEXT_PUBLIC_API_URL environment variable.
 */

// Server-side (SSR) uses Docker internal network; client-side uses localhost
const BASE_URL =
  typeof window === 'undefined'
    ? (process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api')
    : (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api');

// ─── Types ───────────────────────────────────────────────────────────────────

export interface Author {
  id: string;
  name: string;
  slug: string;
  profileImage?: string | null;
  bio?: string | null;
  socialLinks?: Record<string, string> | null;
  role?: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  path?: string | null;
  description?: string | null;
  iconUrl?: string | null;
  iconKey?: string | null;
  parentId?: string | null;
  parent?: Pick<Category, 'id' | 'name' | 'slug'> | null;
  children?: Category[];
  _count?: {
    articles?: number;
  };
}

export interface Tag {
  id: string;
  name: string;
  slug: string;
}

export interface Article {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string | null;
  metaTitle?: string | null;
  metaDescription?: string | null;
  metaKeywords?: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  publishedAt: string | null;
  isBreaking: boolean;
  viewCount?: number;
  showImage?: boolean;
  featuredImage: string | null;
  author: Pick<Author, 'id' | 'name' | 'slug' | 'profileImage'>;
  category: Pick<Category, 'id' | 'name' | 'slug'>;
  tags: Tag[];
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]>;
  };
}

// ─── Fetch helper ────────────────────────────────────────────────────────────

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public body: ApiError,
  ) {
    super(body.error.message);
    this.name = 'ApiRequestError';
  }
}

// Rows seeded from a local dev database can store absolute media URLs such as
// `http://localhost:4000/uploads/…`. Browsers cannot reach those, so rewrite any
// localhost/loopback backend URL found in API payloads to the public backend
// origin before it reaches a component.
const LOCAL_BACKEND_URL_RE = /(?:https?:)?\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?/gi;

function rewriteLocalBackendUrls(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(LOCAL_BACKEND_URL_RE, PUBLIC_ORIGIN);
  }
  if (Array.isArray(value)) {
    return value.map(rewriteLocalBackendUrls);
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = rewriteLocalBackendUrls(entry);
    }
    return out;
  }
  return value;
}

async function fetchApi<T>(
  path: string,
  options?: RequestInit,
  baseUrl = BASE_URL,
): Promise<T> {
  const url = `${baseUrl}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });

  if (!res.ok) {
    let body: ApiError;
    try {
      body = await res.json();
    } catch {
      body = {
        error: { code: 'UNKNOWN_ERROR', message: res.statusText },
      };
    }
    throw new ApiRequestError(res.status, body);
  }

  return rewriteLocalBackendUrls(await res.json()) as T;
}

// ─── Query param builder ─────────────────────────────────────────────────────

function toQueryString(params: Record<string, unknown>): string {
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null && v !== '',
  );
  if (entries.length === 0) return '';
  const qs = entries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return `?${qs}`;
}

// ─── Article endpoints ───────────────────────────────────────────────────────

export interface GetArticlesParams {
  page?: number;
  pageSize?: number;
  category?: string;
  tag?: string;
  author?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  isBreaking?: boolean;
  sort?: 'latest' | 'most_read';
}

export async function getArticles(
  params?: GetArticlesParams,
): Promise<PaginatedResponse<Article>> {
  const qs = params ? toQueryString(params as Record<string, unknown>) : '';
  return fetchApi<PaginatedResponse<Article>>(`/articles${qs}`, {
    next: { revalidate: 10, tags: ['articles'] },
  });
}

export async function getArticleBySlug(slug: string): Promise<Article> {
  return fetchApi<Article>(`/articles/${encodeURIComponent(slug)}`, {
    next: { revalidate: 10, tags: ['articles', `article-${slug}`] },
  });
}

export async function getBreakingArticles(): Promise<PaginatedResponse<Article>> {
  return getArticles({ isBreaking: true, status: 'PUBLISHED' });
}

export async function getRelatedArticles(slug: string): Promise<Article[]> {
  return fetchApi<Article[]>(`/articles/${encodeURIComponent(slug)}/related`, {
    next: { revalidate: 60, tags: ['articles'] },
  });
}

// ─── Category endpoints ──────────────────────────────────────────────────────

export async function getCategories(): Promise<Category[]> {
  return fetchApi<Category[]>('/categories', {
    next: { revalidate: 600, tags: ['categories'] },
  }, typeof window === 'undefined' ? undefined : '/api');
}

export interface CategoryLatestArticle {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  featuredImage: string | null;
  publishedAt: string;
}

export interface CategoryWithLatest {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  iconUrl?: string | null;
  iconKey?: string | null;
  article: CategoryLatestArticle | null;
  video: {
    id: string;
    title: string;
    slug: string;
    description: string | null;
    videoUrl: string;
    thumbnailUrl: string | null;
    publishedAt: string;
  } | null;
}

/**
 * Resolve the URL path for a category.
 * If the category has a custom path, use it; otherwise default to /category/{slug}
 */
export function resolveCategoryPath(category: Category): string {
  if (category.path && category.path.trim().length > 0) {
    // Ensure path starts with /
    const path = category.path.trim();
    return path.startsWith('/') ? path : `/${path}`;
  }
  return `/category/${category.slug}`;
}

/** Categories paired with their latest published article — powers the category card row. */
export async function getCategoriesWithLatest(rootOnly = true): Promise<CategoryWithLatest[]> {
  const qs = toQueryString({ rootOnly: rootOnly ? undefined : 'false' });
  return fetchApi<CategoryWithLatest[]>(`/categories/with-latest${qs}`, {
    next: { revalidate: 600, tags: ['categories', 'articles'] },
  });
}

// ─── Tag endpoints ───────────────────────────────────────────────────────────

export async function getTags(): Promise<Tag[]> {
  return fetchApi<Tag[]>('/tags', {
    next: { revalidate: 30, tags: ['tags'] },
  });
}

// ─── Author endpoints ────────────────────────────────────────────────────────

export async function getAuthors(): Promise<Author[]> {
  return fetchApi<Author[]>('/authors', {
    next: { revalidate: 30, tags: ['authors'] },
  });
}

export async function getAuthorBySlug(slug: string): Promise<Author> {
  return fetchApi<Author>(`/authors/${encodeURIComponent(slug)}`, {
    next: { revalidate: 30, tags: ['authors'] },
  });
}

// ─── Search endpoint ─────────────────────────────────────────────────────────

export interface SearchResult {
  id: string;
  type: 'article' | 'obituary' | 'video';
  title: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  publishedAt: string | null;
}

export async function searchSiteContent(
  query: string,
  page?: number,
  signal?: AbortSignal,
): Promise<PaginatedResponse<SearchResult>> {
  const qs = toQueryString({ q: query, page });
  return fetchApi<PaginatedResponse<SearchResult>>(`/search${qs}`, {
    next: { revalidate: 0 },
    signal,
  }, '/api');
}

// ─── Site settings endpoint ──────────────────────────────────────────────────

// Public obituary shape — the API only returns publication content and
// personal details. Family/life-story/submitter fields exist in the DB but
// are CMS/owner-only and never appear in public responses.
export interface Obituary {
  id: string;
  name: string;
  slug: string;
  content: string;
  imageUrl: string | null;
  imageMimeType: string | null;
  posterImageMimeType: string | null;
  otherNames: string | null;
  dateOfBirth: string | null;
  dateOfDeath: string | null;
  placeOfBirth: string | null;
  lastResidentialAddress: string | null;
  publishedAt: string;
  createdAt: string;
}

export function getObituaryImageUrl(
  obituary: Pick<Obituary, 'id' | 'imageUrl' | 'imageMimeType'>,
): string | null {
  if (obituary.imageMimeType) {
    return `/api/obituaries/${encodeURIComponent(obituary.id)}/image`;
  }
  return obituary.imageUrl;
}

/** URL of the CMS-generated tribute poster, or null when none was made. */
export function getObituaryPosterUrl(
  obituary: Pick<Obituary, 'id' | 'posterImageMimeType'>,
): string | null {
  return obituary.posterImageMimeType
    ? `/api/obituaries/${encodeURIComponent(obituary.id)}/poster`
    : null;
}

/** Card/listing image: the tribute poster when one exists, else the photo. */
export function getObituaryCardImageUrl(
  obituary: Pick<Obituary, 'id' | 'imageUrl' | 'imageMimeType' | 'posterImageMimeType'>,
): string | null {
  return getObituaryPosterUrl(obituary) || getObituaryImageUrl(obituary);
}

export async function getObituaries(
  params?: { page?: number; pageSize?: number },
): Promise<PaginatedResponse<Obituary>> {
  const qs = params ? toQueryString(params as Record<string, unknown>) : '';
  return fetchApi<PaginatedResponse<Obituary>>(`/obituaries${qs}`, {
    next: { revalidate: 10, tags: ['obituaries'] },
  });
}

export interface SiteSettings {
  siteTitle?: string;
  siteDescription?: string;
  siteTagline?: string;
  analyticsId?: string;
  socialLinks?: string;
  homeLayout?: string;
  heroConfig?: string;
  headerLogo?: string;
  footerLogo?: string;
  themeColors?: string;
  videoHeroConfig?: string;
  featuredHubConfig?: string;
  contactPage?: string;
  headerTicker?: string;
  adRotationSeconds?: string;
  [key: string]: string | undefined;
}

export async function getSiteSettings(): Promise<SiteSettings> {
  return fetchApi<SiteSettings>('/settings/public', {
    next: { revalidate: 30, tags: ['settings'] },
  });
}

/**
 * Public origin of the backend, used to build `<img src>` values.
 *
 * Only `NEXT_PUBLIC_API_URL` is considered, never `INTERNAL_API_URL`: an
 * `<img src>` is emitted into SSR HTML and shipped to the browser, so a Docker
 * internal hostname such as `http://backend:4000` would be embedded verbatim and
 * the browser could not resolve it.
 */
const PUBLIC_ORIGIN = (process.env.NEXT_PUBLIC_MEDIA_ORIGIN
  || (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api')
    .replace(/\/api\/?$/, ''))
  .replace(/\/+$/, '');

/**
 * Turns a stored logo path into a URL the browser can actually load.
 *
 * The publisher dashboard writes an absolute URL, but a row that was seeded or
 * edited by hand holds the backend's own relative form (`/uploads/original/…`).
 * The backend serves `/uploads` from its root, outside the `/api` prefix every
 * API URL carries, so a relative value must be resolved against the backend
 * origin — otherwise the browser requests it from this app's origin, gets a 404,
 * and the header/footer shows a broken image with no recovery.
 *
 * Returns `null` for anything unrenderable so callers fall back to the bundled
 * wordmark instead of emitting an `<img>` with a broken `src`.
 */
export function resolveAssetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const value = path.trim();
  if (!value) return null;
  // Absolute URLs were validated by the API; pass them through as-is.
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/uploads/')) return `${PUBLIC_ORIGIN}${value}`;
  // Same-origin static asset (for example the bundled `/logo.png`).
  // `//host/...` is rejected: it is protocol-relative, so it would silently
  // resolve to a third-party origin rather than this app.
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  return null;
}

/** Bundled wordmark, used whenever the site has no usable logo configured. */
export const DEFAULT_LOGO_SRC = '/palm-emblem.png';

export interface HomeLayoutSection {
  id: string;
  label: string;
  visible: boolean;
  order: number;
}

export async function getHomeLayout(): Promise<HomeLayoutSection[]> {
  const settings = await getSiteSettings();
  if (!settings.homeLayout) return [];
  try {
    const config = JSON.parse(settings.homeLayout);
    return (config.sections || []).sort((a: HomeLayoutSection, b: HomeLayoutSection) => a.order - b.order);
  } catch {
    return [];
  }
}

export interface HeroConfig {
  categorySlugs: string[];
  infoRowTitle: string;
}

export async function getHeroConfig(): Promise<HeroConfig> {
  const settings = await getSiteSettings();
  const defaults: HeroConfig = { categorySlugs: [], infoRowTitle: 'Information (தகவல் கண்ணோட்டம்)' };
  if (!settings.heroConfig) return defaults;
  try {
    return { ...defaults, ...JSON.parse(settings.heroConfig) };
  } catch {
    return defaults;
  }
}

// ─── Contact page content (CMS Settings → Contact Page) ─────────────────────

export interface ContactPageConfig {
  title: string;
  intro: string;
  email: string;
  phone: string;
  address: string;
  hours: string;
  socialHeading: string;
}

export const DEFAULT_CONTACT_PAGE: ContactPageConfig = {
  title: 'Contact Us (தொடர்பு கொள்ள)',
  intro: 'Use the information below to contact us. (எங்களைத் தொடர்புகொள்ள கீழே உள்ள தகவல்களைப் பயன்படுத்தவும்.)',
  email: 'contact@oorumuravum.today',
  phone: '',
  address: '',
  hours: '',
  socialHeading: 'Social Media (சமூக ஊடகங்கள்)',
};

export async function getContactPageConfig(): Promise<ContactPageConfig> {
  const settings = await getSiteSettings();
  const defaults = DEFAULT_CONTACT_PAGE;
  if (!settings.contactPage) return defaults;
  try {
    const parsed: unknown = JSON.parse(settings.contactPage);
    if (typeof parsed !== 'object' || parsed === null) return defaults;
    const p = parsed as Record<string, unknown>;
    const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
    return {
      title: str(p.title, defaults.title),
      intro: str(p.intro, defaults.intro),
      email: str(p.email, defaults.email),
      phone: str(p.phone, defaults.phone),
      address: str(p.address, defaults.address),
      hours: str(p.hours, defaults.hours),
      socialHeading: str(p.socialHeading, defaults.socialHeading),
    };
  } catch {
    return defaults;
  }
}

export interface ThemeColors {
  primaryDark: string;
  accentRed: string;
  background: string;
  foreground: string;
  cardBg: string;
  /** Optional per-surface overrides — absent keys fall back to the base palette via CSS vars. */
  headerBg?: string;
  headerText?: string;
  navBg?: string;
  navText?: string;
  footerBg?: string;
  footerText?: string;
  hubBg?: string;
  hubTitle?: string;
  hubText?: string;
  /** Inner article-card colors inside the hub — fall back to hub* when absent. */
  hubCardBg?: string;
  hubCardTitle?: string;
  hubCardText?: string;
}

const THEME_COLOR_KEYS = [
  'primaryDark', 'accentRed', 'background', 'foreground', 'cardBg',
  'headerBg', 'headerText', 'navBg', 'navText',
  'footerBg', 'footerText', 'hubBg', 'hubTitle', 'hubText',
  'hubCardBg', 'hubCardTitle', 'hubCardText',
] as const;

const THEME_VAR_NAMES: Record<(typeof THEME_COLOR_KEYS)[number], string> = {
  primaryDark: '--primary-dark',
  accentRed: '--accent-red',
  background: '--background',
  foreground: '--foreground',
  cardBg: '--card-bg',
  headerBg: '--header-bg',
  headerText: '--header-text',
  navBg: '--nav-bg',
  navText: '--nav-text',
  footerBg: '--footer-bg',
  footerText: '--footer-text',
  hubBg: '--hub-bg',
  hubTitle: '--hub-title',
  hubText: '--hub-text',
  hubCardBg: '--hub-card-bg',
  hubCardTitle: '--hub-card-title',
  hubCardText: '--hub-card-text',
};

const isHexColor = (color: unknown): color is string => (
  typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)
);

function isThemeColors(value: unknown): value is ThemeColors {
  if (typeof value !== 'object' || value === null) return false;
  const colors = value as Record<string, unknown>;
  return THEME_COLOR_KEYS.every((key) => {
    const v = colors[key];
    // The original five keys are required; surface overrides are optional.
    if (v === undefined) return !['primaryDark', 'accentRed', 'background', 'foreground', 'cardBg'].includes(key);
    return isHexColor(v);
  });
}

export function parseThemeColors(value: string | undefined): ThemeColors | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return isThemeColors(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Maps configured theme colors to CSS custom properties. Only keys present in
 * the payload are emitted — globals.css supplies the fallback chain, so a
 * partial themeColors JSON never produces `var(--undefined)`.
 */
export function themeCssVariables(colors: ThemeColors | null | undefined): Record<string, string> {
  if (!colors) return {};
  const vars: Record<string, string> = {};
  for (const key of THEME_COLOR_KEYS) {
    const value = colors[key];
    if (isHexColor(value)) vars[THEME_VAR_NAMES[key]] = value;
  }
  return vars;
}

export async function getThemeColors(): Promise<ThemeColors | null> {
  const settings = await getSiteSettings();
  return parseThemeColors(settings.themeColors);
}

/**
 * Resolved logo URL for the header or footer, falling back to the bundled
 * wordmark when the setting is empty, unreachable or not a renderable URL.
 */
export async function getLogo(kind: 'header' | 'footer'): Promise<string> {
  try {
    const settings = await getSiteSettings();
    const stored = kind === 'header' ? settings.headerLogo : settings.footerLogo;
    return resolveAssetUrl(stored) ?? DEFAULT_LOGO_SRC;
  } catch {
    return DEFAULT_LOGO_SRC;
  }
}

// ─── Video endpoints ─────────────────────────────────────────────────────────

export interface VideoPost {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  metaKeywords: string | null;
  videoUrl: string;
  thumbnailUrl: string | null;
  platform: string;
  active: boolean;
  order: number;
  categoryId: string | null;
  category: { id: string; name: string; slug: string } | null;
  articleCategoryId: string | null;
  articleCategory: { id: string; name: string; slug: string } | null;
  tags: { tag: Tag }[];
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface GetVideoPostsParams {
  articleCategoryId?: string;
  tagId?: string;
  categoryId?: string;
  search?: string;
}

export async function getVideoPosts(params?: GetVideoPostsParams): Promise<VideoPost[]> {
  const qs = params ? toQueryString(params as Record<string, unknown>) : '';
  return fetchApi<VideoPost[]>(`/videos${qs}`, {
    next: { revalidate: 10, tags: ['videos'] },
  });
}

export async function getVideoBySlug(slug: string): Promise<VideoPost> {
  return fetchApi<VideoPost>(`/videos/${encodeURIComponent(slug)}`, {
    next: { revalidate: 10, tags: ['videos', `video-${slug}`] },
  });
}

export async function getObituaryBySlug(slug: string): Promise<Obituary> {
  return fetchApi<Obituary>(`/obituaries/slug/${encodeURIComponent(slug)}`, {
    next: { revalidate: 10, tags: ['obituaries', `obituary-${slug}`] },
  });
}

// ─── Advertisement endpoints ─────────────────────────────────────────────────

export interface Advertisement {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  linkUrl: string | null;
  position: string;
  cropPosition: string | null;
  active: boolean;
  order: number;
  variant: string;
  badge: string | null;
  metaText: string | null;
  icon: string | null;
  linkLabel: string | null;
}

export async function getAdvertisements(
  position?: 'sidebar' | 'banner' | 'header',
): Promise<Advertisement[]> {
  const qs = position ? toQueryString({ position }) : '';
  return fetchApi<Advertisement[]>(`/ads${qs}`, {
    next: { revalidate: 60, tags: ['ads'] },
  });
}

export interface VideoCat {
  id: string;
  name: string;
  slug: string;
}

export async function getVideoCategories(): Promise<VideoCat[]> {
  return fetchApi<VideoCat[]>('/videos/categories', {
    next: { revalidate: 30, tags: ['videos'] },
  });
}

export interface VideoHeroConfig {
  categorySlugs: string[];
  infoRowTitle: string;
}

export async function getVideoHeroConfig(): Promise<VideoHeroConfig> {
  const settings = await getSiteSettings();
  const defaults: VideoHeroConfig = { categorySlugs: [], infoRowTitle: 'All Videos (அனைத்து வீடியோக்கள்)' };
  if (!settings.videoHeroConfig) return defaults;
  try {
    return { ...defaults, ...JSON.parse(settings.videoHeroConfig) };
  } catch {
    return defaults;
  }
}

// ─── Featured Hub config ─────────────────────────────────────────────────────

export const FEATURED_HUB_LIMITS = { min: 2, max: 12, default: 6 } as const;

export interface FeaturedHubConfig {
  latestUpdateCount: number;
  /** Editable panel copy — empty strings fall back to the built-in defaults. */
  badgeLabel: string;
  title: string;
  description: string;
  latestUpdateLabel: string;
}

export const DEFAULT_FEATURED_HUB_TEXT = {
  badgeLabel: 'Featured Hub',
  title: 'Tamil civilization, culture and history (தமிழ் நாகரிகம், பண்பாடு மற்றும் வரலாறு)',
  description: 'Explore centuries of rich Tamil literature, sovereign kingdoms, ancient architecture, community tribes, and documentary archives preserving the legacy of Tamil people worldwide.',
  latestUpdateLabel: 'Latest Update',
} as const;

function hubText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function clampLatestUpdateCount(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return FEATURED_HUB_LIMITS.default;
  return Math.min(FEATURED_HUB_LIMITS.max, Math.max(FEATURED_HUB_LIMITS.min, Math.round(n)));
}

export async function getFeaturedHubConfig(): Promise<FeaturedHubConfig> {
  const settings = await getSiteSettings();
  const defaults: FeaturedHubConfig = {
    latestUpdateCount: FEATURED_HUB_LIMITS.default,
    ...DEFAULT_FEATURED_HUB_TEXT,
  };
  if (!settings.featuredHubConfig) return defaults;
  try {
    const parsed: unknown = JSON.parse(settings.featuredHubConfig);
    if (typeof parsed !== 'object' || parsed === null) return defaults;
    const p = parsed as Record<string, unknown>;
    return {
      latestUpdateCount: clampLatestUpdateCount(p.latestUpdateCount ?? defaults.latestUpdateCount),
      badgeLabel: hubText(p.badgeLabel, defaults.badgeLabel),
      title: hubText(p.title, defaults.title),
      description: hubText(p.description, defaults.description),
      latestUpdateLabel: hubText(p.latestUpdateLabel, defaults.latestUpdateLabel),
    };
  } catch {
    return defaults;
  }
}

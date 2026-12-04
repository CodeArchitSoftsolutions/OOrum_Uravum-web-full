// Client-side SEO fallbacks — mirror backend/src/lib/seo.ts for articles
// published before meta_* fields existed (all fields optional).

const DESC_MAX = 155;

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateAtBoundary(text: string, max: number): string {
  if (text.length <= max) return text;
  const slice = text.slice(0, max);
  const boundary = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
    slice.lastIndexOf("। "),
  );
  if (boundary > max * 0.5) return slice.slice(0, boundary + 1).trim();
  const space = slice.lastIndexOf(" ");
  return (space > max * 0.6 ? slice.slice(0, space) : slice).trim();
}

interface SeoFallbackSource {
  title: string;
  content?: string | null;
  excerpt?: string | null;
  metaTitle?: string | null;
  metaDescription?: string | null;
  metaKeywords?: string | null;
}

export function articleMetaTitle(a: SeoFallbackSource): string {
  return a.metaTitle || a.title;
}

export function articleMetaDescription(a: SeoFallbackSource): string | undefined {
  if (a.metaDescription) return a.metaDescription;
  const excerpt = a.excerpt ? stripHtml(a.excerpt) : "";
  const base = excerpt || (a.content ? stripHtml(a.content) : "");
  return base ? truncateAtBoundary(base, DESC_MAX) : undefined;
}

export function articleMetaKeywords(a: SeoFallbackSource): string | undefined {
  return a.metaKeywords || undefined;
}

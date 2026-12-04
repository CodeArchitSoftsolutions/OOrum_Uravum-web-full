// Auto-SEO helpers — derive meta title/description/keywords from article
// content at publish time. Pure functions, no I/O.

import { prisma } from "./prisma";

export interface SeoSource {
  title: string;
  content: string;
  excerpt?: string | null;
  category?: { name?: string | null } | null;
  tags?: Array<{ tag?: { name?: string | null } | { name?: string | null } }> | Array<{ name?: string | null }>;
}

export interface SeoFields {
  metaTitle: string;
  metaDescription: string;
  metaKeywords: string;
}

const DESC_MAX = 155;
const TITLE_MAX = 60;

/** Strip HTML tags and collapse whitespace to plain text. */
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
  // Prefer the last sentence/clause boundary inside the window
  const boundary = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
    slice.lastIndexOf(".\n"),
    slice.lastIndexOf("। "),
  );
  if (boundary > max * 0.5) return slice.slice(0, boundary + 1).trim();
  // Fall back to last word boundary
  const space = slice.lastIndexOf(" ");
  return (space > max * 0.6 ? slice.slice(0, space) : slice).trim();
}

/** Meta description: excerpt if present, else derived from content. */
export function metaDescription(src: SeoSource): string {
  const excerpt = src.excerpt ? stripHtml(src.excerpt) : "";
  const base = excerpt || stripHtml(src.content || "");
  return truncateAtBoundary(base, DESC_MAX);
}

/** Meta title: article title truncated to ~60 chars at a word boundary. */
export function metaTitle(src: SeoSource): string {
  const t = (src.title || "").trim();
  if (t.length <= TITLE_MAX) return t;
  const slice = t.slice(0, TITLE_MAX);
  const space = slice.lastIndexOf(" ");
  return (space > TITLE_MAX * 0.6 ? slice.slice(0, space) : slice).trim();
}

function tagName(t: unknown): string {
  if (!t || typeof t !== "object") return "";
  const o = t as Record<string, unknown>;
  const inner = (o.tag ?? o) as Record<string, unknown> | undefined;
  const name = inner?.name;
  return typeof name === "string" ? name.trim() : "";
}

/** Meta keywords: category name + tag names, comma-separated, deduped. */
export function metaKeywords(src: SeoSource): string {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (v: string) => {
    const k = v.trim().toLowerCase();
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(v.trim());
    }
  };
  if (src.category?.name) push(src.category.name);
  for (const t of src.tags ?? []) push(tagName(t));
  return out.slice(0, 20).join(", ");
}

/** Compute all three fields for an article-like object. */
export function seoFields(src: SeoSource): SeoFields {
  return {
    metaTitle: metaTitle(src),
    metaDescription: metaDescription(src),
    metaKeywords: metaKeywords(src),
  };
}

interface ArticleSeoRow {
  id: string;
  title: string;
  content: string;
  excerpt: string | null;
  status: string;
  metaTitle: string | null;
  metaDescription: string | null;
  metaKeywords: string | null;
  category?: { name?: string | null } | null;
  // Prisma shape: ArticleTag[] each wrapping .tag; serialized shape: flat tags
  tags?: Array<{ tag?: { name?: string | null }; name?: string | null }>;
}

/**
 * Fill any empty meta_* fields on a PUBLISHED article, derived from its
 * content. Never overwrites existing values, never touches non-published
 * articles. Safe to call after every create/update — it's a no-op when all
 * fields are already set.
 */
export async function ensureArticleSeo(article: ArticleSeoRow): Promise<SeoFields | null> {
  if (article.status !== "PUBLISHED") return null;
  if (article.metaTitle && article.metaDescription && article.metaKeywords) return null;
  const f = seoFields(article);
  await prisma.article.update({
    where: { id: article.id },
    data: {
      ...(article.metaTitle ? {} : { metaTitle: f.metaTitle }),
      ...(article.metaDescription ? {} : { metaDescription: f.metaDescription }),
      ...(article.metaKeywords ? {} : { metaKeywords: f.metaKeywords || null }),
    },
  });
  return f;
}

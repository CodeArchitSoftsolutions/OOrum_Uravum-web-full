import type { Metadata } from "next";
import Link from "next/link";
import { getArticles, getCategories, getObituaries, getObituaryCardImageUrl, getVideoPosts } from "@/services/api";
import type { Obituary, VideoPost } from "@/services/api";
import ArticleCard from "@/components/article/ArticleCard";
import VideoCard from "@/components/video/VideoCard";
import Pagination from "@/components/ui/Pagination";
import Breadcrumb from "@/components/ui/Breadcrumb";

export const revalidate = 10;
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const cats = await getCategories();
    const cat = cats.find((c) => c.slug === slug);
    if (!cat) return { title: "Category (பிரிவு)" };
    return { title: `${cat.name} - Oorum Uravum (ஊரும் உறவும்)`, description: cat.description || `${cat.name} news (${cat.name} செய்திகள்)`, alternates: { canonical: `${SITE_URL}/category/${slug}` } };
  } catch { return { title: "Category (பிரிவு)" }; }
}

export default async function CategoryPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> }) {
  const { slug } = await params;
  const { page: pp } = await searchParams;
  const page = Math.max(1, parseInt(pp || "1", 10) || 1);

  let categories: import("@/services/api").Category[] = [];
  try { categories = await getCategories(); } catch { /* empty */ }
  const category = categories.find((c) => c.slug === slug);

  // The API returns a flat list where each entry has parentId — rebuild the
  // full descendant tree so grandchildren (e.g. Places & People > Places >
  // Puloly) are visible on ancestor pages too, not just direct children.
  const isDescendantOf = (c: import("@/services/api").Category, rootId: string): boolean => {
    let cur: import("@/services/api").Category | undefined = c;
    for (let guard = 0; cur && guard < 50; guard++) {
      if (cur.parentId === rootId) return true;
      if (!cur.parentId) return false;
      cur = categories.find((x) => x.id === cur!.parentId);
    }
    return false;
  };

  // Direct children grouped with their own descendants for nested display
  const directChildren = category ? categories.filter((c) => c.parentId === category.id) : [];
  const descendantsOf = (id: string) => categories.filter((c) => isDescendantOf(c, id));
  const subcategories = directChildren;
  const allSubSlugs = category ? descendantsOf(category.id).map((c) => c.slug) : [];

  // Full ancestor chain for breadcrumbs (walks parentId up through grandparents)
  const ancestors: import("@/services/api").Category[] = [];
  {
    let cur = category;
    for (let guard = 0; cur?.parentId && guard < 50; guard++) {
      cur = categories.find((x) => x.id === cur!.parentId);
      if (cur) ancestors.unshift(cur);
    }
  }
  // Check if this is the obituary/tribute category
  const isObituaryCategory = slug === 'thuyarpakirvoom' || category?.description?.toLowerCase().includes('obituar');

  // Build category filter list: current category + ALL descendant subcategories
  const categoryFilter = [slug, ...allSubSlugs];

  // Fetch articles from current category only (not subcategories)
  let result;
  try {
    result = await getArticles({
      category: slug,
      page,
      pageSize: 9,
      status: "PUBLISHED"
    });
  }
  catch { result = { data: [], total: 0, page: 1, pageSize: 9, totalPages: 0 }; }

  // Fetch articles from all descendant subcategories (children + grandchildren)
  let subcategoryArticles: typeof result | undefined;
  if (allSubSlugs.length > 0) {
    try {
      subcategoryArticles = await getArticles({
        category: allSubSlugs.join(','),
        page: 1,
        pageSize: 6,
        status: "PUBLISHED"
      });
    } catch {
      subcategoryArticles = { data: [], total: 0, page: 1, pageSize: 6, totalPages: 0 };
    }
  }

  // Fetch standalone obituaries for the obituary category
  let obituaries: Obituary[] = [];
  if (isObituaryCategory) {
    try {
      const obitsRes = await getObituaries({ pageSize: 50 });
      obituaries = obitsRes.data;
    } catch { /* empty */ }
  }

  // Videos filed under this category or any descendant subcategory
  const categoryIds = new Set([category?.id, ...descendantsOf(category?.id ?? '').map((c) => c.id)].filter(Boolean) as string[]);
  let videos: VideoPost[] = [];
  if (category) {
    try {
      const all = await getVideoPosts();
      videos = all.filter((v) => v.articleCategoryId && categoryIds.has(v.articleCategoryId));
    } catch { /* empty */ }
  }

  const hasContent = result.data.length > 0 || obituaries.length > 0 || videos.length > 0 || (subcategoryArticles && subcategoryArticles.data.length > 0);

  // Build breadcrumb with full hierarchy
  const breadcrumbItems: Array<{ label: string; href?: string }> = [
    { label: 'Home (முகப்பு)', href: '/' },
  ];

  if (ancestors.length > 0) {
    for (const a of ancestors) {
      breadcrumbItems.push({ label: a.name, href: `/category/${a.slug}` });
    }
  }

  breadcrumbItems.push({
    label: category?.name || slug,
  });

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <Breadcrumb items={breadcrumbItems} />
      <h1 className="mb-6 text-2xl font-bold border-b-2 border-primary-dark pb-2">{category?.name || slug}</h1>
      {category?.description && <p className="mb-6 text-foreground/60 text-sm">{category.description}</p>}

      {/* Subcategories navigation — direct children plus their descendants
          nested underneath so deep trees (Places > Puloly) stay reachable */}
      {subcategories.length > 0 && (
        <div className="mb-8">
          <h2 className="text-lg font-semibold mb-4 text-foreground/80">Subcategories (துணைப் பிரிவுகள்)</h2>
          <div className="flex flex-wrap gap-3">
            {subcategories.map((sub) => {
              const grandkids = descendantsOf(sub.id);
              return (
                <span key={sub.id} className="inline-flex flex-wrap items-center gap-1.5">
                  <Link
                    href={`/category/${sub.slug}`}
                    className="px-4 py-2 bg-card-bg border border-gray-200 rounded-lg hover:border-accent-red hover:text-accent-red transition-colors text-sm font-medium"
                  >
                    {sub.name}
                    {sub._count?.articles !== undefined && sub._count.articles !== null && (
                      <span className="ml-2 text-xs text-foreground/50">({sub._count.articles})</span>
                    )}
                  </Link>
                  {grandkids.map((g) => (
                    <Link
                      key={g.id}
                      href={`/category/${g.slug}`}
                      className="px-3 py-1.5 text-xs font-medium text-foreground/60 border border-dashed border-gray-300 rounded-md hover:border-accent-red hover:text-accent-red transition-colors"
                      title={`${sub.name} › ${g.name}`}
                    >
                      {g.name}
                    </Link>
                  ))}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Articles in this category (not subcategories) */}
      {result.data.length > 0 && (
        <div className="mb-8">
          <h2 className="text-lg font-semibold mb-4 text-foreground/80">
            {subcategories.length > 0 ? `${category?.name || slug} Articles` : 'Articles'}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {result.data.map((a) => <ArticleCard key={a.id} article={a} />)}
          </div>
          {result.totalPages > 1 && (
            <Pagination currentPage={page} totalPages={result.totalPages} basePath={`/category/${slug}`} />
          )}
        </div>
      )}

      {/* Articles from subcategories */}
      {subcategoryArticles && subcategoryArticles.data.length > 0 && (
        <div className="mb-8">
          <h2 className="text-lg font-semibold mb-4 text-foreground/80">Articles from Subcategories (துணைப் பிரிவுகளின் கட்டுரைகள்)</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {subcategoryArticles.data.map((a) => <ArticleCard key={a.id} article={a} />)}
          </div>
        </div>
      )}

      {/* Videos in this category (incl. subcategories) */}
      {videos.length > 0 && (
        <div className="mb-8">
          <h2 className="text-lg font-semibold mb-4 text-foreground/80">Videos (வீடியோக்கள்)</h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {videos.map((v) => <VideoCard key={v.id} video={v} />)}
          </div>
        </div>
      )}

      {/* Standalone obituaries (only for obituary category) */}
      {obituaries.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {obituaries.map((o) => {
            const imageUrl = getObituaryCardImageUrl(o);
            return (
              <Link key={o.id} href={`/obituary/${o.slug}`} className="block rounded-2xl bg-card-bg shadow-sm overflow-hidden hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
              <div className="aspect-[16/10] w-full overflow-hidden bg-gradient-to-br from-gray-300 to-gray-400">
                {imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={imageUrl}
                    alt={o.name}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
              <div className="p-4">
                <h3 className="text-base font-bold leading-snug line-clamp-2 min-h-[2.75rem]">{o.name}</h3>
                <p className="mt-1.5 text-xs text-foreground/50 line-clamp-2">{o.content}</p>
                <div className="mt-3 pt-3 border-t border-gray-100 text-[11px] text-foreground/40">
                  {new Date(o.publishedAt).toLocaleDateString("ta-IN", { year: "numeric", month: "long", day: "numeric" })}
                </div>
              </div>
              </Link>
            );
          })}
        </div>
      )}

      {!hasContent && (
        <p className="py-12 text-center text-foreground/60">No news in this category (இந்த பிரிவில் செய்திகள் இல்லை)</p>
      )}
    </main>
  );
}

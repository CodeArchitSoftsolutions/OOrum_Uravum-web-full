import Link from "next/link";
import { getRelatedArticles } from "@/services/api";
import { ArticleImage } from "@/components/article/ArticleCard";

function fmtDate(d: string | null): string {
  if (!d) return "";
  return new Date(d).toLocaleDateString("ta-IN", { month: "short", day: "numeric" });
}

/** Related-news rail shown under an article — same category or shared tags. */
export default async function RelatedArticles({ slug }: { slug: string }) {
  let articles;
  try {
    articles = await getRelatedArticles(slug);
  } catch {
    return null;
  }
  if (!articles.length) return null;

  return (
    <section className="mt-10 border-t border-foreground/10 pt-6">
      <h2 className="mb-4 text-lg font-bold border-b-2 border-accent-red pb-2">
        Related News (தொடர்புடைய செய்திகள்)
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {articles.slice(0, 6).map((a) => (
          <article
            key={a.id}
            className="group flex gap-3 rounded-xl bg-card-bg p-3 shadow-sm hover:shadow-md transition-shadow"
          >
            <div className="shrink-0 w-20 h-20 rounded-lg overflow-hidden">
              <ArticleImage
                featuredImage={a.featuredImage}
                title={a.title}
                categoryName={a.category.name}
                className="group-hover:scale-105 transition-transform duration-300"
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-center">
              <Link
                href={`/category/${a.category.slug}`}
                className="text-[10px] font-bold text-accent-red hover:underline"
              >
                {a.category.name}
              </Link>
              <h3 className="mt-0.5 line-clamp-2 text-[13px] font-bold leading-tight">
                <Link href={`/news/${a.slug}`} className="hover:text-accent-red transition-colors">
                  {a.title}
                </Link>
              </h3>
              <div className="mt-1 flex items-center gap-1.5 text-[10px] text-foreground/40">
                <span>{a.author.name}</span>
                <span>·</span>
                <time dateTime={a.publishedAt ?? a.createdAt}>{fmtDate(a.publishedAt ?? a.createdAt)}</time>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

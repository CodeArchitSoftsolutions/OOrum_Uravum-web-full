import type { Article } from "@/services/api";
import { articleMetaDescription } from "@/lib/seo";

interface JsonLdProps {
  article: Article;
  siteUrl: string;
}

export default function JsonLd({ article, siteUrl }: JsonLdProps) {
  const url = `${siteUrl}/news/${article.slug}`;
  const description = articleMetaDescription(article);
  const keywords = article.metaKeywords || article.tags.map((t) => t.name).join(", ");
  const wordCount = article.content
    ? article.content.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length
    : undefined;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: article.metaTitle || article.title,
    description: description || undefined,
    keywords: keywords || undefined,
    articleSection: article.category.name,
    wordCount: wordCount || undefined,
    datePublished: article.publishedAt || article.createdAt,
    dateModified: article.updatedAt,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    isAccessibleForFree: true,
    author: {
      "@type": "Person",
      name: article.author.name,
      url: `${siteUrl}/author/${article.author.slug}`,
    },
    publisher: {
      "@type": "Organization",
      name: "Oorum Uravum (ஊரும் உறவும்)",
      url: siteUrl,
      logo: {
        "@type": "ImageObject",
        url: `${siteUrl}/icon.svg`,
      },
    },
    image: article.featuredImage || undefined,
    url,
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
    />
  );
}

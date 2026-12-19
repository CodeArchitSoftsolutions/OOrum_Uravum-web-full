import Link from "next/link";
import type { VideoPost } from "@/services/api";
import { stripHtml } from "@/lib/seo";

export function getVideoThumbnail(video: VideoPost): string {
  if (video.thumbnailUrl) return video.thumbnailUrl;
  const ytMatch = video.videoUrl.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch) return `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`;
  return '';
}

export function fmtVideoDate(d: string | null): string {
  if (!d) return '';
  return new Date(d).toLocaleDateString('ta-IN', { year: 'numeric', month: 'long', day: 'numeric' });
}

const PLATFORM_STYLES: Record<string, string> = {
  youtube: 'bg-red-600',
  vimeo: 'bg-blue-500',
  dailymotion: 'bg-blue-700',
};

/**
 * Shared video card. The thumbnail and title link to /videos/[slug];
 * category/tag badges are separate links (no nested anchors — invalid HTML
 * that crashes SSR, and event handlers can't cross the server boundary).
 */
export default function VideoCard({ video }: { video: VideoPost }) {
  const thumb = getVideoThumbnail(video);
  return (
    <div className="group rounded-2xl bg-card-bg shadow-sm overflow-hidden hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
      <Link href={`/videos/${video.slug}`} className="block relative aspect-video w-full overflow-hidden bg-gray-900">
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt={video.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" loading="lazy" />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-700 to-gray-800">
            <span className="text-4xl">🎬</span>
          </div>
        )}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-14 h-14 rounded-full bg-accent-red/90 flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
            <svg className="w-6 h-6 text-white ml-1" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
          </div>
        </div>
        <div className="absolute top-2 left-2">
          <span className={`px-2 py-0.5 rounded text-[10px] font-bold text-white ${PLATFORM_STYLES[video.platform] ?? 'bg-gray-600'}`}>
            {video.platform.toUpperCase()}
          </span>
        </div>
      </Link>
      <div className="px-4 pt-3 flex gap-1 flex-wrap">
        {video.articleCategory ? (
          <Link
            href={`/category/${video.articleCategory.slug}`}
            className="px-2 py-0.5 rounded text-[10px] font-bold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
          >
            {video.articleCategory.name.trim()}
          </Link>
        ) : video.category ? (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold text-white bg-purple-600">{video.category.name}</span>
        ) : null}
      </div>
      <div className="p-4 pt-2">
        <Link href={`/videos/${video.slug}`} className="block">
          <h3 className="text-base font-bold leading-snug line-clamp-2 min-h-[2.75rem] group-hover:text-accent-red transition-colors">{video.title}</h3>
        </Link>
        {video.description && <p className="mt-1.5 text-xs text-foreground/50 line-clamp-2">{stripHtml(video.description)}</p>}
        {video.tags?.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {video.tags.slice(0, 4).map((t) => (
              <Link
                key={t.tag.id}
                href={`/tag/${t.tag.slug}`}
                className="px-1.5 py-0.5 rounded text-[10px] bg-gray-100 text-gray-600 hover:bg-blue-50 hover:text-blue-600 transition-colors"
              >
                #{t.tag.name}
              </Link>
            ))}
          </div>
        )}
        <div className="mt-3 pt-3 border-t border-gray-100 text-[11px] text-foreground/40">
          {fmtVideoDate(video.publishedAt)}
        </div>
      </div>
    </div>
  );
}

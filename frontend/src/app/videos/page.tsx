import type { Metadata } from "next";
import Link from "next/link";
import { getVideoPosts, getVideoCategories } from "@/services/api";
import type { VideoPost, VideoCat } from "@/services/api";
import Breadcrumb from "@/components/ui/Breadcrumb";
import VideoCard from "@/components/video/VideoCard";

export const revalidate = 10;

export const metadata: Metadata = {
  title: "Videos (வீடியோக்கள்) - Oorum Uravum (ஊரும் உறவும்)",
  description: "All video news (அனைத்து வீடியோ செய்திகள்)",
};

export default async function VideosPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const { category: catSlug } = await searchParams;

  let videos: VideoPost[] = [];
  let videoCategories: VideoCat[] = [];
  try { videos = await getVideoPosts(); } catch { /* empty */ }
  try { videoCategories = await getVideoCategories(); } catch { /* empty */ }

  const filteredVideos = catSlug
    ? videos.filter((v) => v.category?.slug === catSlug)
    : videos;

  const activeCat = catSlug ? videoCategories.find((c) => c.slug === catSlug) : null;

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <Breadcrumb items={
        activeCat
          ? [
              { label: 'Home (முகப்பு)', href: '/' },
              { label: 'Videos (வீடியோக்கள்)', href: '/videos' },
              { label: activeCat.name },
            ]
          : [
              { label: 'Home (முகப்பு)', href: '/' },
              { label: 'Videos (வீடியோக்கள்)' },
            ]
      } />
      {/* Header */}
      <div className="flex items-center gap-2 mb-2">
        <span className="w-1 h-6 bg-accent-red rounded-full" />
        <h1 className="text-2xl font-bold">{activeCat ? activeCat.name : 'Videos (வீடியோக்கள்)'}</h1>
        <span className="text-xs text-foreground/40 uppercase tracking-wider ml-1">
          {activeCat ? 'Video Category (காணொளிப் பிரிவு)' : 'All Videos (அனைத்துக் காணொளிகள்)'}
        </span>
      </div>

      {/* Category filter tabs */}
      {videoCategories.length > 0 && (
        <div className="flex gap-2 mb-6 flex-wrap">
          <Link
            href="/videos"
            className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${!catSlug ? 'bg-accent-red text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
          >
            All ({videos.length}) (அனைத்தும்)
          </Link>
          {videoCategories.map((c) => {
            const count = videos.filter((v) => v.category?.slug === c.slug).length;
            return (
              <Link
                key={c.id}
                href={`/videos?category=${c.slug}`}
                className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${catSlug === c.slug ? 'bg-accent-red text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
              >
                {c.name} ({count})
              </Link>
            );
          })}
        </div>
      )}

      {/* Video grid */}
      {filteredVideos.length > 0 ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredVideos.map((v) => (
            <VideoCard key={v.id} video={v} />
          ))}
        </div>
      ) : (
        <p className="py-12 text-center text-foreground/60">No videos (வீடியோக்கள் இல்லை)</p>
      )}
    </main>
  );
}

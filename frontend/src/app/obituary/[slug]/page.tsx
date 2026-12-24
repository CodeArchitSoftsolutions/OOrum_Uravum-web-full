import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getObituaryBySlug, getObituaryImageUrl, getObituaryPosterUrl, ApiRequestError } from "@/services/api";
import Breadcrumb from "@/components/ui/Breadcrumb";
import ObituaryPlaceholder from "@/components/ui/ObituaryPlaceholder";
import ShareButtons from "@/components/ui/ShareButtons";
import TributesSection from "@/components/obituary/TributesSection";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const revalidate = 10;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const obit = await getObituaryBySlug(slug);
    return { title: `${obit.name} - Obituary (அஞ்சலி)` };
  } catch {
    return { title: "Obituary (அஞ்சலி)" };
  }
}

export default async function ObituaryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;

  let obit;
  try {
    obit = await getObituaryBySlug(slug);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 404) notFound();
    notFound();
  }

  const imgUrl = getObituaryImageUrl(obit);
  const posterUrl = getObituaryPosterUrl(obit);
  const publicationContent = obit.content?.trim() || "";
  const fmtDay = (d: string | null) =>
    d ? new Date(d).toLocaleDateString("en-GB", { timeZone: "UTC" }) : null;

  const personalDetails: Array<[string, string | null]> = [
    ["Other names", obit.otherNames],
    ["Date of birth", fmtDay(obit.dateOfBirth)],
    ["Date of death", fmtDay(obit.dateOfDeath)],
    ["Place of birth", obit.placeOfBirth],
    ["Last residential address", obit.lastResidentialAddress],
  ];
  const visible = (entries: Array<[string, string | null]>): Array<[string, string]> =>
    entries.filter((entry): entry is [string, string] => Boolean(entry[1]));
  const detailSections = [
    { heading: "Personal details", entries: visible(personalDetails) },
  ].filter((section) => section.entries.length > 0);

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <Breadcrumb items={[
        { label: 'Home (முகப்பு)', href: '/' },
        { label: 'Obituary (அஞ்சலி)' },
      ]} />

      <article className="rounded-2xl bg-card-bg shadow-sm overflow-hidden">
        {/* Mobile: the image renders at natural height (h-auto) so there is
            no letterboxed space above/below. Desktop (sm+): the fixed 70vh
            frame with object-contain is preserved. */}
        <div className={`relative w-full overflow-hidden bg-gray-100 sm:h-[70vh] sm:min-h-72 ${posterUrl || imgUrl ? '' : 'min-h-64'}`}>
          {posterUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={posterUrl}
              alt={`${obit.name} — tribute poster (அஞ்சலி சுவரொட்டி)`}
              className="block h-auto w-full object-contain sm:absolute sm:inset-0 sm:h-full sm:w-full"
            />
          ) : imgUrl ? (
            <>
              <ObituaryPlaceholder className="absolute inset-0" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imgUrl}
                alt={obit.name}
                loading="lazy"
                className="relative block h-auto w-full sm:absolute sm:inset-0 sm:h-full sm:w-full sm:object-contain"
              />
            </>
          ) : (
            <ObituaryPlaceholder className="absolute inset-0" />
          )}
        </div>
        <div className="p-4 sm:p-6">
          <h1 className="text-xl font-bold mb-2">{obit.name}</h1>
          <p className="text-xs text-foreground/40 mb-4">{new Date(obit.publishedAt).toLocaleDateString("ta-IN", { year: "numeric", month: "long", day: "numeric" })}</p>
          {publicationContent && (
            <div className="text-sm leading-relaxed text-foreground/80 whitespace-pre-line break-words">
              {publicationContent}
            </div>
          )}
          {detailSections.map(({ heading, entries }) => (
            <section key={heading} className="mt-6" aria-label={heading}>
              <h2 className="text-sm font-semibold mb-2">{heading}</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {entries.map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs font-semibold text-foreground/50">{label}</dt>
                    <dd className="mt-0.5 text-sm whitespace-pre-line break-words">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </article>

      {/* Share buttons */}
      <div className="mt-8 pt-6 border-t border-gray-200">
        <ShareButtons
          url={`${SITE_URL}/obituary/${obit.slug}`}
          title={`${obit.name} - Obituary (அஞ்சலி)`}
          description={obit.content?.slice(0, 160) || undefined}
        />
      </div>

      {/* Tributes */}
      <TributesSection obituaryId={obit.id} />
    </main>
  );
}

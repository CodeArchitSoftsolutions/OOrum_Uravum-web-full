import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getObituaryBySlug, getObituaryImageUrl, ApiRequestError } from "@/services/api";
import Breadcrumb from "@/components/ui/Breadcrumb";
import ObituaryPhoto from "@/components/ui/ObituaryPhoto";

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
  const publicationContent = obit.content?.trim() || obit.lifeStory?.trim() || "";
  const lifeStory = obit.lifeStory?.trim() && obit.lifeStory.trim() !== publicationContent
    ? obit.lifeStory.trim()
    : "";
  const fmtDay = (d: string | null) =>
    d ? new Date(d).toLocaleDateString("en-GB", { timeZone: "UTC" }) : null;

  const personalDetails: Array<[string, string | null]> = [
    ["Other names", obit.otherNames],
    ["Date of birth", fmtDay(obit.dateOfBirth)],
    ["Date of death", fmtDay(obit.dateOfDeath)],
    ["Place of birth", obit.placeOfBirth],
    ["Last residential address", obit.lastResidentialAddress],
  ];
  const familyDetails: Array<[string, string | null]> = [
    ["Father", obit.fatherName],
    ["Mother", obit.motherName],
    ["Marital status", obit.maritalStatus ? obit.maritalStatus.charAt(0).toUpperCase() + obit.maritalStatus.slice(1) : null],
    ["Spouse", obit.spouseName],
    ["Brothers", obit.brothersNames],
    ["Sisters", obit.sistersNames],
    ["Father-in-law", obit.fatherInLawName],
    ["Mother-in-law", obit.motherInLawName],
    ["Sons", obit.sonsNames],
    ["Daughters", obit.daughtersNames],
    ["Sons-in-law", obit.sonsInLawNames],
    ["Daughters-in-law", obit.daughtersInLawNames],
    ["Grandchildren", obit.grandchildrenNames],
  ];
  const lifeDetails: Array<[string, string | null]> = [
    ["Occupation(s)", obit.occupations],
    ["Hobbies and interests", obit.hobbiesInterests],
    ["Community activities", obit.communityActivities],
    ["Other details", obit.otherDetails],
  ];
  const visible = (entries: Array<[string, string | null]>): Array<[string, string]> =>
    entries.filter((entry): entry is [string, string] => Boolean(entry[1]));
  const detailSections = [
    { heading: "Personal details", entries: visible(personalDetails) },
    { heading: "Family", entries: visible(familyDetails) },
    { heading: "Life & community", entries: visible(lifeDetails) },
  ].filter((section) => section.entries.length > 0);

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <Breadcrumb items={[
        { label: 'முகப்பு', href: '/' },
        { label: 'Obituary (அஞ்சலி)' },
      ]} />

      <article className="rounded-2xl bg-card-bg shadow-sm overflow-hidden">
        <div className="relative h-[70vh] min-h-72 w-full overflow-hidden bg-gray-100">
          <ObituaryPhoto
            src={imgUrl}
            alt={obit.name}
            className="h-full w-full object-contain"
          />
        </div>
        <div className="p-4 sm:p-6">
          <h1 className="text-xl font-bold mb-2">{obit.name}</h1>
          <p className="text-xs text-foreground/40 mb-4">{new Date(obit.publishedAt).toLocaleDateString("ta-IN", { year: "numeric", month: "long", day: "numeric" })}</p>
          {publicationContent && (
            <div className="text-sm leading-relaxed text-foreground/80 whitespace-pre-line break-words">
              {publicationContent}
            </div>
          )}
          {lifeStory && (
            <section aria-labelledby="life-story-heading" className="mt-6">
              <h2 id="life-story-heading" className="text-sm font-semibold mb-2">Life story</h2>
              <div className="text-sm leading-relaxed text-foreground/80 whitespace-pre-line break-words">
                {lifeStory}
              </div>
            </section>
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
    </main>
  );
}

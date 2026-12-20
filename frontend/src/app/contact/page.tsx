import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';
import { getContactPageConfig, getSiteSettings } from '@/services/api';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'தொடர்பு கொள்ள | Oorum Uravum (ஊரும் உறவும்)',
  description: 'Contact the Oorum Uravum news platform (ஊரும் உறவும் செய்தி தளத்தை தொடர்பு கொள்ளுங்கள்)',
  alternates: {
    canonical: '/contact',
  },
};

const SOCIAL_LABELS: Record<string, string> = {
  facebook: 'Facebook (ஃபேஸ்புக்)',
  twitter: 'Twitter / X (ட்விட்டர்)',
  instagram: 'Instagram (இன்ஸ்டாகிராம்)',
  youtube: 'YouTube',
  telegram: 'Telegram',
};

const SOCIAL_ORDER = ['facebook', 'twitter', 'instagram', 'youtube', 'telegram'];

const FALLBACK_SOCIAL = [
  'Facebook (ஃபேஸ்புக்): @oorumuravum',
  'Twitter (ட்விட்டர்): @oorumuravum',
  'Instagram (இன்ஸ்டாகிராம்): @oorumuravum',
];

function parseSocialLinks(raw: string | undefined): Array<{ label: string; url: string }> {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return [];
    const links = parsed as Record<string, unknown>;
    return SOCIAL_ORDER
      .filter((key) => typeof links[key] === 'string' && /^https?:\/\//i.test(links[key] as string))
      .map((key) => ({ label: SOCIAL_LABELS[key], url: links[key] as string }));
  } catch {
    return [];
  }
}

export default async function ContactPage() {
  const [contact, settings] = await Promise.all([getContactPageConfig(), getSiteSettings()]);
  const socialLinks = parseSocialLinks(settings.socialLinks);

  const detailRows: Array<{ label: string; value: string; kind: 'email' | 'text' }> = [
    contact.email ? { label: 'Email (மின்னஞ்சல்)', value: contact.email, kind: 'email' as const } : null,
    contact.phone ? { label: 'Phone (தொலைபேசி)', value: contact.phone, kind: 'text' as const } : null,
    contact.address ? { label: 'Address (முகவரி)', value: contact.address, kind: 'text' as const } : null,
    contact.hours ? { label: 'Office Hours (அலுவலக நேரம்)', value: contact.hours, kind: 'text' as const } : null,
  ].filter((row): row is { label: string; value: string; kind: 'email' | 'text' } => row !== null);

  return (
    <main className="max-w-3xl mx-auto px-4 py-12">
      <Breadcrumb items={[
        { label: 'Home (முகப்பு)', href: '/' },
        { label: 'Contact (தொடர்பு கொள்ள)' },
      ]} />
      <h1 className="text-3xl font-bold mb-6">{contact.title}</h1>
      <div className="prose prose-lg max-w-none">
        {contact.intro && <p>{contact.intro}</p>}

        {detailRows.length > 0 && (
          <>
            <h2 className="text-2xl font-semibold mt-8 mb-4">Contact Details (தொடர்பு விவரங்கள்)</h2>
            <ul>
              {detailRows.map((row) => (
                <li key={row.label}>
                  <strong>{row.label}:</strong>{' '}
                  {row.kind === 'email' ? (
                    <a href={`mailto:${row.value}`} className="break-all">{row.value}</a>
                  ) : (
                    <span className="whitespace-pre-line">{row.value}</span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        {contact.socialHeading && (
          <>
            <h2 className="text-2xl font-semibold mt-8 mb-4">{contact.socialHeading}</h2>
            {socialLinks.length > 0 ? (
              <ul>
                {socialLinks.map((link) => (
                  <li key={link.url}>
                    {link.label}:{' '}
                    <a href={link.url} target="_blank" rel="noopener noreferrer" className="break-all">
                      {link.url}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <ul>
                {FALLBACK_SOCIAL.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </main>
  );
}

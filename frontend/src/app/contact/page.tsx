import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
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

const SOCIAL_GLYPHS: Record<string, string> = {
  facebook: 'f',
  twitter: '𝕏',
  instagram: '◎',
  youtube: '▶',
  telegram: '✈',
};

const FALLBACK_SOCIAL = [
  'Facebook (ஃபேஸ்புக்): @oorumuravum',
  'Twitter (ட்விட்டர்): @oorumuravum',
  'Instagram (இன்ஸ்டாகிராம்): @oorumuravum',
];

function parseSocialLinks(raw: string | undefined): Array<{ key: string; label: string; url: string }> {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return [];
    const links = parsed as Record<string, unknown>;
    return SOCIAL_ORDER
      .filter((key) => typeof links[key] === 'string' && /^https?:\/\//i.test(links[key] as string))
      .map((key) => ({ key, label: SOCIAL_LABELS[key], url: links[key] as string }));
  } catch {
    return [];
  }
}

function IconChip({ children }: { children: ReactNode }) {
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-red/10 text-accent-red">
      {children}
    </span>
  );
}

const stroke = {
  fill: 'none',
  viewBox: '0 0 24 24',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className: 'h-5 w-5',
  'aria-hidden': true,
};

function DetailIcon({ kind }: { kind: 'email' | 'phone' | 'address' | 'hours' }) {
  switch (kind) {
    case 'email':
      return <svg {...stroke}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>;
    case 'phone':
      return <svg {...stroke}><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.9.5 2.8.7a2 2 0 0 1 1.8 2z" /></svg>;
    case 'address':
      return <svg {...stroke}><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></svg>;
    case 'hours':
      return <svg {...stroke}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
  }
}

export default async function ContactPage() {
  const [contact, settings] = await Promise.all([getContactPageConfig(), getSiteSettings()]);
  const socialLinks = parseSocialLinks(settings.socialLinks);

  const detailRows: Array<{ label: string; value: string; kind: 'email' | 'phone' | 'address' | 'hours' }> = [
    contact.email ? { label: 'Email (மின்னஞ்சல்)', value: contact.email, kind: 'email' as const } : null,
    contact.phone ? { label: 'Phone (தொலைபேசி)', value: contact.phone, kind: 'phone' as const } : null,
    contact.address ? { label: 'Address (முகவரி)', value: contact.address, kind: 'address' as const } : null,
    contact.hours ? { label: 'Office Hours (அலுவலக நேரம்)', value: contact.hours, kind: 'hours' as const } : null,
  ].filter((row): row is { label: string; value: string; kind: 'email' | 'phone' | 'address' | 'hours' } => row !== null);

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <Breadcrumb items={[
        { label: 'Home (முகப்பு)', href: '/' },
        { label: 'Contact (தொடர்பு கொள்ள)' },
      ]} />

      {/* Page header */}
      <header className="mb-8 border-b-2 border-accent-red/20 pb-6">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-accent-red">Get In Touch</p>
        <h1 className="mt-1 text-3xl font-extrabold text-foreground sm:text-4xl">{contact.title}</h1>
        {contact.intro && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-foreground/60">{contact.intro}</p>}
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Contact details */}
        <section className="lg:col-span-2" aria-label="Contact details (தொடர்பு விவரங்கள்)">
          {detailRows.length > 0 ? (
            <div className="space-y-3">
              {detailRows.map((row) => (
                <div key={row.label} className="flex items-start gap-4 rounded-2xl border border-foreground/8 bg-card-bg p-4 shadow-sm sm:p-5">
                  <IconChip><DetailIcon kind={row.kind} /></IconChip>
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wider text-foreground/45">{row.label}</p>
                    {row.kind === 'email' ? (
                      <a href={`mailto:${row.value}`} className="mt-1 block break-all text-[15px] font-semibold text-accent-red hover:underline">
                        {row.value}
                      </a>
                    ) : row.kind === 'phone' ? (
                      <a href={`tel:${row.value.replace(/[^+\d]/g, '')}`} className="mt-1 block break-all text-[15px] font-semibold text-foreground hover:text-accent-red">
                        {row.value}
                      </a>
                    ) : (
                      <p className="mt-1 whitespace-pre-line text-[15px] font-medium leading-relaxed text-foreground/80">{row.value}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-foreground/15 bg-card-bg/60 p-8 text-center">
              <p className="text-sm text-foreground/50">Contact details will be published here soon.</p>
            </div>
          )}
        </section>

        {/* Social + quick actions */}
        <aside className="space-y-4">
          {contact.socialHeading && (
            <div className="rounded-2xl border border-foreground/8 bg-card-bg p-5 shadow-sm">
              <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-foreground">
                <svg {...stroke} className="h-4 w-4 text-accent-red"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                {contact.socialHeading}
              </h2>
              {socialLinks.length > 0 ? (
                <ul className="mt-4 space-y-2">
                  {socialLinks.map((link) => (
                    <li key={link.url}>
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex items-center gap-3 rounded-xl border border-foreground/8 px-3.5 py-3 transition-colors hover:border-accent-red/40 hover:bg-accent-red/5"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-foreground/5 text-sm font-extrabold text-foreground/60 transition-colors group-hover:bg-accent-red group-hover:text-white">
                          {SOCIAL_GLYPHS[link.key] ?? link.label.charAt(0)}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground/80 group-hover:text-accent-red">
                          {link.label}
                        </span>
                        <svg {...stroke} className="h-4 w-4 shrink-0 text-foreground/30 transition-all group-hover:translate-x-0.5 group-hover:text-accent-red"><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></svg>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="mt-4 space-y-2 text-sm text-foreground/60">
                  {FALLBACK_SOCIAL.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
            </div>
          )}

          {/* CTA card */}
          <div className="rounded-2xl bg-primary-dark p-5 text-white shadow-sm">
            <h2 className="text-sm font-extrabold uppercase tracking-wider">Obituary Tributes</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-white/70">
              Honour someone&apos;s memory with a tribute on our obituary page.
            </p>
            <Link
              href="/obituary"
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-primary-dark transition-colors hover:bg-white/90"
            >
              View Obituaries
              <svg {...stroke} className="h-3.5 w-3.5"><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></svg>
            </Link>
          </div>
        </aside>
      </div>
    </main>
  );
}

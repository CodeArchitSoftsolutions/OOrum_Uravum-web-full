import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Objective (நோக்கம்) | Oorum Uravum (ஊரும் உறவும்)',
  description: 'Objectives and mission of Oorum Uravum (ஊரும் உறவின் நோக்கங்களும் குறிக்கோளும்)',
  alternates: {
    canonical: '/objective',
  },
};

const objectives = [
  {
    num: '01',
    title: 'Digital Historical Archiving (வரலாற்றை மின்னணு முறையில் காப்பகப்படுத்துதல்)',
    desc: 'Digitizing rare manuscripts, documentaries, and historical accounts for public educational access. (அரிய கையெழுத்துப் பிரதிகள், ஆவணப்படங்கள் மற்றும் வரலாற்றுப் பதிவுகளை மின்னாக்கி, பொதுமக்களின் கல்விப் பயன்பாட்டுக்குக் கொண்டுவருதல்.)',
  },
  {
    num: '02',
    title: 'Cultural & Obituary Networking (கலாச்சார மற்றும் இரங்கல் சேவைகள்)',
    desc: 'Connecting Tamil diaspora through community services, announcements, and remembrance portals. (சமூகச் சேவைகள், அறிவிப்புகள் மற்றும் நினைவேந்தல் தளங்கள் மூலம் உலகத் தமிழர்களை இணைத்தல்.)',
  },
];

export default function ObjectivePage() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12">
      <Breadcrumb items={[
        { label: 'Home (முகப்பு)', href: '/' },
        { label: 'Objective (நோக்கம்)' },
      ]} />
      <h1 className="text-3xl font-bold mb-6">Objective (நோக்கம்)</h1>
      <div className="space-y-8">
        {objectives.map((o) => (
          <div key={o.num} className="flex gap-5">
            <span className="shrink-0 text-3xl font-extrabold text-accent-red/80 leading-none pt-1">
              {o.num}
            </span>
            <div>
              <h2 className="text-xl font-bold mb-2">{o.title}</h2>
              <p className="text-foreground/70 leading-relaxed">{o.desc}</p>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}

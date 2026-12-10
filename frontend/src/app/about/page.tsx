import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'எங்களைப் பற்றி | Oorum Uravum (ஊரும் உறவும்)',
  description: 'About Oorum Uravum, the Tamil news platform (ஊரும் உறவும் தமிழ் செய்தி தளம் பற்றிய தகவல்கள்)',
  alternates: {
    canonical: '/about',
  },
};

export default function AboutPage() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12">
      <Breadcrumb items={[
        { label: 'Home (முகப்பு)', href: '/' },
        { label: 'About (எங்களைப் பற்றி)' },
      ]} />
      <h1 className="text-3xl font-bold mb-6">Fostering Unity &amp; Preserving Tamil Heritage (ஒற்றுமையை வளர்த்துத் தமிழ் மரபைப் பாதுகாத்தல்)</h1>
      <div className="prose prose-lg max-w-none">
        <p>
          &ldquo;Oorum Uravum&rdquo; aims to serve as a comprehensive global bridge
          connecting Tamil people across geographic borders, archiving historical
          knowledge, publishing community obituaries, and maintaining cultural
          continuity for future generations. (&ldquo;ஊரும் உறவும்&rdquo; புவியியல் எல்லைகளைக் கடந்து
          உலகெங்கும் வாழும் தமிழர்களை இணைக்கும் பாலமாகச் செயல்படவும், வரலாற்று அறிவைப்
          பாதுகாக்கவும், சமூக இரங்கல் அறிவிப்புகளை வெளியிடவும், எதிர்காலத் தலைமுறைகளுக்குத்
          தமிழ் மரபின் தொடர்ச்சியைப் பேணவும் நோக்கமாகக் கொண்டுள்ளது.)
        </p>
      </div>
    </main>
  );
}

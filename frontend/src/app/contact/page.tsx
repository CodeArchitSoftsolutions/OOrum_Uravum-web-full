import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'தொடர்பு கொள்ள | Oorum Uravum (ஊரும் உறவும்)',
  description: 'Contact the Oorum Uravum news platform (ஊரும் உறவும் செய்தி தளத்தை தொடர்பு கொள்ளுங்கள்)',
  alternates: {
    canonical: '/contact',
  },
};

export default function ContactPage() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12">
      <Breadcrumb items={[
        { label: 'Home (முகப்பு)', href: '/' },
        { label: 'Contact (தொடர்பு கொள்ள)' },
      ]} />
      <h1 className="text-3xl font-bold mb-6">Contact Us (தொடர்பு கொள்ள)</h1>
      <div className="prose prose-lg max-w-none">
        <p>
          Use the information below to contact us. (எங்களைத் தொடர்புகொள்ள கீழே உள்ள தகவல்களைப் பயன்படுத்தவும்.)
        </p>
        <h2 className="text-2xl font-semibold mt-8 mb-4">Email (மின்னஞ்சல்)</h2>
        <p>
          <a href="mailto:contact@oorumuravum.today" className="break-all">contact@oorumuravum.today</a>
        </p>
        <h2 className="text-2xl font-semibold mt-8 mb-4">Social Media (சமூக ஊடகங்கள்)</h2>
        <ul>
          <li>Facebook (ஃபேஸ்புக்): @oorumuravum</li>
          <li>Twitter (ட்விட்டர்): @oorumuravum</li>
          <li>Instagram (இன்ஸ்டாகிராம்): @oorumuravum</li>
        </ul>
      </div>
    </main>
  );
}

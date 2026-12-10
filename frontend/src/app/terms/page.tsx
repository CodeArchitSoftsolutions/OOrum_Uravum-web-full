import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Terms of Service | Oorum Uravum (ஊரும் உறவும்)',
  description: 'Oorum Uravum terms of service — rules for using the platform (ஊரும் உறவுத் தளத்தைப் பயன்படுத்துவதற்கான விதிமுறைகள்)',
  alternates: {
    canonical: '/terms',
  },
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold mb-3 border-b border-foreground/10 pb-2">{title}</h2>
      <div className="space-y-3 text-foreground/75 leading-relaxed">{children}</div>
    </section>
  );
}

export default function TermsPage() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12">
      <Breadcrumb items={[
        { label: 'Home (முகப்பு)', href: '/' },
        { label: 'Terms of Service (பயன்பாட்டு விதிமுறைகள்)' },
      ]} />
      <h1 className="text-3xl font-bold mb-2">Terms of Service (பயன்பாட்டு விதிமுறைகள்)</h1>
      <p className="text-sm text-foreground/50 mb-6">Last updated: November 2025 (கடைசியாகப் புதுப்பிக்கப்பட்டது: நவம்பர் 2025)</p>

      {/* ─── English ─── */}
      <div className="prose prose-lg max-w-none">
        <p>
          Welcome to Oorum Uravum. By accessing or using oorumuravum.com, you agree to be bound by
          these Terms of Service. If you do not agree, please do not use the platform. (ஊரும் உறவுக்கு
          வரவேற்கிறோம். oorumuravum.com-ஐ அணுகுவதன் மூலம் அல்லது பயன்படுத்துவதன் மூலம், இந்தப்
          பயன்பாட்டு விதிமுறைகளுக்கு உட்பட ஒப்புக்கொள்கிறீர்கள். ஒப்புக்கொள்ளவில்லை என்றால்,
          தயவுசெய்து தளத்தைப் பயன்படுத்த வேண்டாம்.)
        </p>

        <Section title="1. Acceptance of Terms (விதிமுறைகளை ஏற்றுக்கொள்வது)">
          <p>These terms govern your use of the website, its articles, videos, obituary notices,
          comments, and all related services (the &ldquo;Service&rdquo;). We may update these terms
          from time to time; continued use after changes constitutes acceptance. (இந்த விதிமுறைகள்
          வலைத்தளம், கட்டுரைகள், காணொளிகள், இரங்கல் அறிவிப்புகள், கருத்துகள் மற்றும் தொடர்புடைய
          சேவைகள் அனைத்திற்கும் பொருந்தும். விதிமுறைகளை அவ்வப்போது புதுப்பிக்கலாம்; மாற்றங்களுக்குப்
          பிறகும் தொடர்ந்து பயன்படுத்துவது அவற்றை ஏற்றுக்கொள்வதாகும்.)</p>
        </Section>

        <Section title="2. User Accounts (பயனர் கணக்குகள்)">
          <p>You must provide accurate information when creating an account and keep your credentials
          confidential. You are responsible for all activity under your account. Accounts that are
          inactive, fake, or used abusively may be suspended or terminated. (கணக்கை உருவாக்கும்போது
          சரியான தகவல்களை வழங்கி, உள்நுழைவு விவரங்களை ரகசியமாக வைத்திருக்க வேண்டும். உங்கள்
          கணக்கின் கீழ் நடைபெறும் அனைத்து செயல்களுக்கும் நீங்களே பொறுப்பு. செயலற்ற, போலியான அல்லது
          தவறாகப் பயன்படுத்தப்படும் கணக்குகள் இடைநிறுத்தப்படலாம் அல்லது மூடப்படலாம்.)</p>
          <p>Posting comments and submitting obituaries <strong>requires a registered account</strong>.
          You must be at least 13 years old to create an account. (கருத்து இடவும் இரங்கல் சமர்ப்பிக்கவும்
          <strong>பதிவு செய்யப்பட்ட கணக்கு தேவை</strong>. கணக்கை உருவாக்க உங்களுக்கு குறைந்தது
          13 வயது இருக்க வேண்டும்.)</p>
        </Section>

        <Section title="3. Acceptable Use (ஏற்றுக்கொள்ளத்தக்க பயன்பாடு)">
          <p>You agree not to: (பின்வருவனவற்றைச் செய்யமாட்டீர்கள் என ஒப்புக்கொள்கிறீர்கள்:)</p>
          <ul className="list-disc pl-6 space-y-1">
            <li>Post content that is unlawful, defamatory, obscene, hateful, or harassing (சட்டவிரோதமான, அவதூறான, ஆபாசமான, வெறுப்பூட்டும் அல்லது துன்புறுத்தும் உள்ளடக்கத்தைப் பதிவிடுதல்)</li>
            <li>Submit false, misleading, or unverified obituary information (தவறான, வழிதவறச் செய்யும் அல்லது சரிபார்க்கப்படாத இரங்கல் தகவல்களைச் சமர்ப்பித்தல்)</li>
            <li>Impersonate another person or misrepresent your identity (மற்றொருவரைப் போல நடிப்பது அல்லது உங்கள் அடையாளத்தைத் தவறாகக் குறிப்பிடுவது)</li>
            <li>Post spam, advertisements, or bulk unsolicited content (ஸ்பாம், விளம்பரங்கள் அல்லது கோரப்படாத பெருமளவு உள்ளடக்கத்தைப் பதிவிடுதல்)</li>
            <li>Attempt to disrupt, probe, or gain unauthorized access to the platform or its systems (தளம் அல்லது அதன் அமைப்புகளைச் சீர்குலைக்க, ஆய்வு செய்ய அல்லது அனுமதியின்றி அணுக முயற்சித்தல்)</li>
            <li>Scrape or systematically copy site content without permission (அனுமதியின்றி தள உள்ளடக்கத்தைத் திரட்டுதல் அல்லது திட்டமிட்டுப் பிரதியெடுத்தல்)</li>
            <li>Use the platform for any commercial purpose without our written consent (எழுத்துப்பூர்வ ஒப்புதலின்றி தளத்தை வணிக நோக்கத்திற்குப் பயன்படுத்துதல்)</li>
          </ul>
        </Section>

        <Section title="4. Content and Intellectual Property (உள்ளடக்கமும் அறிவுசார் சொத்துரிமையும்)">
          <p>Articles, videos, images, and other editorial content on the platform are owned by
          Oorum Uravum or its licensors and are protected by copyright. You may not reproduce,
          redistribute, or create derivative works without written permission, except for personal,
          non-commercial use with attribution. (தளத்தின் கட்டுரைகள், காணொளிகள், படங்கள் மற்றும்
          பிற தலையங்க உள்ளடக்கங்கள் ஊரும் உறவுக்கோ அதன் உரிமம் வழங்குநர்களுக்கோ சொந்தமானவை;
          அவை பதிப்புரிமையால் பாதுகாக்கப்படுகின்றன. எழுத்துப்பூர்வ அனுமதியின்றி அவற்றை மீண்டும்
          வெளியிடவோ, மறுபகிர்வு செய்யவோ அல்லது மாற்றியமைக்கவோ கூடாது; ஆதாரத்தைக் குறிப்பிட்டு
          தனிப்பட்ட, வணிகமற்ற பயன்பாட்டுக்கு மட்டும் விதிவிலக்கு உண்டு.)</p>
          <p>Content you submit (comments, obituary submissions, profile information) remains yours.
          By submitting it, you grant us a non-exclusive, worldwide, royalty-free license to host,
          display, and distribute it as part of the Service, including in the community archive.
          (நீங்கள் சமர்ப்பிக்கும் உள்ளடக்கம் (கருத்துகள், இரங்கல் சமர்ப்பிப்புகள், சுயவிவரத் தகவல்கள்)
          உங்களுடையதே. அதைச் சமர்ப்பிப்பதன் மூலம், சேவையின் ஒரு பகுதியாகவும் சமூகக் காப்பகத்திலும்
          அதைச் சேமிக்கவும், காட்டவும், பகிரவும் எங்களுக்கு உலகளாவிய, ராயல்டி இல்லாத, பிரத்தியேகமற்ற
          உரிமத்தை வழங்குகிறீர்கள்.)</p>
          <p>You retain the right to request removal of your content by contacting us. (உங்கள்
          உள்ளடக்கத்தை நீக்கக் கோரும் உரிமை உங்களுக்கு உண்டு; அதற்காக எங்களைத் தொடர்புகொள்ளவும்.)</p>
        </Section>

        <Section title="5. Obituary Submissions (இரங்கல் சமர்ப்பிப்புகள்)">
          <p>Obituary notices are published as a community service. Submitters are responsible for the
          accuracy and truthfulness of all information and for having the right to share the deceased
          person&rsquo;s details and photograph. We review all submissions before publication and may
          reject, edit, or remove submissions that do not meet these standards. Submitting an obituary
          does not create any obligation on our part beyond good-faith publication. (இரங்கல் அறிவிப்புகள்
          சமூகச் சேவையாக வெளியிடப்படுகின்றன. தகவல்களின் துல்லியம் மற்றும் உண்மைத்தன்மைக்கும்,
          மறைந்தவரின் விவரங்களையும் புகைப்படத்தையும் பகிரும் உரிமை இருப்பதற்கும் சமர்ப்பிப்பவரே
          பொறுப்பு. வெளியிடுவதற்கு முன் அனைத்தையும் மதிப்பாய்வு செய்து, தரநிலைகளைப் பூர்த்தி செய்யாத
          சமர்ப்பிப்புகளை நிராகரிக்கவோ திருத்தவோ நீக்கவோ முடியும். நல்லெண்ணத்துடன் வெளியிடுவதைத்
          தவிர, இரங்கல் சமர்ப்பிப்பு எங்கள் மீது வேறு எந்தக் கடமையையும் ஏற்படுத்தாது.)</p>
        </Section>

        <Section title="6. Moderation (உள்ளடக்க மதிப்பாய்வு)">
          <p>All comments and obituary submissions are reviewed before appearing publicly.
          We may remove content that violates these terms, is off-topic, or harms the community,
          at our discretion. Repeated violations may result in account suspension. (அனைத்துக்
          கருத்துகளும் இரங்கல் சமர்ப்பிப்புகளும் பொதுவில் தோன்றுவதற்கு முன் மதிப்பாய்வு செய்யப்படும்.
          விதிமுறைகளை மீறும், தலைப்புக்குப் பொருந்தாத அல்லது சமூகத்திற்குத் தீங்கு விளைவிக்கும்
          உள்ளடக்கத்தை எங்கள் விருப்பப்படி நீக்கலாம். மீண்டும் மீண்டும் மீறினால் கணக்கு இடைநிறுத்தப்படலாம்.)</p>
        </Section>

        <Section title="7. Disclaimer of Warranties (உத்தரவாத மறுப்பு)">
          <p>The Service is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo; without warranties of any kind,
          express or implied. We do not guarantee uninterrupted or error-free operation, and we
          are not responsible for the accuracy of user-submitted content. (சேவை “உள்ளபடியே” மற்றும்
          “கிடைக்கும் நிலையில்” எந்தவித வெளிப்படையான அல்லது மறைமுகமான உத்தரவாதமுமின்றி
          வழங்கப்படுகிறது. இடையூறில்லாத அல்லது பிழையற்ற செயல்பாட்டை நாங்கள் உறுதி செய்யவில்லை;
          பயனர்கள் சமர்ப்பிக்கும் உள்ளடக்கத்தின் துல்லியத்திற்கும் பொறுப்பல்ல.)</p>
        </Section>

        <Section title="8. Limitation of Liability (பொறுப்பு வரம்பு)">
          <p>To the maximum extent permitted by law, Oorum Uravum shall not be liable for any
          indirect, incidental, special, or consequential damages arising from your use of the
          Service, including loss of data or reliance on user-submitted content. (சட்டம் அனுமதிக்கும்
          அதிகபட்ச அளவிற்கு, சேவையைப் பயன்படுத்துவதால் ஏற்படும் மறைமுக, தற்செயலான, சிறப்பு அல்லது
          தொடர்ச்சியான சேதங்களுக்கு — தரவு இழப்பு அல்லது பயனர் சமர்ப்பித்த உள்ளடக்கத்தை நம்புவதால்
          ஏற்படும் சேதங்கள் உட்பட — ஊரும் உறவும் பொறுப்பேற்காது.)</p>
        </Section>

        <Section title="9. Third-Party Content and Links (மூன்றாம் தரப்பு உள்ளடக்கமும் இணைப்புகளும்)">
          <p>The Service may contain links to or embeds from third-party sites such as YouTube.
          We are not responsible for the content, policies, or practices of those third parties. (YouTube
          போன்ற மூன்றாம் தரப்பு தளங்களுக்கான இணைப்புகள் அல்லது உட்பொதிக்கப்பட்ட உள்ளடக்கங்கள்
          சேவையில் இருக்கலாம். அந்தத் தரப்பினரின் உள்ளடக்கம், கொள்கைகள் அல்லது நடைமுறைகளுக்கு
          நாங்கள் பொறுப்பல்ல.)</p>
        </Section>

        <Section title="10. Termination (சேவை நிறுத்தம்)">
          <p>We may suspend or terminate your access at any time for violations of these terms or
          for any reason at our discretion. Upon termination, your right to use the Service ends
          immediately; provisions that by nature should survive (such as intellectual property and
          liability) will remain in effect. (இந்த விதிமுறைகளை மீறினால் அல்லது எங்கள் விருப்பப்படி
          எந்நேரத்திலும் உங்கள் அணுகலை இடைநிறுத்தவோ முடிக்கவோ முடியும். முடிக்கப்பட்டதும் சேவையைப்
          பயன்படுத்தும் உரிமை உடனடியாக முடியும்; அறிவுசார் சொத்து மற்றும் பொறுப்பு போன்ற தொடர்ந்து
          அமலில் இருக்க வேண்டிய விதிகள் நடைமுறையில் தொடரும்.)</p>
        </Section>

        <Section title="11. Governing Law (பொருந்தும் சட்டம்)">
          <p>These terms are governed by the laws applicable in Sri Lanka, without regard to
          conflict-of-law principles. (சட்ட முரண்பாட்டுக் கொள்கைகளைக் கருத்தில் கொள்ளாமல்,
          இலங்கையில் பொருந்தும் சட்டங்களின்படி இந்த விதிமுறைகள் நிர்வகிக்கப்படும்.)</p>
        </Section>

        <Section title="12. Changes and Contact (மாற்றங்களும் தொடர்பும்)">
          <p>We may revise these terms at any time; the updated version will be posted on this page.
          Questions? Reach us through the <a href="/contact" className="text-accent-red hover:underline">Contact page</a>.
          (இந்த விதிமுறைகளை எப்போது வேண்டுமானாலும் திருத்தலாம்; புதுப்பிக்கப்பட்ட பதிப்பு இந்தப்
          பக்கத்தில் வெளியிடப்படும். கேள்விகள் உள்ளனவா? <a href="/contact" className="text-accent-red hover:underline">தொடர்புப் பக்கம்</a> மூலம் எங்களை அணுகவும்.)</p>
        </Section>
      </div>
    </main>
  );
}

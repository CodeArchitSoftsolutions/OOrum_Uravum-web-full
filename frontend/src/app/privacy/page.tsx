import type { Metadata } from 'next';
import Breadcrumb from '@/components/ui/Breadcrumb';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Privacy Policy | Oorum Uravum (ஊரும் உறவும்)',
  description: 'Oorum Uravum privacy policy — how we collect, use, and protect your information (ஊரும் உறவின் தனியுரிமைக் கொள்கை — உங்கள் தகவல்களை நாங்கள் எவ்வாறு சேகரித்து, பயன்படுத்தி, பாதுகாக்கிறோம்)',
  alternates: {
    canonical: '/privacy',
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

export default function PrivacyPage() {
  return (
    <main className="max-w-3xl mx-auto px-4 py-12">
      <Breadcrumb items={[
        { label: 'Home (முகப்பு)', href: '/' },
        { label: 'Privacy Policy (தனியுரிமைக் கொள்கை)' },
      ]} />
      <h1 className="text-3xl font-bold mb-2">Privacy Policy (தனியுரிமைக் கொள்கை)</h1>
      <p className="text-sm text-foreground/50 mb-6">Last updated: November 2025 (கடைசியாகப் புதுப்பிக்கப்பட்டது: நவம்பர் 2025)</p>

      {/* ─── English ─── */}
      <div className="prose prose-lg max-w-none">
        <p>
          Oorum Uravum (&ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;the platform&rdquo;) respects your privacy.
          This policy explains what information we collect when you use oorumuravum.com,
          how we use it, and the choices you have. (ஊரும் உறவும் உங்கள் தனியுரிமையை மதிக்கிறது.
          oorumuravum.com-ஐப் பயன்படுத்தும்போது நாங்கள் சேகரிக்கும் தகவல்கள், அவற்றை எப்படிப்
          பயன்படுத்துகிறோம், உங்களிடம் உள்ள தேர்வுகள் என்ன என்பதை இந்தக் கொள்கை விளக்குகிறது.)
        </p>

        <Section title="1. Information We Collect (நாங்கள் சேகரிக்கும் தகவல்கள்)">
          <p><strong>Account information (கணக்கு தகவல்).</strong> When you register or sign in, we collect your name, email address,
          and — if you provide it in your profile — phone number, address, and avatar photo.
          If you sign in with Google, we receive your name, email, and profile picture from Google. (நீங்கள் பதிவு செய்யும்போது அல்லது உள்நுழையும்போது, உங்கள் பெயர், மின்னஞ்சல் முகவரி, சுயவிவரத்தில் அளித்தால் தொலைபேசி எண், முகவரி, சுயவிவரப் படம் ஆகியவற்றைச் சேகரிக்கிறோம். Google மூலம் உள்நுழைந்தால், உங்கள் பெயர், மின்னஞ்சல் மற்றும் சுயவிவரப் படத்தை Google-இடமிருந்து பெறுகிறோம்.)</p>
          <p><strong>Content you submit (நீங்கள் சமர்ப்பிக்கும் உள்ளடக்கம்).</strong> Comments you post on articles (display name and comment text)
          and obituaries you submit (the deceased person&rsquo;s name, life details, tribute text, and photo,
          plus your name and email as the submitter). (கட்டுரைகளில் நீங்கள் இடும் கருத்துகள் (காட்டப்படும் பெயர் மற்றும் கருத்து உரை), மேலும் நீங்கள் சமர்ப்பிக்கும் இரங்கல் அறிவிப்புகள் (மறைந்தவரின் பெயர், வாழ்க்கை விவரங்கள், அஞ்சலி உரை மற்றும் படம், அத்துடன் சமர்ப்பிப்பவரான உங்கள் பெயர் மற்றும் மின்னஞ்சல்).)</p>
          <p><strong>Usage data (பயன்பாட்டுத் தரவு).</strong> We record basic visit information such as pages viewed,
          browser type, and approximate activity through our own visitor statistics and Google Analytics. (பார்வையிட்ட பக்கங்கள், உலாவி வகை மற்றும் தோராயமான செயல்பாடு போன்ற அடிப்படை வருகைத் தகவல்களை எங்கள் பார்வையாளர் புள்ளிவிவரங்கள் மற்றும் Google Analytics மூலம் பதிவு செய்கிறோம்.)</p>
        </Section>

        <Section title="2. How We Use Your Information (உங்கள் தகவலை நாங்கள் எப்படிப் பயன்படுத்துகிறோம்)">
          <ul className="list-disc pl-6 space-y-1">
            <li>To create and manage your account and keep you signed in (உங்கள் கணக்கை உருவாக்கி நிர்வகிக்கவும், உங்களை உள்நுழைந்த நிலையில் வைத்திருக்கவும்)</li>
            <li>To publish your comments and obituary submissions after review (மதிப்பாய்வுக்குப் பிறகு உங்கள் கருத்துகளையும் இரங்கல் சமர்ப்பிப்புகளையும் வெளியிடவும்)</li>
            <li>To display your profile activity (your comments and submitted obituaries) on your profile page (உங்கள் கருத்துகள் மற்றும் சமர்ப்பித்த இரங்கல்களைச் சுயவிவரப் பக்கத்தில் காட்டவும்)</li>
            <li>To send account-related emails such as verification codes (சரிபார்ப்புக் குறியீடுகள் போன்ற கணக்கு தொடர்பான மின்னஞ்சல்களை அனுப்பவும்)</li>
            <li>To understand how the site is used and improve it (தளம் எவ்வாறு பயன்படுத்தப்படுகிறது என்பதைப் புரிந்துகொண்டு மேம்படுத்தவும்)</li>
          </ul>
        </Section>

        <Section title="3. Comments and Obituaries (கருத்துகள் மற்றும் இரங்கல்கள்)">
          <p>Posting comments and submitting obituaries <strong>requires an account</strong>.
          Your display name comes from your registered profile — you cannot post anonymously. (கருத்து இடுவதற்கும் இரங்கல் சமர்ப்பிப்பதற்கும் <strong>கணக்கு தேவை</strong>. காட்டப்படும் பெயர் உங்கள் பதிவு செய்யப்பட்ட சுயவிவரத்திலிருந்து பெறப்படுகிறது; அநாமதேயமாகப் பதிவிட முடியாது.)</p>
          <p>All comments and obituary submissions are reviewed by our team before they appear publicly.
          Submissions that are inappropriate, defamatory, or off-topic may be rejected or removed. (அனைத்துக் கருத்துகளும் இரங்கல் சமர்ப்பிப்புகளும் பொதுவில் வெளியிடப்படுவதற்கு முன் எங்கள் குழுவால் மதிப்பாய்வு செய்யப்படும். பொருத்தமற்ற, அவதூறான அல்லது தலைப்புக்குப் பொருந்தாதவை நிராகரிக்கப்படலாம் அல்லது நீக்கப்படலாம்.)</p>
          <p>Obituary notices are a community service. Please submit only truthful information about the deceased
          and ensure you have the right to share the details and photo provided. (இரங்கல் அறிவிப்புகள் ஒரு சமூகச் சேவை. மறைந்தவர் பற்றிய உண்மையான தகவல்களை மட்டும் சமர்ப்பிக்கவும்; விவரங்களையும் படத்தையும் பகிர உங்களுக்கு உரிமை இருப்பதை உறுதிப்படுத்தவும்.)</p>
        </Section>

        <Section title="4. Cookies and Local Storage (குக்கீகள் மற்றும் உள்ளகச் சேமிப்பு)">
          <p>We keep you signed in with a secure, HttpOnly session cookie that browser scripts
          cannot read, and we use browser local storage only for non-sensitive preferences such as
          your theme choice. These stay on your device and are not shared with advertisers. You can
          clear them at any time through your browser settings, though you will need to sign in
          again. (உங்களை உள்நுழைந்த நிலையில் வைத்திருக்க பாதுகாப்பான HttpOnly அமர்வு குக்கீயைப்
          பயன்படுத்துகிறோம்; இது உலாவி நிரல்களால் படிக்க முடியாது. தீம் விருப்பம் போன்ற sensitive
          அல்லாத விருப்பங்களுக்கு மட்டும் உள்ளகச் சேமிப்பைப் பயன்படுத்துகிறோம். இவை உங்கள் சாதனத்திலேயே
          இருக்கும்; விளம்பரதாரர்களுடன் பகிரப்படாது. உலாவி அமைப்புகள் மூலம் எப்போது வேண்டுமானாலும்
          அழிக்கலாம்; அதன் பிறகு மீண்டும் உள்நுழைய வேண்டும்.)</p>
        </Section>

        <Section title="5. Third-Party Services (மூன்றாம் தரப்புச் சேவைகள்)">
          <ul className="list-disc pl-6 space-y-1">
            <li><strong>Google:</strong> If you choose &ldquo;Sign in with Google&rdquo;, Google handles the
              authentication and shares your basic profile (name, email, picture) with us, subject to
              Google&rsquo;s own privacy policy. (நீங்கள் “Google மூலம் உள்நுழை” என்பதைத் தேர்ந்தெடுத்தால், அங்கீகாரத்தை Google கையாளும்; அதன் தனியுரிமைக் கொள்கைக்கு உட்பட்டு உங்கள் அடிப்படை சுயவிவரத்தை (பெயர், மின்னஞ்சல், படம்) எங்களுடன் பகிரும்.)</li>
            <li><strong>Google Analytics:</strong> We use it to measure site traffic. It sets cookies and
              collects usage data as described in Google&rsquo;s privacy policy. (தளப் பார்வையாளர் போக்கை அளவிட இதைப் பயன்படுத்துகிறோம். இது குக்கீகளை அமைத்து, Google-இன் தனியுரிமைக் கொள்கையில் விளக்கப்பட்டுள்ளபடி பயன்பாட்டுத் தரவைச் சேகரிக்கிறது.)</li>
            <li><strong>YouTube:</strong> Video pages may embed YouTube players; YouTube may set cookies
              and collect data under its own policy when videos load. (காணொளிப் பக்கங்களில் YouTube இயக்கிகள் உட்பொதிக்கப்படலாம்; காணொளிகள் ஏற்றப்படும்போது YouTube தனது கொள்கையின்படி குக்கீகளை அமைத்து தரவுகளைச் சேகரிக்கலாம்.)</li>
          </ul>
        </Section>

        <Section title="6. Data Security and Retention (தரவு பாதுகாப்பும் தக்கவைப்பும்)">
          <p>We use reasonable technical measures — including encrypted connections (HTTPS), hashed passwords,
          and access controls — to protect your information. No method of transmission or storage is
          completely secure, however. (உங்கள் தகவல்களைப் பாதுகாக்க குறியாக்கப்பட்ட இணைப்புகள் (HTTPS), ஹேஷ் செய்யப்பட்ட கடவுச்சொற்கள் மற்றும் அணுகல் கட்டுப்பாடுகள் உள்ளிட்ட பொருத்தமான தொழில்நுட்ப நடவடிக்கைகளைப் பயன்படுத்துகிறோம். இருப்பினும், எந்தத் தகவல் பரிமாற்றமோ சேமிப்பு முறையோ முற்றிலும் பாதுகாப்பானதல்ல.)</p>
          <p>We keep your account data while your account is active. Comments and obituaries remain published
          as part of the community archive unless removed. You may request deletion of your account and
          associated personal data by contacting us. (உங்கள் கணக்கு செயலில் இருக்கும் வரை அதன் தரவைப் பாதுகாக்கிறோம். நீக்கப்படாவிட்டால், கருத்துகளும் இரங்கல்களும் சமூகக் காப்பகத்தின் ஒரு பகுதியாக வெளியிடப்பட்டிருக்கும். உங்கள் கணக்கையும் அதனுடன் தொடர்புடைய தனிப்பட்ட தரவையும் நீக்க எங்களைத் தொடர்புகொண்டு கோரலாம்.)</p>
        </Section>

        <Section title="7. Your Rights and Choices (உங்கள் உரிமைகளும் தேர்வுகளும்)">
          <ul className="list-disc pl-6 space-y-1">
            <li><strong>View and edit (பார்வையிடவும் திருத்தவும்):</strong> You can view and update your name, phone, and address anytime on your profile page. (உங்கள் சுயவிவரப் பக்கத்தில் பெயர், தொலைபேசி எண் மற்றும் முகவரியை எப்போது வேண்டுமானாலும் பார்க்கவும் புதுப்பிக்கவும் முடியும்.)</li>
            <li><strong>Comments and obituaries (கருத்துகளும் இரங்கல்களும்):</strong> Your activity is listed on your profile page. (உங்கள் செயல்பாடுகள் சுயவிவரப் பக்கத்தில் பட்டியலிடப்படும்.)</li>
            <li><strong>Deletion (நீக்கம்):</strong> Contact us to request account deletion or removal of specific content. (கணக்கையோ குறிப்பிட்ட உள்ளடக்கத்தையோ நீக்கக் கோர எங்களைத் தொடர்புகொள்ளவும்.)</li>
            <li><strong>Analytics opt-out (பகுப்பாய்விலிருந்து விலகுதல்):</strong> You can block or delete Google Analytics cookies via your browser or a browser extension. (உலாவி அல்லது உலாவி நீட்டிப்பு மூலம் Google Analytics குக்கீகளைத் தடுக்கவோ நீக்கவோ முடியும்.)</li>
          </ul>
        </Section>

        <Section title="8. Children's Privacy (குழந்தைகளின் தனியுரிமை)">
          <p>The platform is not directed at children under 13, and we do not knowingly collect personal
          information from them. If you believe a child has provided us information, please contact us. (இந்தத் தளம் 13 வயதுக்குக் குறைந்த குழந்தைகளை நோக்கமாகக் கொண்டதல்ல; அவர்களிடமிருந்து தனிப்பட்ட தகவல்களைத் தெரிந்தே சேகரிப்பதில்லை. குழந்தை எங்களுக்குத் தகவல் வழங்கியுள்ளதாக நீங்கள் கருதினால், எங்களைத் தொடர்புகொள்ளவும்.)</p>
        </Section>

        <Section title="9. Changes to This Policy (இந்தக் கொள்கையில் மாற்றங்கள்)">
          <p>We may update this policy from time to time. Changes will be posted on this page with a revised
          date. Continued use of the site after changes means you accept the updated policy. (இந்தக் கொள்கையை அவ்வப்போது புதுப்பிக்கலாம். மாற்றங்கள் புதுப்பிக்கப்பட்ட தேதியுடன் இந்தப் பக்கத்தில் வெளியிடப்படும். மாற்றங்களுக்குப் பிறகும் தளத்தைத் தொடர்ந்து பயன்படுத்துவது, புதுப்பிக்கப்பட்ட கொள்கையை ஏற்றுக்கொள்வதைக் குறிக்கும்.)</p>
        </Section>

        <Section title="10. Contact Us (எங்களைத் தொடர்புகொள்ள)">
          <p>Questions about this policy or your data? Reach us through the <a href="/contact" className="text-accent-red hover:underline">Contact page</a>. (இந்தக் கொள்கை அல்லது உங்கள் தரவு குறித்த கேள்விகளுக்கு, <a href="/contact" className="text-accent-red hover:underline">தொடர்புப் பக்கம்</a> மூலம் எங்களை அணுகவும்.)</p>
        </Section>
      </div>
    </main>
  );
}

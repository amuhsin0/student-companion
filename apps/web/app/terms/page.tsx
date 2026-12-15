import Link from 'next/link';
import { Contact, LegalPage, MIN_AGE } from '@/components/legal-page';
import { getI18n, titleFor } from '@/lib/i18n/server';

export const generateMetadata = () => titleFor((t) => t.meta.terms);

export default async function Terms() {
  const { t } = await getI18n();
  return (
    <LegalPage title={t.meta.terms}>
      <p>
        These terms apply when you use ZANORA. By signing in, you agree to them and to the{' '}
        <Link href="/privacy" className="text-blue underline">privacy policy</Link>. Questions: <Contact />.
      </p>

      <h2>Who can use it</h2>
      <p>
        You must be {MIN_AGE} or older. If the law where you live sets a higher age for agreeing to this on your own, a parent or guardian must agree for you.
        You sign in with your own Google account and are responsible for what happens in it.
      </p>

      <h2>Your content</h2>
      <p>
        What you add stays yours. You allow us to store and process it only to run the service for you, for example to show it to you, to plan your studies,
        and to send passages to the AI model when you ask a question. Only upload materials you have the right to use.
      </p>

      <h2>The AI Tutor</h2>
      <p>
        The tutor’s answers are written by an AI model and can be wrong or incomplete. Check them against your course materials and your lecturers, and follow
        your school’s or university’s rules on using AI in your work. Your lecturers may limit the tutor to hints, or turn it off, for their courses.
      </p>

      <h2>Fair use</h2>
      <ul>
        <li>Don’t upload anything illegal, harmful or that breaks someone else’s rights.</li>
        <li>Don’t try to get into other people’s accounts or data, overload the service, or get around its limits.</li>
        <li>Don’t use the service to harass anyone.</li>
      </ul>
      <p>We may suspend or close accounts that break these rules.</p>

      <h2>The service</h2>
      <p>
        We work to keep ZANORA running and your data safe, but we provide it as it is, without guarantees that it will always be available or
        free of errors. We may change features, set limits (such as on AI use), or stop the service; if we stop it, we will tell you in advance where we can so
        you can download your data. Nothing in these terms limits rights you have by law that cannot be limited.
      </p>

      <h2>Leaving</h2>
      <p>You can stop at any time and delete your account in Settings, which deletes your data as the privacy policy describes.</p>

      <h2>Changes</h2>
      <p>If we change these terms, we update the date at the top, and for important changes we tell you in the app first.</p>
    </LegalPage>
  );
}

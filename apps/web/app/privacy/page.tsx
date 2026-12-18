import Link from 'next/link';
import { Contact, LegalPage, MIN_AGE } from '@/components/legal-page';
import { getI18n, titleFor } from '@/lib/i18n/server';

export const generateMetadata = () => titleFor((t) => t.meta.privacy);

export default async function Privacy() {
  const { t } = await getI18n();
  return (
    <LegalPage title={t.meta.privacy}>
      <p>
        ZANORA helps you plan your studies, keep notes and flashcards, and ask an AI tutor about your course materials. This page explains what
        we keep about you, why, who else handles it, and what you can do about it. “We” means the people who run this service. Questions or requests: <Contact />.
      </p>

      <h2>What we keep</h2>
      <ul>
        <li><b>From your Google account</b>, when you sign in: your name, email address and Google account ID. We never see your Google password.</li>
        <li><b>What you add</b>: courses, topics, exams and deadlines, your study plan and free hours, notes, flashcards, quizzes, mistakes, topic progress, files you upload, and your AI Tutor conversations.</li>
        <li><b>Sign-in records</b>: for each device you sign in on, when you signed in, its IP address and browser name, so you can sign out everywhere and we can spot misuse.</li>
        <li><b>Phone notifications</b>: if you turn them on, the address your browser’s push service (Google, Apple, Mozilla or Microsoft) gave that device, so we can send it reminders and messages. Notifications pass through that service. Turning them off or signing out deletes it.</li>
        <li><b>Daily email</b>: when you have notifications you haven’t read, we email a summary of them to the address you sign in with, at most once a day. It’s on unless you turn it off, in Settings or with the link in any of the emails. The emails are sent through Google’s Gmail.</li>
        <li><b>Admin actions</b>: when an admin or lecturer changes a course or membership, an audit log records who did it, when, and from which IP address.</li>
        <li><b>AI use</b>: how many AI tokens each question used, to keep costs within limits. Your IP address is also counted briefly to limit abuse.</li>
      </ul>
      <p>We use only the cookies needed to keep you signed in. There are no advertising or tracking cookies, and we don’t sell your data or use it for advertising.</p>

      <h2>Why</h2>
      <p>
        To provide the service you signed up for (your account, your plan, your study materials and the tutor), to keep it secure, and to keep AI costs under control.
        In data-protection terms, this is necessary to provide the service to you, and in our legitimate interest in keeping it safe.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li><b>In your personal study space</b>, only you.</li>
        <li><b>If a university adds you</b>, its admins and your lecturers can see that you are a member, which of its courses you are enrolled on, and the course content they publish. They cannot read your notes, flashcards, plan, progress or AI Tutor conversations.</li>
        <li>
          <b>Services that run the app for us</b>: Google (sign-in, Gmail for the daily email, and the Gemini AI model that writes the tutor’s answers), Vercel (the website), Render (the server)
          and Neon (the database). They handle data only to provide their service, and some may do so outside your country.
        </li>
      </ul>

      <h2>The AI Tutor</h2>
      <p>
        When you ask a question, the question, the most relevant passages from your course materials and your recent messages in that conversation are sent to
        Google’s Gemini API to write the answer, under Google’s terms for that API. Please don’t put personal or sensitive information in your questions.
        AI answers can be wrong: check them against your materials and your lecturers.
      </p>

      <h2>How long we keep it</h2>
      <p>
        Until you delete it or your account. Deleting your account (Settings › Delete my account) removes your account and your data from the live database at
        once. Copies can stay in the database provider’s backups for a short time before they expire.
      </p>

      <h2>Your rights</h2>
      <ul>
        <li><b>See a copy</b>: Settings › Download my data.</li>
        <li><b>Correct it</b>: change your name in Settings, and edit anything you added.</li>
        <li><b>Delete it</b>: delete items one by one, or your whole account in Settings.</li>
        <li><b>Anything else</b>, such as an objection or a question about your data: write to <Contact />.</li>
      </ul>
      <p>You can also complain to the data-protection authority where you live.</p>

      <h2>Age</h2>
      <p>
        You must be {MIN_AGE} or older to use ZANORA. If the law where you live sets a higher age for agreeing to this on your own (up to 16 in
        some European countries), a parent or guardian must agree for you. If we learn that someone under {MIN_AGE} has an account, we delete it.
      </p>

      <h2>Changes</h2>
      <p>If we change this policy, we update the date at the top, and for important changes we tell you in the app. See also the <Link href="/terms" className="text-blue underline">terms of use</Link>.</p>
    </LegalPage>
  );
}

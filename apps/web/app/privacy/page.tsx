import Link from 'next/link';
import { Contact, LegalPage, MIN_AGE } from '@/components/legal-page';
import { getI18n, titleFor } from '@/lib/i18n/server';

export const generateMetadata = () => titleFor((t) => t.meta.privacy);

export default async function Privacy() {
  const { t } = await getI18n();
  return (
    <LegalPage title={t.meta.privacy}>
      <p>
        ZANORA helps you plan your studies and keep your courses, notes, photos, voice recordings and flashcards together. This page explains what
        we keep about you, why, who else handles it, and what you can do about it. “We” means the people who run this service. Questions or requests: <Contact />.
      </p>

      <h2>What we keep</h2>
      <ul>
        <li><b>From your Google account</b>, when you sign in: your name, email address and Google account ID. We never see your Google password.</li>
        <li><b>What you add</b>: your university or school, college, year and departments, a goal and a profile photo if you want one, courses, topics, exams and deadlines, how an exam went and its mark if you say so, your study plan and free hours, notes, flashcards, quizzes, mistakes, topic progress, photos, voice recordings and files.</li>
        <li><b>Microphone</b>: the app records sound only while you are recording. Until a recording is saved to your account, a copy stays on your device so that it isn’t lost.</li>
        <li><b>On your device</b>: so the app works without the internet, your phone or computer keeps the app’s pages, what it last loaded, files you opened or chose to keep offline (up to 300 MB), changes you made and files you added offline until they upload, and your name and email. It stays on that device, and signing out deletes it.</li>
        <li><b>Sign-in records</b>: for each device you sign in on, when you signed in, its IP address and browser name, so you can sign out everywhere and we can spot misuse.</li>
        <li><b>Phone notifications</b>: if you turn them on, the address your browser’s push service (Google, Apple, Mozilla or Microsoft) gave that device, so we can send it reminders and messages. Notifications pass through that service. Turning them off or signing out deletes it.</li>
        <li><b>Daily email</b>: when you have notifications you haven’t read, we email a summary of them to the address you sign in with, at most once a day. It’s on unless you turn it off, in Settings or with the link in any of the emails. The emails are sent through Google’s Gmail.</li>
        <li><b>Admin actions</b>: when an admin or lecturer changes a course or membership, an audit log records who did it, when, and from which IP address.</li>
        <li><b>Earlier AI Tutor conversations</b>: the AI Tutor is turned off. If you used it before, your conversations are still kept with your account, and are deleted with it. Nothing is sent to an AI service now.</li>
        <li><b>Problem reports</b>: when something breaks in the app, it tells us what broke, on which page, and the kind of phone or browser, so we can fix it. The report doesn’t say who you are, and we take out what you wrote before saving it. It’s deleted 30 days after the problem last happens.</li>
        <li><b>Protection against misuse</b>: your IP address is counted briefly to limit abuse.</li>
      </ul>
      <p>We use only the cookies needed to keep you signed in. There are no advertising or tracking cookies, and we don’t sell your data or use it for advertising.</p>

      <h2>Why</h2>
      <p>
        To provide the service you signed up for (your account, your plan and your study materials) and to keep it secure.
        In data-protection terms, this is necessary to provide the service to you, and in our legitimate interest in keeping it safe.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li><b>In your personal study space</b>, only you.</li>
        <li><b>If a university adds you</b>, its admins and your lecturers can see that you are a member, which of its courses you are enrolled on, and the course content they publish. They cannot see your profile photo, exam ratings and marks, notes, photos, recordings, flashcards, plan or progress.</li>
        <li>
          <b>Services that run the app for us</b>: Google (sign-in, and Gmail for the daily email), Vercel (the website and the server) and Neon (the database, and the private
          storage that holds your photos, recordings and files). They handle data only to provide their service, and some may do so outside your country.
        </li>
      </ul>

      <h2>Recording other people</h2>
      <p>
        A recording of a class also holds other people’s voices, and a photo can show them. Ask your lecturer before you record, and follow your university’s or
        school’s rules and the law where you live. Recordings and photos you add are only for you: nobody else can open them.
      </p>

      <h2>How long we keep it</h2>
      <p>
        Until you delete it or your account. Deleting your account (Settings › Delete my account) removes your account and your data from the live database at
        once. Photos, recordings and files you delete, or that go with your account, are cleared from the file storage soon after, normally within the hour. A
        copy of the whole database is made every night and kept for 14 days, in case something needs to be put back, so what you delete is
        gone from those copies too within 14 days.
      </p>

      <h2>Your rights</h2>
      <ul>
        <li><b>Keep a copy</b>: Settings › Backup and restore saves a file with everything you added, which the app can read back in.</li>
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

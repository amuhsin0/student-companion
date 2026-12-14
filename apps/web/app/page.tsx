import { BookOpen, Bot, CalendarCheck, Layers } from 'lucide-react';
import Link from 'next/link';
import { MIN_AGE, PublicFrame } from '@/components/legal-page';

/** The public home page: what the app is, and the way in. Signed-in people go straight on with Open the app. */
const FEATURES = [
  { icon: CalendarCheck, title: 'A study plan that fits your week', text: 'Add your exams and free hours, and My Planner fills them with study sessions, moving them when life gets in the way.' },
  { icon: Bot, title: 'An AI tutor for your own materials', text: 'Ask about your notes and slides. It answers from them, shows the page it used, and can give hints instead of answers.' },
  { icon: Layers, title: 'Notes, flashcards and quizzes', text: 'Keep everything for a course in one place, with flashcards that come back just before you’d forget them.' },
  { icon: BookOpen, title: 'Courses and progress', text: 'Track topics as you learn them and see how ready you are for each exam.' },
];

export default function Home() {
  return (
    <PublicFrame>
      <section className="py-6 text-center">
        <img src="/logo.png" alt="ZANORA" width={560} height={480} className="mx-auto mb-8 h-auto w-56 rounded-3xl bg-white p-4 sm:w-64" />
        <h1 className="text-3xl font-semibold text-ink sm:text-4xl">Study smarter, one week at a time</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted">ZANORA plans your studying, keeps your notes and flashcards, and answers your questions from your own course materials.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/sign-in" className="btn-primary px-5 py-2.5">Get started with Google</Link>
          <Link href="/dashboard" className="btn-ghost px-5 py-2.5">Open the app</Link>
        </div>
        <p className="mt-3 text-xs text-muted">Free to use. For students aged {MIN_AGE} and over.</p>
      </section>
      <section className="mt-8 grid gap-4 sm:grid-cols-2">
        {FEATURES.map((f) => (
          <div key={f.title} className="rounded-2xl border border-line bg-surface p-5">
            <f.icon size={20} className="text-blue" aria-hidden />
            <h2 className="mt-2 font-semibold text-ink">{f.title}</h2>
            <p className="mt-1 text-sm text-muted">{f.text}</p>
          </div>
        ))}
      </section>
    </PublicFrame>
  );
}

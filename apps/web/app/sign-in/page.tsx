import { BookOpen, CalendarCheck, Check, CheckCircle2, Flame, Sparkles, Trophy } from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Suspense } from 'react';
import { MIN_AGE } from '@/components/legal-page';
import { RotatingWord } from './rotating-word';
import { SignInForm } from './sign-in-form';

export const metadata = { title: 'Welcome' };

const PROMISES = [
  { icon: CalendarCheck, text: 'A study plan that fits around your week' },
  { icon: Sparkles, text: 'An AI tutor that answers from your own notes' },
  { icon: BookOpen, text: 'Notes, flashcards and quizzes in one place' },
];

/** Little lights that drift up through the panel: left %, delay, duration, size. */
const SPARKS: [number, number, number, number][] = [
  [8, 0, 7, 4], [18, 2.4, 9, 3], [31, 4.8, 8, 5], [44, 1.2, 10, 3], [57, 3.6, 7, 4],
  [66, 6, 9, 3], [74, 0.8, 8, 5], [83, 5.2, 11, 3], [91, 2.8, 7, 4], [52, 7.2, 9, 3],
];

/** Sets CSS custom properties (delay, duration, tilt) the welcome animations read. */
const v = (vars: Record<string, string>) => vars as CSSProperties;

/** The welcome page: a lively panel about the app beside the way in. On phones the panel sits above, shorter. */
export default function SignIn() {
  return (
    <main className="grid min-h-dvh overflow-x-hidden bg-bg-subtle lg:grid-cols-[1.1fr_1fr]">
      <section className="relative overflow-hidden bg-gradient-to-br from-navy via-[#1e3a8a] to-blue px-6 py-10 text-white sm:px-12 lg:flex lg:flex-col lg:justify-between lg:py-14">
        {/* Slowly drifting coloured light */}
        <div aria-hidden className="welcome-drift pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-white/10 blur-3xl" />
        <div aria-hidden className="welcome-drift pointer-events-none absolute -bottom-32 -left-20 size-[28rem] rounded-full bg-[#7c3aed]/35 blur-3xl" style={v({ '--t': '24s' })} />
        <div aria-hidden className="welcome-drift pointer-events-none absolute left-1/3 top-1/2 size-72 rounded-full bg-[#06b6d4]/20 blur-3xl" style={v({ '--t': '30s' })} />
        {/* A faint dotted grid, fading out towards the bottom */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.15] [background-image:radial-gradient(rgb(255_255_255)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
        />
        {/* Rising sparks */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3">
          {SPARKS.map(([left, d, t, size], i) => (
            <span
              key={i}
              className="welcome-twinkle absolute bottom-0 rounded-full bg-white shadow-[0_0_8px_2px_rgb(255_255_255/0.5)]"
              style={{ left: `${left}%`, width: size, height: size, ...v({ '--d': `${d}s`, '--t': `${t}s` }) }}
            />
          ))}
        </div>

        <Link href="/" className="welcome-rise relative inline-flex items-center gap-2.5 font-semibold">
          <span className="grid size-9 place-items-center rounded-xl bg-white/15 ring-1 ring-white/25">
            <BookOpen size={18} aria-hidden />
          </span>
          AI Student Companion
        </Link>

        <div className="relative mt-10 max-w-lg lg:mt-0">
          <p className="welcome-rise text-sm font-medium text-blue-soft" style={v({ '--d': '100ms' })}>
            Hello, and welcome <span className="welcome-wave" aria-hidden>👋</span>
          </p>
          <h1 className="welcome-rise mt-3 text-3xl font-semibold leading-tight sm:text-4xl lg:text-[2.75rem]" style={v({ '--d': '200ms' })}>
            Make studying feel
            <br />
            <RotatingWord words={['calmer.', 'clearer.', 'smarter.', 'lighter.', 'yours.']} />
          </h1>
          <p className="welcome-rise mt-4 text-base text-white/80 sm:text-lg" style={v({ '--d': '320ms' })}>
            Plan your week, keep everything for your courses together, and get help whenever you’re stuck.
          </p>
          <ul className="mt-8 hidden space-y-3 sm:block">
            {PROMISES.map((p, i) => (
              <li key={p.text} className="welcome-rise flex items-center gap-3 text-white/90" style={v({ '--d': `${450 + i * 120}ms` })}>
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <p.icon size={16} aria-hidden />
                </span>
                {p.text}
              </li>
            ))}
          </ul>
        </div>

        {/* A glimpse of the app: today's plan ticking itself off, with floating badges around it */}
        <div aria-hidden className="welcome-rise relative mt-12 hidden lg:block" style={v({ '--d': '800ms' })}>
          <div className="welcome-bob relative max-w-sm rounded-2xl bg-white/10 p-4 ring-1 ring-white/20 backdrop-blur" style={v({ '--t': '7s' })}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-white/60">Today</p>
              <p className="text-xs text-white/60">Tue</p>
            </div>
            <ul className="mt-3 space-y-2.5 text-sm">
              <li className="flex items-center gap-2.5">
                <CheckCircle2 size={16} className="text-[#86efac]" />
                <span className="text-white/60 line-through">Biology · cell structure</span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="welcome-tick relative grid size-4 place-items-center rounded-full border-2">
                  <Check size={10} strokeWidth={4} className="welcome-check text-navy" />
                </span>
                <span className="welcome-strike">Physics · forces, 45 min</span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="size-4 rounded-full border-2 border-white/60" />
                12 flashcards to review
              </li>
            </ul>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/15">
              <div className="welcome-bar h-full rounded-full bg-gradient-to-r from-[#86efac] to-[#5eead4]" />
            </div>
          </div>

          <div className="welcome-bob absolute -top-7 left-72 flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-navy shadow-lg" style={v({ '--t': '5s', '--d': '-1s', '--tilt': '4deg' })}>
            <Flame size={14} className="text-[#f97316]" /> 5-day streak
          </div>
          <div className="welcome-bob absolute -bottom-5 left-60 flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-navy shadow-lg" style={v({ '--t': '6s', '--d': '-3s', '--tilt': '-3deg' })}>
            <Trophy size={14} className="text-[#eab308]" /> Quiz 9/10
          </div>
          <div className="welcome-bob absolute -right-2 top-6 hidden max-w-[13rem] rounded-2xl rounded-bl-sm bg-white/95 px-3 py-2 text-xs text-navy shadow-lg xl:block" style={v({ '--t': '6.5s', '--d': '-2s' })}>
            <p className="flex items-center gap-1 font-semibold text-[#7c3aed]"><Sparkles size={12} /> AI Tutor</p>
            <p className="mt-0.5">Hint: what does F = ma tell you about the trolley?</p>
            <p className="welcome-typing mt-1 flex gap-1"><span className="size-1.5 rounded-full bg-[#7c3aed]" /><span className="size-1.5 rounded-full bg-[#7c3aed]" /><span className="size-1.5 rounded-full bg-[#7c3aed]" /></p>
          </div>
        </div>
      </section>

      <section className="flex items-center justify-center px-6 py-12 sm:px-10">
        <div className="w-full max-w-sm">
          <h2 className="welcome-slide text-2xl font-semibold text-ink" style={v({ '--d': '250ms' })}>Let’s get you started</h2>
          <p className="welcome-slide mt-2 text-sm leading-relaxed text-muted" style={v({ '--d': '350ms' })}>
            Sign in with your Google (Gmail) account. New here? The same button makes your account, free, in a few seconds.
          </p>
          <div className="welcome-slide" style={v({ '--d': '450ms' })}>
            <Suspense>
              <SignInForm />
            </Suspense>
          </div>
          <p className="welcome-slide mt-4 flex items-center justify-center gap-1.5 text-xs text-muted" style={v({ '--d': '550ms' })}>
            <CheckCircle2 size={14} className="text-success" aria-hidden />
            Everything you save stays in your account for next time.
          </p>
          <p className="welcome-slide mt-10 border-t border-line pt-5 text-xs leading-relaxed text-muted" style={v({ '--d': '650ms' })}>
            By continuing, you agree to the <Link href="/terms" className="underline hover:text-ink">terms of use</Link> and the{' '}
            <Link href="/privacy" className="underline hover:text-ink">privacy policy</Link>, and confirm you are {MIN_AGE} or older (or have a parent or
            guardian’s agreement where your country requires it).
          </p>
        </div>
      </section>
    </main>
  );
}

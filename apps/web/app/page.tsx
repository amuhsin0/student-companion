import {
  ArrowRight, Bell, BookOpen, CalendarCheck, Check, CheckCircle2, Download, Flame, GraduationCap, Layers, LineChart,
  ShieldCheck, Sparkles, Trophy,
} from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { MIN_AGE, SiteFooter, SiteHeader } from '@/components/legal-page';
import { RevealObserver } from '@/components/reveal';
import { Star } from '@/components/ui';

/** Sets CSS custom properties (delay, duration, tilt) that the animations read. */
const v = (vars: Record<string, string>) => vars as CSSProperties;

const FEATURES = [
  { icon: CalendarCheck, tone: 'tone-blue', title: 'A study plan that fits your week', text: 'Add your exams and free hours. My Planner fills them with study sessions, and moves them when life gets in the way.' },
  { icon: Sparkles, tone: 'tone-violet', title: 'An AI tutor for your own materials', text: 'Ask about your notes and slides. It answers from them, shows the page it used, and can give hints instead of answers.' },
  { icon: Layers, tone: 'tone-emerald', title: 'Notes, flashcards and quizzes', text: 'Everything for a course in one place, with flashcards that come back just before you’d forget them.' },
  { icon: LineChart, tone: 'tone-amber', title: 'Courses and progress', text: 'Track topics as you learn them, see your study days, and know how ready you are for each exam.' },
];

const STEPS = [
  { title: 'Sign in with Google', text: 'One button makes your free account. No new password to remember.' },
  { title: 'Add courses and deadlines', text: 'Your exams, assignments and free hours, or the courses your university already set up.' },
  { title: 'Follow the plan, ask when stuck', text: 'Tick off sessions, review your flashcards, and ask the tutor about your materials.' },
];

const PILLARS = [
  { icon: BookOpen, title: 'Answers you can check', text: 'The tutor shows the page each part of its answer comes from.' },
  { icon: Bell, title: 'Reminders that help', text: 'Install it on your phone and hear about deadlines in time.' },
  { icon: Download, title: 'Your data, your call', text: 'Download everything, or delete your account, at any time.' },
  { icon: ShieldCheck, title: 'Private by design', text: 'Your notes and questions are yours. Sign-in is through Google.' },
];

/** Little lights that drift up through the hero: left %, delay, duration, size. */
const SPARKS: [number, number, number, number][] = [
  [6, 0, 8, 4], [15, 2.6, 10, 3], [27, 5, 9, 5], [39, 1.4, 11, 3], [48, 3.8, 8, 4], [61, 6.2, 10, 3], [72, 0.6, 9, 5], [84, 4.6, 12, 3], [93, 2, 8, 4],
];

/** The public home page: what ZANORA is, shown working, and the way in. Signed-in people go straight on with Open the app. */
export default function Home() {
  return (
    <div className="min-h-dvh overflow-x-hidden bg-bg">
      <RevealObserver />

      {/* ---------------- Hero ---------------- */}
      <section className="brand-panel relative overflow-hidden pb-40">
        <div aria-hidden className="welcome-drift pointer-events-none absolute -right-32 -top-32 size-[30rem] rounded-full bg-[#38bdf8]/20 blur-3xl" />
        <div aria-hidden className="welcome-drift pointer-events-none absolute -bottom-40 -left-24 size-[32rem] rounded-full bg-[#7c3aed]/30 blur-3xl" style={v({ '--t': '26s' })} />
        <div aria-hidden className="welcome-drift pointer-events-none absolute left-1/2 top-1/3 size-80 rounded-full bg-[#f59e0b]/10 blur-3xl" style={v({ '--t': '32s' })} />
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.14] [background-image:radial-gradient(rgb(255_255_255)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:linear-gradient(to_bottom,black,transparent_90%)]" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3">
          {SPARKS.map(([left, d, t, size], i) => (
            <span
              key={i}
              className="welcome-twinkle absolute bottom-0 rounded-full bg-white shadow-[0_0_8px_2px_rgb(255_255_255/0.5)]"
              style={{ left: `${left}%`, width: size, height: size, ...v({ '--d': `${d}s`, '--t': `${t}s` }) }}
            />
          ))}
        </div>
        <Star className="sparkle pointer-events-none absolute left-[8%] top-28 size-5 text-gold" style={v({ '--t': '3.4s' })} />
        <Star className="sparkle pointer-events-none absolute right-[6%] top-[42%] size-4 text-[#fde68a]" style={v({ '--t': '2.8s', '--d': '-1.4s' })} />

        <SiteHeader dark />

        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pt-10 lg:grid-cols-[1.05fr_1fr] lg:pt-16">
          <div>
            <p className="welcome-rise inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/90 ring-1 ring-white/20 backdrop-blur" style={v({ '--d': '80ms' })}>
              <Star className="size-3.5 text-gold" /> Your study companion
            </p>
            <h1 className="welcome-rise mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl" style={v({ '--d': '160ms' })}>
              Study <span className="text-gold-gradient">smarter</span>,
              <br />
              one week at a time.
            </h1>
            <p className="welcome-rise mt-5 max-w-xl text-base text-white/80 sm:text-lg" style={v({ '--d': '260ms' })}>
              ZANORA plans your studying, keeps your notes and flashcards together, and answers your questions from your own course materials.
            </p>
            <div className="welcome-rise mt-8 flex flex-wrap gap-3" style={v({ '--d': '360ms' })}>
              <Link href="/sign-in" className="sheen group inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-navy shadow-[0_12px_30px_-10px_rgb(0_0_0/0.5)] transition-transform hover:-translate-y-0.5">
                Get started, it’s free <ArrowRight size={16} aria-hidden className="arrow-nudge" />
              </Link>
              <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-white ring-1 ring-white/30 transition-colors hover:bg-white/10">
                Open the app
              </Link>
            </div>
            <ul className="welcome-rise mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/75" style={v({ '--d': '460ms' })}>
              {['Free to use', 'Sign in with Google', `For students ${MIN_AGE}+`].map((t) => (
                <li key={t} className="flex items-center gap-1.5"><CheckCircle2 size={15} aria-hidden className="text-[#86efac]" />{t}</li>
              ))}
            </ul>
          </div>

          <HeroPreview />
        </div>

        {/* A soft wave down into the page */}
        <svg aria-hidden viewBox="0 0 1440 90" preserveAspectRatio="none" className="absolute inset-x-0 -bottom-px h-16 w-full text-bg sm:h-24">
          <path fill="currentColor" d="M0 60c180 28 360 36 560 18S960 10 1160 22s220 40 280 48v20H0z" />
        </svg>
      </section>

      {/* ---------------- Features ---------------- */}
      <section id="features" className="relative mx-auto max-w-6xl scroll-mt-10 px-5 py-20">
        <div className="reveal mx-auto max-w-2xl text-center">
          <p className="chip mx-auto bg-blue-pale text-blue"><Sparkles size={13} aria-hidden /> Everything in one place</p>
          <h2 className="mt-4 text-3xl font-bold tracking-tight text-ink sm:text-4xl">Your courses, organised for you</h2>
          <p className="mt-3 text-muted">Four tools that work together, so you spend your time studying, not deciding what to study.</p>
        </div>
        <div className="mt-12 grid gap-5 sm:grid-cols-2">
          {FEATURES.map((f, i) => (
            <div key={f.title} className="reveal card sheen app-lift group relative overflow-hidden p-6" style={v({ '--d': `${i * 90}ms` })}>
              <div aria-hidden className={`${f.tone} absolute -right-10 -top-10 size-32 rounded-full opacity-10 transition-transform duration-500 group-hover:scale-150`} />
              <span className={`${f.tone} tone-shadow relative grid size-12 place-items-center rounded-2xl text-white transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110`}>
                <f.icon size={22} aria-hidden />
              </span>
              <h3 className="relative mt-5 text-lg font-semibold text-ink">{f.title}</h3>
              <p className="relative mt-1.5 text-sm leading-relaxed text-muted">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- How it works ---------------- */}
      <section id="how" className="scroll-mt-10 border-y border-line bg-bg-subtle">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <div className="reveal mx-auto max-w-2xl text-center">
            <p className="chip mx-auto bg-gold-soft text-gold-ink"><Flame size={13} aria-hidden /> Up and running in minutes</p>
            <h2 className="mt-4 text-3xl font-bold tracking-tight text-ink sm:text-4xl">How it works</h2>
          </div>
          <ol className="relative mt-14 grid gap-10 md:grid-cols-3 md:gap-6">
            <svg aria-hidden className="absolute left-[16%] right-[16%] top-7 hidden h-2 w-[68%] md:block" preserveAspectRatio="none" viewBox="0 0 100 2">
              <line x1="0" y1="1" x2="100" y2="1" stroke="var(--blue)" strokeOpacity=".35" strokeWidth="2" vectorEffect="non-scaling-stroke" className="dash-flow" />
            </svg>
            {STEPS.map((s, i) => (
              <li key={s.title} className="reveal relative text-center" style={v({ '--d': `${i * 140}ms` })}>
                <span className="tone-navy tone-shadow relative mx-auto grid size-14 place-items-center rounded-2xl text-xl font-extrabold text-white">
                  {i + 1}
                </span>
                <h3 className="mt-5 text-lg font-semibold text-ink">{s.title}</h3>
                <p className="mx-auto mt-1.5 max-w-xs text-sm leading-relaxed text-muted">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ---------------- Why students like it ---------------- */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PILLARS.map((p, i) => (
            <div key={p.title} className="reveal rounded-2xl p-5 transition-colors hover:bg-bg-subtle" style={v({ '--d': `${i * 80}ms` })}>
              <span className="grid size-10 place-items-center rounded-xl bg-gold-soft text-gold-ink"><p.icon size={19} aria-hidden /></span>
              <h3 className="mt-4 font-semibold text-ink">{p.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted">{p.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------------- Call to action ---------------- */}
      <section className="mx-auto max-w-6xl px-5 pb-24">
        <div className="reveal brand-panel relative overflow-hidden rounded-[2rem] px-6 py-14 text-center sm:px-12">
          <div aria-hidden className="welcome-drift pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-[#38bdf8]/25 blur-3xl" />
          <Star className="sparkle absolute left-[10%] top-10 size-6 text-gold" />
          <Star className="sparkle absolute bottom-10 right-[12%] size-5 text-[#fde68a]" style={v({ '--d': '-1.5s' })} />
          <Star className="sparkle absolute right-[30%] top-8 size-3 text-[#93c5fd]" style={v({ '--d': '-0.8s' })} />
          <img src="/emblem.png" alt="" width={64} height={64} className="welcome-bob relative mx-auto size-16 rounded-2xl shadow-xl ring-1 ring-white/30" />
          <h2 className="relative mt-6 text-3xl font-bold tracking-tight sm:text-4xl">Ready for a calmer week?</h2>
          <p className="relative mx-auto mt-3 max-w-lg text-white/80">Make your free account in seconds and let ZANORA plan your first week of study.</p>
          <Link href="/sign-in" className="sheen group relative mt-8 inline-flex items-center gap-2 rounded-xl bg-white px-7 py-3 text-sm font-bold text-navy shadow-xl transition-transform hover:-translate-y-0.5">
            Get started with Google <ArrowRight size={16} aria-hidden className="arrow-nudge" />
          </Link>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}

/** A glimpse of the app working: today's plan ticking itself off, the tutor answering, a flashcard turning over. */
function HeroPreview() {
  return (
    <div aria-hidden className="welcome-slide relative mx-auto w-full max-w-md lg:max-w-none" style={v({ '--d': '420ms' })}>
      <div className="welcome-bob relative rounded-3xl bg-white/[0.08] p-5 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.6)] ring-1 ring-white/20 backdrop-blur-md" style={v({ '--t': '8s' })}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-white/15"><CalendarCheck size={16} /></span>
            <div>
              <p className="text-sm font-semibold">Today</p>
              <p className="text-[11px] text-white/60">Tuesday · 3 h planned</p>
            </div>
          </div>
          <span className="rounded-full bg-[#86efac]/20 px-2.5 py-1 text-[11px] font-semibold text-[#bbf7d0]">2 of 4 done</span>
        </div>
        <ul className="mt-4 space-y-2.5 text-sm">
          <li className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
            <span className="font-mono text-[11px] text-white/50">09:00</span>
            <CheckCircle2 size={16} className="shrink-0 text-[#86efac]" />
            <span className="text-white/55 line-through">Biology · cell structure</span>
          </li>
          <li className="flex items-center gap-3 rounded-xl bg-white/10 px-3 py-2.5 ring-1 ring-white/15">
            <span className="font-mono text-[11px] text-white/50">11:00</span>
            <span className="welcome-tick relative grid size-4 shrink-0 place-items-center rounded-full border-2">
              <Check size={10} strokeWidth={4} className="welcome-check text-navy" />
            </span>
            <span className="welcome-strike">Physics · forces, 45 min</span>
            <span className="ml-auto rounded-full bg-[#2563eb] px-2 py-0.5 text-[10px] font-bold">Now</span>
          </li>
          <li className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
            <span className="font-mono text-[11px] text-white/50">14:00</span>
            <GraduationCap size={16} className="shrink-0 text-white/70" />
            <span>Chemistry lab</span>
          </li>
          <li className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
            <span className="font-mono text-[11px] text-white/50">17:30</span>
            <span className="size-4 shrink-0 rounded-full border-2 border-white/50" />
            <span>12 flashcards to review</span>
          </li>
        </ul>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/15">
          <div className="welcome-bar h-full rounded-full bg-gradient-to-r from-[#fde68a] via-[#fbbf24] to-[#86efac]" />
        </div>
      </div>

      {/* The tutor answering, with where the answer came from */}
      <div className="welcome-bob absolute -bottom-28 -left-2 w-60 rounded-2xl rounded-tl-md bg-white p-3.5 text-xs text-navy shadow-2xl sm:-left-10" style={v({ '--t': '6.5s', '--d': '-2s' })}>
        <p className="flex items-center gap-1.5 font-semibold text-[#7c3aed]"><Sparkles size={13} /> AI Tutor</p>
        <p className="mt-1 leading-relaxed text-[#334155]">Think about F = ma: if the force doubles, what happens to the trolley’s acceleration?</p>
        <p className="mt-2 inline-flex items-center gap-1 rounded-md bg-[#ede9fe] px-1.5 py-0.5 text-[10px] font-semibold text-[#6d28d9]"><BookOpen size={10} /> Lecture 4 · page 12</p>
      </div>

      {/* A flashcard turning over by itself */}
      <div className="flip flip-loop absolute -right-2 -top-12 w-44 sm:-right-8">
        <div className="flip-inner">
          <div className="rounded-2xl bg-gradient-to-br from-[#f59e0b] to-[#fbbf24] p-3.5 text-navy shadow-2xl">
            <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide opacity-70"><Layers size={11} /> Flashcard</p>
            <p className="mt-1.5 text-xs font-semibold leading-snug">What does a mitochondrion do?</p>
          </div>
          <div className="flip-back rounded-2xl bg-white p-3.5 text-navy shadow-2xl">
            <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-[#16a34a]"><Check size={11} /> Answer</p>
            <p className="mt-1.5 text-xs font-semibold leading-snug">It releases energy from food for the cell.</p>
          </div>
        </div>
      </div>

      <div className="welcome-bob absolute -right-3 bottom-10 flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-navy shadow-xl sm:-right-6" style={v({ '--t': '5s', '--d': '-1s', '--tilt': '4deg' })}>
        <Flame size={14} className="text-[#f97316]" /> 5-day streak
      </div>
      <div className="welcome-bob absolute -left-3 top-1/3 hidden items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-navy shadow-xl sm:flex sm:-left-8" style={v({ '--t': '6s', '--d': '-3s', '--tilt': '-4deg' })}>
        <Trophy size={14} className="text-[#eab308]" /> Quiz 9/10
      </div>
    </div>
  );
}

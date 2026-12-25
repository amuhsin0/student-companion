import {
  ArrowRight, Bell, CalendarCheck, Check, CheckCircle2, Download, Flame, GraduationCap, Layers, LineChart, Mic,
  ShieldCheck, Sparkles, Trophy,
} from '@/components/icons';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { MIN_AGE, SiteFooter, SiteHeader } from '@/components/legal-page';
import { OpenApp } from '@/components/open-app';
import { RecordingGlimpse } from '@/components/recording-glimpse';
import { RevealObserver } from '@/components/reveal';
import { Logo } from '@/components/logo';
import { Star } from '@/components/ui';
import type { Messages } from '@/lib/i18n/messages/en';
import { rich } from '@/lib/i18n/rich';
import { getI18n } from '@/lib/i18n/server';

/** Sets CSS custom properties (delay, duration, tilt) that the animations read. */
const v = (vars: Record<string, string>) => vars as CSSProperties;

const FEATURE_LOOKS = [
  { icon: CalendarCheck, tone: 'tone-blue' },
  { icon: Mic, tone: 'tone-violet' },
  { icon: Layers, tone: 'tone-emerald' },
  { icon: LineChart, tone: 'tone-sun' },
];
const PILLAR_ICONS = [Mic, Bell, Download, ShieldCheck];

/** Little lights that drift up through the hero: left %, delay, duration, size. */
const SPARKS: [number, number, number, number][] = [
  [6, 0, 8, 4], [15, 2.6, 10, 3], [27, 5, 9, 5], [39, 1.4, 11, 3], [48, 3.8, 8, 4], [61, 6.2, 10, 3], [72, 0.6, 9, 5], [84, 4.6, 12, 3], [93, 2, 8, 4],
];

/** The public home page: what ZANORA is, shown working, and the way in. Signed-in people go straight on with Open the app. */
export default async function Home() {
  const { t, fill } = await getI18n();
  const l = t.landing;
  return (
    <div className="app-shell min-h-dvh overflow-x-hidden">
      <RevealObserver />

      {/* ---------------- Hero ---------------- */}
      <section className="brand-panel brand-card relative m-2 overflow-hidden rounded-[28px] pb-24 sm:m-3 sm:rounded-[36px] sm:pb-28">
        <div aria-hidden className="welcome-drift pointer-events-none absolute -right-32 -top-32 size-[30rem] rounded-full bg-spark/10 blur-3xl" />
        <div aria-hidden className="welcome-drift pointer-events-none absolute -bottom-40 -left-24 size-[32rem] rounded-full bg-[#7c3aed]/30 blur-3xl" style={v({ '--t': '26s' })} />
        <div aria-hidden className="welcome-drift pointer-events-none absolute left-1/2 top-1/3 size-80 rounded-full bg-[#f59e0b]/10 blur-3xl" style={v({ '--t': '32s' })} />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3">
          {SPARKS.map(([left, d, dur, size], i) => (
            <span
              key={i}
              className="welcome-twinkle absolute bottom-0 rounded-full bg-white shadow-[0_0_8px_2px_rgb(255_255_255/0.5)]"
              style={{ left: `${left}%`, width: size, height: size, ...v({ '--d': `${d}s`, '--t': `${dur}s` }) }}
            />
          ))}
        </div>
        <Star className="sparkle pointer-events-none absolute end-[8%] top-28 size-5 text-gold" style={v({ '--t': '3.4s' })} />
        <Star className="sparkle pointer-events-none absolute start-[2.5%] top-[42%] size-4 text-[#fde68a] max-lg:hidden" style={v({ '--t': '2.8s', '--d': '-1.4s' })} />

        <SiteHeader dark />

        <div className="relative mx-auto grid grid-cols-1 max-w-6xl items-center gap-14 px-5 pt-10 lg:grid-cols-[1.05fr_1fr] lg:pt-16">
          <div>
            <p className="welcome-rise inline-flex items-center gap-2 glass-btn rounded-full px-3 py-1.5 text-xs font-semibold text-white" style={v({ '--d': '80ms' })}>
              <Star className="size-3.5 text-gold" /> {l.badge}
            </p>
            <h1 className="welcome-rise mt-5 text-4xl font-extrabold leading-[1.15] tracking-tight sm:text-5xl lg:text-6xl" style={v({ '--d': '160ms' })}>
              {rich(l.title, { smart: <span className="text-gold-gradient">{l.titleSmart}</span> })}
              <br />
              {l.titleLine2}
            </h1>
            <p className="welcome-rise mt-5 max-w-xl text-base text-white sm:text-lg" style={v({ '--d': '260ms' })}>
              {l.intro}
            </p>
            <div className="welcome-rise mt-8 flex flex-wrap gap-3" style={v({ '--d': '360ms' })}>
              <Link href="/sign-in" className="if-out glint group inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-navy shadow-[0_12px_30px_-10px_rgb(0_0_0/0.5)] transition-transform hover:-translate-y-0.5">
                {l.start} <ArrowRight size={19} aria-hidden className="arrow-nudge rtl:-scale-x-100" />
              </Link>
              <Link href="/dashboard" className="if-out inline-flex items-center gap-2 rounded-xl glass-btn px-6 py-3 text-sm font-semibold text-white transition-transform hover:-translate-y-0.5">
                {l.open}
              </Link>
              <OpenApp className="glint group inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-navy shadow-[0_12px_30px_-10px_rgb(0_0_0/0.5)] transition-transform hover:-translate-y-0.5">
                {l.open} <ArrowRight size={19} aria-hidden className="arrow-nudge rtl:-scale-x-100" />
              </OpenApp>
            </div>
            <ul className="welcome-rise mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-white" style={v({ '--d': '460ms' })}>
              {l.points.map((point) => (
                <li key={point} className="flex items-center gap-1.5"><CheckCircle2 size={18} aria-hidden className="text-[#86efac]" />{fill(point, { age: MIN_AGE })}</li>
              ))}
            </ul>
          </div>

          <HeroPreview p={l.preview} />
        </div>

      </section>

      {/* ---------------- Features ---------------- */}
      <section id="features" className="relative mx-auto max-w-6xl scroll-mt-10 px-5 py-20">
        <div className="reveal mx-auto max-w-2xl text-center">
          <p className="chip mx-auto bg-blue-pale text-blue"><Sparkles size={16} aria-hidden /> {l.featuresChip}</p>
          <h2 className="mt-4 text-3xl font-bold tracking-tight text-ink sm:text-4xl">{l.featuresTitle}</h2>
          <p className="mt-3 text-muted">{l.featuresIntro}</p>
        </div>
        <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2">
          {l.features.map((f, i) => {
            const look = FEATURE_LOOKS[i]!;
            return (
              <div key={f.title} className="reveal card sheen app-lift group relative overflow-hidden p-6" style={v({ '--d': `${i * 90}ms` })}>
                <div aria-hidden className={`${look.tone} absolute -end-10 -top-10 size-32 rounded-full opacity-10 transition-transform duration-500 group-hover:scale-150`} />
                <span className={`${look.tone} on-tone tone-shadow relative grid size-14 place-items-center rounded-2xl transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110`}>
                  <look.icon size={31} aria-hidden />
                </span>
                <h3 className="relative mt-5 text-lg font-semibold text-ink">{f.title}</h3>
                <p className="relative mt-1.5 text-sm leading-relaxed text-muted">{f.text}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* ---------------- How it works ---------------- */}
      <section id="how" className="mx-auto max-w-6xl scroll-mt-10 px-3 sm:px-5">
        <div className="card px-4 py-16 sm:px-10 sm:py-20">
          <div className="reveal mx-auto max-w-2xl text-center">
            <p className="chip mx-auto bg-gold-soft text-gold-ink"><Flame size={16} aria-hidden /> {l.howChip}</p>
            <h2 className="mt-4 text-3xl font-bold tracking-tight text-ink sm:text-4xl">{l.howTitle}</h2>
          </div>
          <ol className="relative mt-14 grid grid-cols-1 gap-10 md:grid-cols-3 md:gap-6">
            <svg aria-hidden className="absolute left-[16%] right-[16%] top-7 hidden h-2 w-[68%] md:block" preserveAspectRatio="none" viewBox="0 0 100 2">
              <line x1="0" y1="1" x2="100" y2="1" stroke="var(--blue)" strokeOpacity=".35" strokeWidth="2" vectorEffect="non-scaling-stroke" className="dash-flow" />
            </svg>
            {l.steps.map((s, i) => (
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
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {l.pillars.map((p, i) => {
            const Icon = PILLAR_ICONS[i]!;
            return (
              <div key={p.title} className="reveal card p-5" style={v({ '--d': `${i * 80}ms` })}>
                <span className="grid size-10 place-items-center rounded-xl bg-gold-soft text-gold-ink"><Icon size={22} aria-hidden /></span>
                <h3 className="mt-4 font-semibold text-ink">{p.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted">{p.text}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* ---------------- Call to action ---------------- */}
      <section className="mx-auto max-w-6xl px-5 pb-24">
        <div className="reveal brand-panel brand-card relative overflow-hidden rounded-[2rem] px-6 py-14 text-center sm:px-12">
          <div aria-hidden className="welcome-drift pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-[#38bdf8]/10 blur-3xl" />
          <Star className="sparkle absolute left-[10%] top-10 size-6 text-gold" />
          <Star className="sparkle absolute bottom-10 right-[12%] size-5 text-[#fde68a]" style={v({ '--d': '-1.5s' })} />
          <Star className="sparkle absolute right-[30%] top-8 size-3 text-[#93c5fd]" style={v({ '--d': '-0.8s' })} />
          <Logo className="welcome-bob relative mx-auto size-20 drop-shadow-xl" />
          <h2 className="relative mt-6 text-3xl font-bold tracking-tight sm:text-4xl">{l.ctaTitle}</h2>
          <p className="relative mx-auto mt-3 max-w-lg text-white">{l.ctaText}</p>
          <Link href="/sign-in" className="if-out sheen group relative mt-8 inline-flex items-center gap-2 rounded-xl bg-white px-7 py-3 text-sm font-bold text-navy shadow-xl transition-transform hover:-translate-y-0.5">
            {l.ctaButton} <ArrowRight size={19} aria-hidden className="arrow-nudge rtl:-scale-x-100" />
          </Link>
          <OpenApp className="sheen group relative mt-8 inline-flex items-center gap-2 rounded-xl bg-white px-7 py-3 text-sm font-bold text-navy shadow-xl transition-transform hover:-translate-y-0.5">
            {l.open} <ArrowRight size={19} aria-hidden className="arrow-nudge rtl:-scale-x-100" />
          </OpenApp>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}

/** A glimpse of the app working: today's plan ticking itself off, a lecture recording playing, a flashcard turning over. */
function HeroPreview({ p }: { p: Messages['landing']['preview'] }) {
  return (
    <div aria-hidden className="welcome-slide relative mx-auto mt-10 w-full max-w-md sm:mt-0 lg:max-w-none" style={v({ '--d': '420ms' })}>
      <div className="welcome-bob relative rounded-3xl bg-white/[0.08] p-5 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.6)] ring-1 ring-white/20 backdrop-blur-md" style={v({ '--t': '8s' })}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-white/15"><CalendarCheck size={19} /></span>
            <div>
              <p className="text-sm font-semibold">{p.today}</p>
              <p className="text-2xs text-white/60">{p.planned}</p>
            </div>
          </div>
          <span className="whitespace-nowrap rounded-full bg-[#86efac]/20 px-2.5 py-1 text-2xs font-semibold text-[#bbf7d0]">{p.done}</span>
        </div>
        <ul className="mt-4 space-y-2.5 text-sm">
          <li className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
            <span className="font-mono text-2xs text-white/50">09:00</span>
            <CheckCircle2 size={19} className="shrink-0 text-[#86efac]" />
            <span className="text-white/55 line-through">{p.item1}</span>
          </li>
          <li className="flex items-center gap-3 rounded-xl bg-white/10 px-3 py-2.5 ring-1 ring-white/15">
            <span className="font-mono text-2xs text-white/50">11:00</span>
            <span className="welcome-tick relative grid size-4 shrink-0 place-items-center rounded-full border-2">
              <Check size={13} className="welcome-check text-navy" />
            </span>
            <span className="welcome-strike">{p.item2}</span>
            <span className="ms-auto rounded-full bg-[#2563eb] px-2 py-0.5 text-3xs font-bold">{p.now}</span>
          </li>
          <li className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
            <span className="font-mono text-2xs text-white/50">14:00</span>
            <GraduationCap size={19} className="shrink-0 text-white/70" />
            <span>{p.item3}</span>
          </li>
          <li className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
            <span className="font-mono text-2xs text-white/50">17:30</span>
            <span className="size-4 shrink-0 rounded-full border-2 border-white/50" />
            <span>{p.item4}</span>
          </li>
        </ul>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/15">
          <div className="welcome-bar h-full rounded-full bg-gradient-to-r from-[#fde68a] via-[#fbbf24] to-[#86efac]" />
        </div>
      </div>

      {/* A lecture recording, kept with its course */}
      <div className="welcome-bob absolute -bottom-28 -start-2 w-60 rounded-2xl rounded-ss-md bg-white p-3.5 text-xs text-navy shadow-2xl sm:-start-10" style={v({ '--t': '6.5s', '--d': '-2s' })}>
        <RecordingGlimpse title={p.recording} of={p.recordingOf} />
      </div>

      {/* A flashcard turning over by itself */}
      <div className="flip flip-loop absolute -end-2 -top-20 w-44 sm:-end-8 sm:-top-12">
        <div className="flip-inner">
          <div className="rounded-2xl bg-gradient-to-br from-[#f59e0b] to-[#fbbf24] p-3.5 text-navy shadow-2xl">
            <p className="flex items-center gap-1 text-3xs font-bold uppercase tracking-wide opacity-70"><Layers size={14} /> {p.flashcard}</p>
            <p className="mt-1.5 text-xs font-semibold leading-snug">{p.question}</p>
          </div>
          <div className="flip-back rounded-2xl bg-white p-3.5 text-navy shadow-2xl">
            <p className="flex items-center gap-1 text-3xs font-bold uppercase tracking-wide text-[#16a34a]"><Check size={14} /> {p.answer}</p>
            <p className="mt-1.5 text-xs font-semibold leading-snug">{p.answerText}</p>
          </div>
        </div>
      </div>

      <div className="welcome-bob absolute -end-3 bottom-10 flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-xs font-bold text-navy shadow-xl sm:-end-6" style={v({ '--t': '5s', '--d': '-1s', '--tilt': '4deg' })}>
        <Flame size={17} className="text-[#f97316]" /> {p.streak}
      </div>
      <div className="welcome-bob absolute -start-3 top-1/3 hidden items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-xs font-bold text-navy shadow-xl sm:flex sm:-start-8" style={v({ '--t': '6s', '--d': '-3s', '--tilt': '-4deg' })}>
        <Trophy size={17} className="text-[#eab308]" /> {p.quiz}
      </div>
    </div>
  );
}

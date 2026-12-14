'use client';

import { AlertTriangle, ArrowRight, Brain, CalendarDays, CircleHelp, Clock, Flame, GraduationCap, LineChart, TrendingUp, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { EmptyState, ErrorNote, IconTile, LoadingBlock, PageHeader, ProgressRing, Segmented, StatTile, Star, cssVars, type Tone } from '@/components/ui';
import { currentUniversity } from '@/lib/me';
import { dayLabel, messageOf } from '@/lib/planner';
import { progressApi, type Progress, type ProgressCourse } from '@/lib/progress';

const RANGES = ['4', '8', '12', '26'] as const;
type Range = (typeof RANGES)[number];
const hours = (m: number) => (m < 60 ? `${Math.round(m)} min` : `${Math.round((m / 60) * 10) / 10} h`);
const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const scoreTone = (p: number): Tone => (p >= 80 ? 'emerald' : p >= 50 ? 'amber' : 'rose');
const RING: Record<string, [string, string]> = { emerald: ['#4ade80', '#16a34a'], amber: ['#fde68a', '#d97706'], rose: ['#fda4af', '#e11d48'] };
const SUBTITLE = 'What you have studied, how your quizzes are going and where to focus next.';

export default function MyProgress() {
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    currentUniversity().then(setUni);
  }, []);
  return (
    <>
      {uni === undefined ? (
        <><PageHeader icon={LineChart} tone="amber" title="My Progress" subtitle={SUBTITLE} /><LoadingBlock label="Loading your progress…" tiles rows={4} /></>
      ) : uni === null ? (
        <><PageHeader icon={LineChart} tone="amber" title="My Progress" subtitle={SUBTITLE} /><EmptyState title="No progress yet" body="You are not a member of a university yet. Once you are, your study history shows here." /></>
      ) : (
        <Report uni={uni} />
      )}
    </>
  );
}

function Report({ uni }: { uni: string }) {
  const client = useMemo(() => progressApi(uni), [uni]);
  const [weeks, setWeeks] = useState<Range>('8');
  const [p, setP] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);

  useEffect(() => {
    let live = true;
    client.get(Number(weeks)).then((r) => live && (setP(r), setError(null))).catch((e) => live && setError(messageOf(e)));
    return () => { live = false; };
  }, [client, weeks, again]);

  const range = (
    <Segmented
      size="sm"
      label="Period"
      value={weeks}
      onChange={setWeeks}
      options={RANGES.map((w) => ({ id: w, label: `${w} weeks` }))}
    />
  );
  const header = (
    <PageHeader icon={LineChart} tone="amber" title="My Progress" subtitle={p ? `${SUBTITLE} ${short(p.from)} – ${short(p.today)}.` : SUBTITLE}>
      {range}
    </PageHeader>
  );

  if (error && !p) return <>{header}<ErrorNote text={error} onRetry={() => setAgain((n) => n + 1)} /></>;
  if (!p) return <>{header}<LoadingBlock label="Loading your progress…" tiles rows={4} /></>;

  const t = p.totals;
  const nothing = !t.minutes && !t.quizzes && !t.topics && !p.recentQuizzes.length;

  return (
    <>
      {header}
      {error && <div className="mb-4"><ErrorNote text={error} onRetry={() => setAgain((n) => n + 1)} /></div>}

      <ThisWeek p={p} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={Clock} tone="blue" label="Time studied" value={t.minutes} format={hours} hint={plural(t.sessions, 'session')} />
        <StatTile icon={Flame} tone="amber" label="Day streak" value={t.streak} format={(n) => plural(Math.round(n), 'day')} hint={`${plural(t.activeDays, 'active day')} in this period`} />
        {t.quizPercent === null
          ? <StatTile icon={Brain} tone="violet" label="Quiz average" display="—" hint="No quizzes yet" />
          : <StatTile icon={Brain} tone="violet" label="Quiz average" value={t.quizPercent} format={(n) => `${Math.round(n)}%`} hint={plural(t.quizzes, 'quiz', 'quizzes')} />}
        <StatTile icon={GraduationCap} tone="emerald" label="Topics mastered" value={t.mastered} format={(n) => `${Math.round(n)} of ${t.topics}`} hint={`${t.studied} studied · ${plural(t.mistakesFixed, 'mistake')} fixed`} />
      </div>

      {nothing ? (
        <EmptyState
          title="Nothing to show yet"
          body={<>Tick off study sessions in My Planner and take quizzes in the Study Library, and your progress builds up here.</>}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link href="/planner" className="btn-primary"><CalendarDays size={15} aria-hidden /> Open My Planner</Link>
              <Link href="/library" className="btn-ghost">Study Library</Link>
            </div>
          }
        />
      ) : (
        <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-5">
          <div className="min-w-0 space-y-6 lg:col-span-3">
            <WeeklyChart key={`w${weeks}`} p={p} />
            <Activity key={`a${weeks}`} p={p} />
            <section className="card overflow-hidden">
              <Header icon={GraduationCap} tone="emerald" title="By course" href="/courses" link="My Courses" />
              <ul className="divide-y divide-line">
                {p.courses.map((c, i) => <CourseRow key={c.id} c={c} i={i} />)}
                {!p.courses.length && <li className="px-5 py-6 text-sm text-muted">No courses yet.</li>}
              </ul>
            </section>
          </div>

          <div className="min-w-0 space-y-6 lg:col-span-2">
            <section className="card overflow-hidden">
              <Header icon={AlertTriangle} tone="rose" title="Needs attention" href="/library" link="Study Library" />
              {p.weakTopics.length ? (
                <ul className="space-y-2 p-3">
                  {p.weakTopics.map((w, i) => (
                    <li key={w.topicId} className="msg-in relative overflow-hidden rounded-xl border border-line bg-surface py-2.5 pl-4 pr-3" style={{ animationDelay: `${i * 50}ms` }}>
                      <span aria-hidden className="tone-amber absolute inset-y-0 left-0 w-1" />
                      <p className="text-sm font-semibold text-ink">{w.title}</p>
                      <p className="text-xs text-muted">{w.courseTitle}</p>
                      <p className="mt-1 flex items-center gap-1 text-xs font-medium text-warning">
                        <AlertTriangle size={12} aria-hidden />
                        {[w.openMistakes ? plural(w.openMistakes, 'mistake') + ' to fix' : null, w.lastQuizPercent !== null ? `last quiz ${w.lastQuizPercent}%` : null].filter(Boolean).join(' · ')}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState compact title="No weak spots right now" body="No open mistakes and no quiz under 80%. Keep it up." />
              )}
            </section>

            <section className="card overflow-hidden">
              <Header icon={CircleHelp} tone="violet" title="Recent quizzes" href="/library" link="All quizzes" />
              <ul className="divide-y divide-line">
                {p.recentQuizzes.map((q) => {
                  const [from, to] = RING[scoreTone(q.percent)]!;
                  return (
                    <li key={q.id} className="flex items-center gap-3 px-5 py-3">
                      <ProgressRing value={q.percent / 100} size={44} stroke={5} track="var(--bg-subtle)" from={from} to={to} label={`${q.percent}%`}>
                        <span className="text-[10px] font-bold text-ink">{q.percent}%</span>
                      </ProgressRing>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{q.title}</p>
                        <p className="truncate text-xs text-muted">{dayLabel(q.date)}{q.courseTitle ? ` · ${q.courseTitle}` : ''}</p>
                      </div>
                      <span className="shrink-0 text-xs font-medium text-muted">{q.score} of {q.total}</span>
                    </li>
                  );
                })}
                {!p.recentQuizzes.length && <li className="px-5 py-6 text-sm text-muted">No quizzes taken yet.</li>}
              </ul>
            </section>
          </div>
        </div>
      )}
    </>
  );
}

/** This week against the weekly target from the planner settings, as a ring on the brand panel. */
function ThisWeek({ p }: { p: Progress }) {
  const now = p.weekly[p.weekly.length - 1];
  if (!now) return null;
  const share = p.weeklyTarget ? now.minutes / p.weeklyTarget : 0;
  const pct = Math.round(share * 100);
  const line = !now.minutes
    ? 'No study logged this week yet. One session today gets you going.'
    : share >= 1
      ? `You reached your ${hours(p.weeklyTarget)} target for this week. Well done.`
      : `You have studied ${hours(now.minutes)} this week, ${pct}% of your ${hours(p.weeklyTarget)} target.`;
  return (
    <section className="brand-panel relative mb-6 overflow-hidden rounded-3xl p-5 sm:p-6">
      <Star className="sparkle absolute right-4 top-3 size-3 text-gold" style={cssVars({ '--t': '3s' })} />
      <Star className="sparkle absolute bottom-3 right-10 hidden size-4 text-white/60 sm:block" style={cssVars({ '--t': '3.6s', '--d': '-1s' })} />
      <div className="relative flex flex-wrap items-center gap-5">
        <ProgressRing value={share} size={92} stroke={9} label={`${pct}% of this week's target`}>
          <span className="text-lg font-bold">{Math.min(pct, 999)}%</span>
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-white/70"><TrendingUp size={14} aria-hidden /> This week</p>
          <p className="mt-1 text-lg font-bold leading-snug sm:text-xl">{line}</p>
          {p.totals.streak > 1 && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold ring-1 ring-white/20">
              <Flame size={13} className="text-gold" aria-hidden /> {p.totals.streak}-day streak
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/** Time studied each week, as bars against the weekly target from the planner settings. */
function WeeklyChart({ p }: { p: Progress }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(p.weeklyTarget, ...p.weekly.map((w) => w.minutes), 60) * 1.1;
  const every = Math.ceil(p.weekly.length / 8);
  const last = p.weekly.length - 1;
  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <div className="flex items-center gap-3">
          <IconTile icon={Clock} tone="blue" size="sm" />
          <h2 className="font-semibold text-ink">Time studied each week</h2>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <span className="inline-block w-4 border-t-2 border-dashed border-gold" aria-hidden />
          Target {hours(p.weeklyTarget)}
        </span>
      </div>
      <div className="px-5 pb-3 pt-6">
        <div className="relative h-44" role="img" aria-label={`Time studied per week. This week ${hours(p.weekly[last]!.minutes)}; target ${hours(p.weeklyTarget)}.`}>
          {[0.25, 0.5, 0.75].map((g) => <div key={g} aria-hidden className="absolute inset-x-0 border-t border-line/70" style={{ bottom: `${g * 100}%` }} />)}
          <div className="absolute inset-x-0 z-[1] border-t-2 border-dashed border-gold/80" style={{ bottom: `${(p.weeklyTarget / top) * 100}%` }} aria-hidden />
          <div className="absolute inset-0 flex items-end gap-1 border-b border-line sm:gap-2">
            {p.weekly.map((w, i) => {
              const met = w.minutes >= p.weeklyTarget && p.weeklyTarget > 0;
              return (
                <div
                  key={w.weekStart}
                  className="relative flex h-full flex-1 items-end justify-center"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                >
                  {i === last && w.minutes > 0 && (
                    <span className="fade-in absolute -translate-y-1 whitespace-nowrap text-[11px] font-semibold text-ink" style={{ bottom: `${(w.minutes / top) * 100}%` }}>{hours(w.minutes)}</span>
                  )}
                  <div
                    className={`grow-up w-full max-w-10 rounded-t-md bg-gradient-to-t transition-[filter] ${met ? 'from-[#059669] to-[#34d399]' : i === last ? 'from-[#1d4ed8] to-[#60a5fa]' : 'from-[#2563eb]/55 to-[#60a5fa]/55'} ${hover === i ? 'brightness-110' : ''}`}
                    style={cssVars({ height: `${(w.minutes / top) * 100}%`, minHeight: w.minutes ? 3 : 0, '--i': i })}
                  />
                  {hover === i && (
                    <div className={`fade-in pointer-events-none absolute top-0 z-10 w-max rounded-xl ${i >= p.weekly.length - 2 ? 'right-0' : i <= 1 ? 'left-0' : 'left-1/2 -translate-x-1/2'} border border-line bg-surface px-3 py-2 text-xs shadow-lg`}>
                      <p className="font-semibold text-ink">Week of {short(w.weekStart)}</p>
                      <p className="text-muted">{hours(w.minutes)} studied{met ? ' · target met' : ''}</p>
                      <p className="text-muted">{w.quizzes ? `${plural(w.quizzes, 'quiz', 'quizzes')} · ${w.quizPercent}%` : 'No quizzes'}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="mt-1 flex h-4 gap-1 sm:gap-2" aria-hidden>
          {p.weekly.map((w, i) => (
            <span key={w.weekStart} className="relative flex-1 text-[10px] text-muted">
              <span className={`absolute whitespace-nowrap ${i === last ? 'right-0 font-semibold text-ink' : 'left-1/2 -translate-x-1/2'} ${i !== last && (last - i) % (every * 2) !== 0 ? 'hidden sm:inline' : ''}`}>
                {i === last ? 'This week' : (last - i) % every === 0 && last - i >= every ? short(w.weekStart) : ''}
              </span>
            </span>
          ))}
        </div>
        <p className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted" aria-hidden>
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-sm bg-[#34d399]" />Target met</span>
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-sm bg-[#60a5fa]" />Below target</span>
        </p>
        <table className="sr-only">
          <caption>Time studied each week</caption>
          <thead><tr><th>Week of</th><th>Studied</th><th>Quizzes</th></tr></thead>
          <tbody>
            {p.weekly.map((w) => <tr key={w.weekStart}><td>{short(w.weekStart)}</td><td>{hours(w.minutes)}</td><td>{w.quizzes}</td></tr>)}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const LEVELS = ['bg-bg-subtle ring-1 ring-inset ring-line', 'bg-blue/25', 'bg-blue/45', 'bg-blue/70', 'bg-blue'];
const level = (m: number) => (m <= 0 ? 0 : m < 30 ? 1 : m < 60 ? 2 : m < 120 ? 3 : 4);

/** One square per day, a column per week (Monday at the top), darker for more time studied. Squares grow to fill the card. */
function Activity({ p }: { p: Progress }) {
  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <div className="flex items-center gap-3">
          <IconTile icon={CalendarDays} tone="indigo" size="sm" />
          <h2 className="font-semibold text-ink">Study days</h2>
        </div>
        <span className="flex items-center gap-1 text-xs text-muted">
          Less{LEVELS.map((c) => <span key={c} className={`h-2.5 w-2.5 rounded-sm ${c}`} aria-hidden />)}More
        </span>
      </div>
      <div className="overflow-x-auto px-5 py-4">
        <div
          className="grid grid-flow-col grid-rows-7 gap-[3px] sm:gap-1"
          style={{ gridTemplateColumns: `auto repeat(${p.weeks}, minmax(10px, 1fr))`, maxWidth: p.weeks * 30 + 36 }}
        >
          {['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].map((d, i) => <span key={`l${i}`} aria-hidden className="self-center pr-1.5 text-[10px] leading-none text-muted">{d}</span>)}
          {p.days.map((d, k) => (
            <span
              key={d.date}
              title={`${dayLabel(d.date)}: ${d.minutes ? hours(d.minutes) : 'no study'}${d.quizzes ? `, ${plural(d.quizzes, 'quiz', 'quizzes')}` : ''}`}
              className={`pop-in aspect-square rounded-[4px] ${LEVELS[level(d.minutes)]} ${d.quizzes && !d.minutes ? 'ring-1 ring-inset ring-blue/50' : ''} ${d.date === p.today ? 'outline-2 outline-offset-1 outline-gold' : ''}`}
              style={cssVars({ '--i': Math.min(k, 110) })}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function CourseRow({ c, i }: { c: ProgressCourse; i: number }) {
  const { total: n, mastered: m, studied: s } = c.topics;
  const stats = [
    `${hours(c.minutes)} studied`,
    c.quizPercent !== null ? `quizzes ${c.quizPercent}%` : 'no quizzes',
    c.openMistakes ? plural(c.openMistakes, 'open mistake') : null,
    c.cards ? `${c.learnedCards} of ${plural(c.cards, 'card')} learned` : null,
  ].filter(Boolean);
  return (
    <li className="px-5 py-3.5">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-ink">{c.title}</span>
          {c.official && <span className="chip shrink-0 bg-blue-pale text-blue">Official</span>}
        </span>
        <span className="shrink-0 text-xs font-medium text-muted">{n ? `${m} of ${n} mastered` : 'No topics'}</span>
      </div>
      {n > 0 && (
        <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-bg-subtle" role="img" aria-label={`${m} of ${n} topics mastered, ${s} studied, ${n - m - s} new`}>
          {m > 0 && <div className="bar-reveal rounded-full bg-gradient-to-r from-[#16a34a] to-[#4ade80]" style={cssVars({ width: `${(m / n) * 100}%`, '--d': `${200 + i * 80}ms` })} />}
          {s > 0 && <div className="bar-reveal rounded-full bg-gradient-to-r from-[#2563eb] to-[#60a5fa]" style={cssVars({ width: `${(s / n) * 100}%`, '--d': `${320 + i * 80}ms` })} />}
        </div>
      )}
      <p className="mt-1.5 text-xs text-muted">{stats.join(' · ')}</p>
    </li>
  );
}

function Header({ icon, tone, title, href, link }: { icon: LucideIcon; tone: Tone; title: string; href: string; link: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
      <div className="flex items-center gap-3">
        <IconTile icon={icon} tone={tone} size="sm" />
        <h2 className="font-semibold text-ink">{title}</h2>
      </div>
      <Link href={href} className="group inline-flex shrink-0 items-center gap-1 text-xs font-medium text-blue hover:underline">{link}<ArrowRight size={12} aria-hidden className="arrow-nudge" /></Link>
    </div>
  );
}

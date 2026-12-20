'use client';

import { AlertTriangle, ArrowRight, Brain, CalendarDays, CircleHelp, Clock, Flame, GraduationCap, LineChart, TrendingUp, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { EmptyState, ErrorNote, IconTile, LoadingBlock, PageHeader, ProgressRing, Segmented, StatTile, Star, cssVars, type Tone } from '@/components/ui';
import { currentUniversity } from '@/lib/me';
import { progressApi, type Progress, type ProgressCourse } from '@/lib/progress';

const RANGES = ['4', '8', '12', '26'] as const;
type Range = (typeof RANGES)[number];
const SHORT = { day: 'numeric', month: 'short' } as const;
const scoreTone = (p: number): Tone => (p >= 80 ? 'emerald' : p >= 50 ? 'amber' : 'rose');
const RING: Record<string, [string, string]> = { emerald: ['#4ade80', '#16a34a'], amber: ['#fde68a', '#d97706'], rose: ['#fda4af', '#e11d48'] };

export default function MyProgress() {
  const { t } = useI18n();
  const pr = t.progress;
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    currentUniversity().then(setUni);
  }, []);
  return (
    <>
      {uni === undefined ? (
        <><PageHeader icon={LineChart} tone="amber" title={t.nav.items.progress.label} subtitle={pr.subtitle} /><LoadingBlock label={pr.loading} tiles rows={4} /></>
      ) : uni === null ? (
        <><PageHeader icon={LineChart} tone="amber" title={t.nav.items.progress.label} subtitle={pr.subtitle} /><EmptyState title={pr.noProgressTitle} body={pr.noUniBody} /></>
      ) : (
        <Report uni={uni} />
      )}
    </>
  );
}

function Report({ uni }: { uni: string }) {
  const { t, fill, plural, day, dur, err, parts } = useI18n();
  const pr = t.progress;
  const client = useMemo(() => progressApi(uni), [uni]);
  const [weeks, setWeeks] = useState<Range>('8');
  const [p, setP] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);

  useEffect(() => {
    let live = true;
    client.get(Number(weeks)).then((r) => live && (setP(r), setError(null))).catch((e) => live && setError(err(e)));
    return () => { live = false; };
  }, [client, weeks, again, err]);

  const range = (
    <Segmented
      size="sm"
      label={pr.period}
      value={weeks}
      onChange={setWeeks}
      options={RANGES.map((w) => ({ id: w, label: plural(pr.weeks, Number(w)) }))}
    />
  );
  const header = (
    <PageHeader icon={LineChart} tone="amber" title={t.nav.items.progress.label} subtitle={p ? `${pr.subtitle} ${fill(pr.range, { from: day(p.from, SHORT), to: day(p.today, SHORT) })}` : pr.subtitle}>
      {range}
    </PageHeader>
  );

  if (error && !p) return <>{header}<ErrorNote text={error} onRetry={() => setAgain((n) => n + 1)} /></>;
  if (!p) return <>{header}<LoadingBlock label={pr.loading} tiles rows={4} /></>;

  const tot = p.totals;
  const nothing = !tot.minutes && !tot.quizzes && !tot.topics && !p.recentQuizzes.length;

  return (
    <>
      {header}
      {error && <div className="mb-4"><ErrorNote text={error} onRetry={() => setAgain((n) => n + 1)} /></div>}

      <ThisWeek p={p} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={Clock} tone="blue" label={pr.timeStudied} value={tot.minutes} format={dur} hint={plural(pr.sessions, tot.sessions)} />
        <StatTile icon={Flame} tone="amber" label={pr.dayStreak} value={tot.streak} format={(n) => plural(pr.days, Math.round(n))} hint={plural(pr.activeDays, tot.activeDays)} />
        {tot.quizPercent === null
          ? <StatTile icon={Brain} tone="violet" label={pr.quizAverage} display="—" hint={pr.noQuizzesYet} />
          : <StatTile icon={Brain} tone="violet" label={pr.quizAverage} value={tot.quizPercent} format={(n) => `${Math.round(n)}%`} hint={plural(pr.quizzes, tot.quizzes)} />}
        <StatTile icon={GraduationCap} tone="emerald" label={pr.topicsMastered} value={tot.mastered} format={(n) => fill(pr.nOfTotal, { n: Math.round(n), total: tot.topics })} hint={plural(pr.masteredHint, tot.mistakesFixed, { studied: tot.studied })} />
      </div>

      {nothing ? (
        <EmptyState
          title={pr.nothingTitle}
          body={pr.nothingBody}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link href="/planner" className="btn-primary"><CalendarDays size={15} aria-hidden /> {t.courses.openPlanner}</Link>
              <Link href="/library" className="btn-ghost">{t.nav.items.library.label}</Link>
            </div>
          }
        />
      ) : (
        <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-5">
          <div className="min-w-0 space-y-6 lg:col-span-3">
            <WeeklyChart key={`w${weeks}`} p={p} />
            <Activity key={`a${weeks}`} p={p} />
            <section className="card overflow-hidden">
              <Header icon={GraduationCap} tone="emerald" title={pr.byCourse} href="/courses" link={t.nav.items.courses.label} />
              <ul className="divide-y divide-line">
                {p.courses.map((c, i) => <CourseRow key={c.id} c={c} i={i} />)}
                {!p.courses.length && <li className="px-5 py-6 text-sm text-muted">{pr.noCourses}</li>}
              </ul>
            </section>
          </div>

          <div className="min-w-0 space-y-6 lg:col-span-2">
            <section className="card overflow-hidden">
              <Header icon={AlertTriangle} tone="rose" title={pr.needsAttention} href="/library" link={t.nav.items.library.label} />
              {p.weakTopics.length ? (
                <ul className="space-y-2 p-3">
                  {p.weakTopics.map((w, i) => (
                    <li key={w.topicId} className="msg-in relative overflow-hidden rounded-xl border border-line bg-surface py-2.5 ps-4 pe-3" style={{ animationDelay: `${i * 50}ms` }}>
                      <span aria-hidden className="tone-amber absolute inset-y-0 start-0 w-1" />
                      <p className="text-sm font-semibold text-ink"><bdi>{w.title}</bdi></p>
                      <p className="text-xs text-muted"><bdi>{w.courseTitle}</bdi></p>
                      <p className="mt-1 flex items-center gap-1 text-xs font-medium text-warning">
                        <AlertTriangle size={12} aria-hidden />
                        {parts([w.openMistakes ? plural(pr.mistakesToFix, w.openMistakes) : null, w.lastQuizPercent !== null ? fill(pr.lastQuiz, { n: w.lastQuizPercent }) : null])}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState compact title={pr.noWeakTitle} body={pr.noWeakBody} />
              )}
            </section>

            <section className="card overflow-hidden">
              <Header icon={CircleHelp} tone="violet" title={pr.recentQuizzes} href="/library" link={pr.allQuizzes} />
              <ul className="divide-y divide-line">
                {p.recentQuizzes.map((q) => {
                  const [from, to] = RING[scoreTone(q.percent)]!;
                  return (
                    <li key={q.id} className="flex items-center gap-3 px-5 py-3">
                      <ProgressRing value={q.percent / 100} size={44} stroke={5} track="var(--bg-subtle)" from={from} to={to} label={`${q.percent}%`}>
                        <span className="text-[10px] font-bold text-ink">{q.percent}%</span>
                      </ProgressRing>
                      <div className="min-w-0 flex-1">
                        <p dir="auto" className="truncate text-sm font-semibold text-ink">{q.title}</p>
                        <p className="line-clamp-2 text-xs text-muted">{parts([day(q.date), q.courseTitle ?? ''])}</p>
                      </div>
                      <span className="shrink-0 text-xs font-medium text-muted">{fill(pr.scoreOf, { score: q.score, total: q.total })}</span>
                    </li>
                  );
                })}
                {!p.recentQuizzes.length && <li className="px-5 py-6 text-sm text-muted">{pr.noQuizzesTaken}</li>}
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
  const { t, fill, plural, dur } = useI18n();
  const pr = t.progress;
  const now = p.weekly[p.weekly.length - 1];
  if (!now) return null;
  const share = p.weeklyTarget ? now.minutes / p.weeklyTarget : 0;
  const pct = Math.round(share * 100);
  const line = !now.minutes
    ? pr.weekNone
    : share >= 1
      ? fill(pr.weekMet, { target: dur(p.weeklyTarget) })
      : fill(pr.weekSome, { time: dur(now.minutes), n: pct, target: dur(p.weeklyTarget) });
  return (
    <section className="brand-panel brand-card relative mb-6 overflow-hidden rounded-[28px] p-5 sm:p-6">
      <Star className="sparkle absolute end-4 top-3 size-3 text-gold" style={cssVars({ '--t': '3s' })} />
      <Star className="sparkle absolute bottom-3 end-10 hidden size-4 text-white/60 sm:block" style={cssVars({ '--t': '3.6s', '--d': '-1s' })} />
      <div className="relative flex flex-wrap items-center gap-5">
        <ProgressRing value={share} size={92} stroke={9} label={fill(pr.ringAria, { n: pct })}>
          <span className="text-lg font-bold">{Math.min(pct, 999)}%</span>
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-white/70"><TrendingUp size={14} aria-hidden className="rtl:-scale-x-100" /> {pr.thisWeek}</p>
          <p className="mt-1 text-lg font-bold leading-snug sm:text-xl">{line}</p>
          {p.totals.streak > 1 && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-semibold ring-1 ring-white/20">
              <Flame size={13} className="text-gold" aria-hidden /> {plural(pr.streak, p.totals.streak)}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/** Time studied each week, as bars against the weekly target from the planner settings. */
function WeeklyChart({ p }: { p: Progress }) {
  const { t, lang, fill, plural, day, dur, parts } = useI18n();
  const pr = t.progress;
  const short = (d: string) => day(d, SHORT);
  // Arabic and Kurdish month names are long, so the axis writes the week as "26/10" rather than "26 تشرين الأول".
  const axis = (d: string) => (lang === 'en' ? short(d) : day(d, { day: 'numeric', month: 'numeric' }));
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(p.weeklyTarget, ...p.weekly.map((w) => w.minutes), 60) * 1.1;
  const every = Math.ceil(p.weekly.length / 8);
  const last = p.weekly.length - 1;
  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <div className="flex items-center gap-3">
          <IconTile icon={Clock} tone="blue" size="sm" />
          <h2 className="font-semibold text-ink">{pr.chartTitle}</h2>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <span className="inline-block w-4 border-t-2 border-dashed border-gold" aria-hidden />
          {fill(pr.target, { time: dur(p.weeklyTarget) })}
        </span>
      </div>
      <div className="px-5 pb-3 pt-6">
        <div className="relative h-44" role="img" aria-label={fill(pr.chartAria, { time: dur(p.weekly[last]!.minutes), target: dur(p.weeklyTarget) })}>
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
                    <span className="fade-in absolute -translate-y-1 whitespace-nowrap text-[11px] font-semibold text-ink" style={{ bottom: `${(w.minutes / top) * 100}%` }}>{dur(w.minutes)}</span>
                  )}
                  <div
                    className={`grow-up w-full max-w-10 rounded-t-md bg-gradient-to-t transition-[filter] ${met ? 'from-[#059669] to-[#34d399]' : i === last ? 'from-blue-fill to-fill-2' : 'from-blue-fill/45 to-fill-2/45'} ${hover === i ? 'brightness-110' : ''}`}
                    style={cssVars({ height: `${(w.minutes / top) * 100}%`, minHeight: w.minutes ? 3 : 0, '--i': i })}
                  />
                  {hover === i && (
                    <div className={`fade-in pointer-events-none absolute top-0 z-10 w-max rounded-xl ${i >= p.weekly.length - 2 ? 'end-0' : i <= 1 ? 'start-0' : 'left-1/2 -translate-x-1/2'} border border-line bg-surface-solid px-3 py-2 text-xs shadow-lg`}>
                      <p className="font-semibold text-ink">{fill(pr.weekOf, { date: short(w.weekStart) })}</p>
                      <p className="text-muted">{parts([fill(pr.studied, { time: dur(w.minutes) }), met ? pr.targetMet : ''])}</p>
                      <p className="text-muted">{w.quizzes ? `${plural(pr.quizzes, w.quizzes)}${t.common.dot}${w.quizPercent}%` : pr.noQuizzes}</p>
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
              <span className={`absolute whitespace-nowrap ${i === last ? 'end-0 font-semibold text-ink' : 'left-1/2 -translate-x-1/2'} ${i !== last && (last - i) % (every * 2) !== 0 ? 'hidden sm:inline' : ''}`}>
                {i === last ? pr.thisWeek : (last - i) % every === 0 && last - i >= every ? axis(w.weekStart) : ''}
              </span>
            </span>
          ))}
        </div>
        <p className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted" aria-hidden>
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-sm bg-[#34d399]" />{pr.legendMet}</span>
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-sm bg-blue-fill/60" />{pr.legendBelow}</span>
        </p>
        <table className="sr-only">
          <caption>{pr.chartTitle}</caption>
          <thead><tr><th>{pr.colWeekOf}</th><th>{pr.colStudied}</th><th>{pr.colQuizzes}</th></tr></thead>
          <tbody>
            {p.weekly.map((w) => <tr key={w.weekStart}><td>{short(w.weekStart)}</td><td>{dur(w.minutes)}</td><td>{w.quizzes}</td></tr>)}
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
  const { t, fill, plural, day, dur, names } = useI18n();
  const pr = t.progress;
  const labels = [names.daysShort[1], '', names.daysShort[3], '', names.daysShort[5], '', names.daysShort[0]];
  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <div className="flex items-center gap-3">
          <IconTile icon={CalendarDays} tone="indigo" size="sm" />
          <h2 className="font-semibold text-ink">{pr.studyDays}</h2>
        </div>
        <span className="flex items-center gap-1 text-xs text-muted">
          {pr.less}{LEVELS.map((c) => <span key={c} className={`h-2.5 w-2.5 rounded-sm ${c}`} aria-hidden />)}{pr.more}
        </span>
      </div>
      <div className="overflow-x-auto px-5 py-4">
        <div
          className="grid grid-flow-col grid-rows-7 gap-[3px] sm:gap-1"
          style={{ gridTemplateColumns: `auto repeat(${p.weeks}, minmax(10px, 1fr))`, maxWidth: p.weeks * 30 + 36 }}
        >
          {labels.map((d, i) => <span key={`l${i}`} aria-hidden className="self-center pe-1.5 text-[10px] leading-none text-muted">{d}</span>)}
          {p.days.map((d, k) => (
            <span
              key={d.date}
              title={d.quizzes
                ? fill(pr.dayTitleQuizzes, { date: day(d.date), time: d.minutes ? dur(d.minutes) : pr.noStudy, quizzes: plural(pr.quizzes, d.quizzes) })
                : fill(pr.dayTitle, { date: day(d.date), time: d.minutes ? dur(d.minutes) : pr.noStudy })}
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
  const { t, fill, plural, dur, parts } = useI18n();
  const pr = t.progress;
  const { total: n, mastered: m, studied: s } = c.topics;
  const stats = [
    fill(pr.studied, { time: dur(c.minutes) }),
    c.quizPercent !== null ? fill(pr.courseQuizzes, { n: c.quizPercent }) : pr.noQuizzesLower,
    c.openMistakes ? plural(pr.openMistakes, c.openMistakes) : null,
    c.cards ? plural(pr.cardsLearned, c.cards, { learned: c.learnedCards }) : null,
  ].filter(Boolean);
  return (
    <li className="px-5 py-3.5">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span dir="auto" className="truncate text-sm font-semibold text-ink">{c.title}</span>
          {c.official && <span className="chip shrink-0 bg-blue-pale text-blue">{t.setup.official}</span>}
        </span>
        <span className="shrink-0 text-xs font-medium text-muted">{n ? fill(pr.masteredOf, { m, n }) : pr.noTopics}</span>
      </div>
      {n > 0 && (
        <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-bg-subtle" role="img" aria-label={fill(pr.topicsAria, { m, n, s, fresh: n - m - s })}>
          {m > 0 && <div className="bar-reveal rounded-full bg-gradient-to-r from-[#16a34a] to-[#4ade80]" style={cssVars({ width: `${(m / n) * 100}%`, '--d': `${200 + i * 80}ms` })} />}
          {s > 0 && <div className="bar-reveal rounded-full bg-gradient-to-r from-blue-fill to-fill-2" style={cssVars({ width: `${(s / n) * 100}%`, '--d': `${320 + i * 80}ms` })} />}
        </div>
      )}
      <p className="mt-1.5 text-xs text-muted">{parts(stats)}</p>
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
      <Link href={href} className="group inline-flex shrink-0 items-center gap-1 text-xs font-medium text-blue hover:underline">{link}<ArrowRight size={12} aria-hidden className="arrow-nudge rtl:-scale-x-100" /></Link>
    </div>
  );
}

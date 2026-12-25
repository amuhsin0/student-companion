'use client';

import {
  AlertTriangle, ArrowUp, BarChart3, BookOpen, CalendarDays, Check, Clock, Exam, Flame, GraduationCap, Layers, ListChecks,
  MessageCircle, Moon, Play, Plus, Sparkles, Sun, Sunrise, Timer, Trophy, type IconType,
} from '@/components/icons';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { ChartStart } from '@/components/chart-start';
import { FirstSteps } from '@/components/first-steps';
import { FocusBox } from '@/components/focus-box';
import { HowItWent } from '@/components/how-it-went';
import { useI18n } from '@/components/i18n-provider';
import { NOTIFICATION_LOOK } from '@/components/notification-look';
import { ReminderPrompt } from '@/components/reminder-prompt';
import { EmptyState, ErrorNote, Panel, ProgressRing, Skeleton, StatTile, cssVars } from '@/components/ui';
import { celebrate } from '@/lib/celebrate';
import { useSynced } from '@/lib/changes';
import { TUTOR_ON } from '@/lib/features';
import { onFocusSaved, openFocus } from '@/lib/focus';
import { libraryApi, type LibrarySummary } from '@/lib/library';
import { currentUniversity, getMe } from '@/lib/me';
import {
  HAND_IN, addDays, fromMin, isMissing, plannerApi, toMin, weekday,
  type Assessment, type Course, type FixedEvent, type Plan, type PlanItem,
} from '@/lib/planner';
import { loadProgress, useProgress, type Progress } from '@/lib/progress';
import { TUTOR_DRAFT_KEY } from '@/lib/tutor';

interface Data { plan: Plan; courses: Course[]; assessments: Assessment[]; fixed: FixedEvent[]; library: LibrarySummary | null }
type Row = { key: string; start: string; end: string; title: string; sub?: string; item?: PlanItem; cls?: boolean };

const daysTo = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Good morning / afternoon / evening, with a matching picture, and the light that falls on the banner at that time. */
function greeting(): { word: 'morning' | 'afternoon' | 'evening'; icon: IconType; light: string } {
  const h = new Date().getHours();
  if (h < 12) return { word: 'morning', icon: Sunrise, light: '#ffb27a' };
  if (h < 18) return { word: 'afternoon', icon: Sun, light: '#7cc8ff' };
  return { word: 'evening', icon: Moon, light: '#c084fc' };
}

/** Two layers of soft waves that roll along the foot of the banner. */
function Waves() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-20 overflow-hidden">
      {([['20s', 'M0 46Q150 4 300 46T600 46T900 46T1200 46V80H0Z', 0.06], ['13s', 'M0 58Q100 30 200 58T400 58T600 58T800 58T1000 58T1200 58V80H0Z', 0.07]] as const).map(([time, path, light]) => (
        <svg key={time} viewBox="0 0 1200 80" preserveAspectRatio="none" className="wave-x absolute bottom-0 left-0 h-full" style={cssVars({ '--t': time })}>
          <path d={path} fill="#fff" fillOpacity={light} />
        </svg>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    currentUniversity().then(setUni);
  }, []);
  const first = (user.displayName ?? '').split(' ')[0];
  if (uni === undefined) return <DashboardLoading first={first} />;
  if (uni === null) {
    return (
      <>
        <div className="mb-5"><Hero first={first} summary={t.dashboard.welcomeNoUni} /></div>
        <EmptyState title={t.dashboard.emptyTitle} body={t.dashboard.emptyBody} />
      </>
    );
  }
  return <Today uni={uni} first={first} />;
}

/** The ways on from the banner: glass buttons, the icon over the word on phones and beside it on computers. */
const go = 'glass-btn flex min-w-0 flex-col items-center justify-center gap-1 rounded-[18px] px-1.5 py-2.5 text-center text-xs font-bold leading-tight text-white transition-transform hover:-translate-y-0.5 active:scale-95 sm:flex-row sm:gap-2 sm:px-4 sm:text-sm';

/** The greeting banner: the date, a greeting, their school and today's ring; a line about today; the next session with its Start button; and the ways on. */
function Hero({ first, summary, done = 0, planned = 0, next, now = 0, begin = false, className = '' }: {
  first: string; summary: React.ReactNode; done?: number; planned?: number; next?: Row; now?: number; begin?: boolean; className?: string;
}) {
  const { t, fill, date, dur } = useI18n();
  const { word, icon: Icon, light } = greeting();
  const [school, setSchool] = useState<string | null>(null);
  useEffect(() => { getMe<{ user: { school: string | null } }>().then((m) => setSchool(m.user.school)).catch(() => {}); }, []);
  const greet = t.dashboard[word];
  const share = planned ? done / planned : 0;
  return (
    <section className={`brand-panel brand-card relative flex flex-col justify-center overflow-hidden rounded-[30px] p-5 sm:p-7 ${className}`}>
      <div aria-hidden className="halo pointer-events-none absolute -end-24 -top-32 size-[24rem] rounded-full" style={{ background: `radial-gradient(circle, ${light}2e, transparent 66%)` }} />
      <Waves />
      <div className="relative flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="glass-btn inline-flex max-sm:-me-26 items-center gap-1.5 rounded-full py-1.5 whitespace-nowrap pe-3.5 ps-2.5 text-xs font-bold">
            <Icon size={19} aria-hidden className="text-sun" />
            {date(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h1 className="mt-3 text-2xl font-extrabold leading-tight tracking-tight sm:text-4xl">{first ? fill(t.dashboard.greetName, { word: greet, name: first }) : greet}</h1>
          {school && <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold"><GraduationCap size={18} aria-hidden /><span dir="auto" className="line-clamp-1">{school}</span></p>}
        </div>
        {planned > 0 && (
          <ProgressRing className="max-sm:mt-11" value={share} size={92} stroke={10} from="#ffe27a" to="#ffc92e" track="rgb(8 8 60 / 0.3)" label={fill(t.dashboard.ringLabel, { done: dur(done), planned: dur(planned) })}>
            <div className="leading-none">
              <p className="text-xl font-extrabold" dir="ltr">{Math.round(share * 100)}%</p>
              <p className="mt-0.5 text-3xs font-bold">{t.dashboard.ofToday}</p>
            </div>
          </ProgressRing>
        )}
      </div>
      <p className="relative mt-2.5 max-w-xl text-sm font-medium leading-relaxed sm:text-md">{summary}</p>
      {next ? (
        <div className="glass-btn relative mt-4 flex flex-wrap items-center gap-3 rounded-[22px] p-3">
          <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white text-fill-2">{next.cls ? <GraduationCap size={29} /> : <BookOpen size={29} />}</span>
          <div className="min-w-0 flex-[1_1_9rem]">
            <p className="flex items-center gap-2 text-xs font-bold">
              <span className="pulse-dot size-2 shrink-0 rounded-full bg-[#86efac]" aria-hidden />
              {toMin(next.start) <= now ? t.dashboard.now : t.dashboard.next}<span dir="ltr">{next.start}</span>
            </p>
            <p className="line-clamp-3 text-md font-extrabold leading-snug"><bdi>{next.title}</bdi></p>
          </div>
          {next.item && (
            <button type="button" aria-label={fill(t.focus.startAria, { title: next.title })} onClick={() => openFocus({ target: { itemId: next.item!.id, title: next.title, courseId: next.item!.courseId }, minutes: next.item!.minutes })} className="btn-sun flex-[1_0_auto] sm:flex-none">
              <Play size={19} aria-hidden /> {t.focus.start}
            </button>
          )}
        </div>
      ) : begin ? (
        <Link href="/courses?new" className="btn-sun relative mt-4 self-stretch sm:self-start"><Plus size={21} aria-hidden /> {t.dashboard.addFirst}</Link>
      ) : (
        <Link href="/planner" className="btn-sun relative mt-4 self-stretch sm:self-start"><CalendarDays size={21} aria-hidden /> {t.dashboard.openPlanner}</Link>
      )}
      <div className="relative mt-3 grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
        <Link href="/planner" className={go}><CalendarDays size={25} aria-hidden /> {t.nav.items.planner.label}</Link>
        <Link href={TUTOR_ON ? '/tutor' : '/courses'} className={go}>
          {TUTOR_ON ? <><Sparkles size={25} aria-hidden /> {t.nav.items.tutor.label}</> : <><GraduationCap size={25} aria-hidden /> {t.nav.items.courses.label}</>}
        </Link>
        <button type="button" onClick={() => openFocus()} className={go}><Timer size={25} aria-hidden /> {t.focus.title}</button>
      </div>
    </section>
  );
}

function DashboardLoading({ first }: { first: string }) {
  const { t } = useI18n();
  return (
    <div role="status" className="grid grid-cols-12 gap-4 lg:gap-5">
      <span className="sr-only">{t.dashboard.loading}</span>
      <Hero first={first} summary={<span className="inline-block h-4 w-64 max-w-full animate-pulse rounded bg-white/20" />} className="col-span-12 lg:col-span-8" />
      <Skeleton className="col-span-12 h-60 rounded-3xl lg:col-span-4" />
      {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="col-span-6 h-32 rounded-3xl lg:col-span-3" />)}
      <Skeleton className="col-span-12 h-72 rounded-3xl lg:col-span-7" />
      <Skeleton className="col-span-12 h-72 rounded-3xl lg:col-span-5" />
    </div>
  );
}

function Today({ uni, first }: { uni: string; first: string }) {
  const { t, fill, plural, dur, err, list, parts } = useI18n();
  const d0 = t.dashboard;
  const planner = useMemo(() => plannerApi(uni, true), [uni]);
  const library = useMemo(() => libraryApi(uni, true), [uni]);
  const progress = useProgress(uni);
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // In a space of their own, students add their courses themselves.
  const [personal, setPersonal] = useState(false);
  useEffect(() => { getMe<{ memberships: { university: { kind: string } }[] }>().then((m) => setPersonal(m.memberships[0]?.university.kind === 'personal')).catch(() => {}); }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [plan, courses, assessments, fixed, lib] = await Promise.all([
        planner.plan(), planner.courses(), planner.assessments(), planner.fixedEvents(), library.summary().catch(() => null),
      ]);
      setD({ plan, courses, assessments, fixed, library: lib });
    } catch (e) {
      setError(err(e));
    }
  }, [planner, library, err]);
  useEffect(() => { void load(); }, [load]);
  // Changes made offline have reached the server: what it made of them is read.
  useSynced(() => void load());
  // A focus timer that has just been saved is a session done.
  useEffect(() => onFocusSaved(() => void load()), [load]);

  const toggle = async (it: PlanItem, button: HTMLElement) => {
    setBusy(true);
    try {
      const plan = await planner.tick(it, !it.done);
      setD((x) => (x ? { ...x, plan } : x));
      if (!it.done) celebrate(button, { count: 18, power: 0.7 });
      library.summary().then((lib) => setD((x) => (x ? { ...x, library: lib } : x))).catch(() => {});
      // Ticking a session off adds to today's study time, the chart and the streak.
      loadProgress(uni, true).catch(() => {});
    } catch (e) {
      if (isMissing(e)) await load();
      setError(err(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !d) return <><div className="mb-5"><Hero first={first} summary={d0.loadFailed} /></div><ErrorNote text={error} onRetry={() => void load()} /></>;
  if (!d) return <DashboardLoading first={first} />;

  const { plan, courses, assessments, fixed, library: lib } = d;
  const hasTopics = courses.some((c) => c.topics.length);
  const today = plan.today;
  const courseName = (id?: string) => courses.find((c) => c.id === id)?.title;

  // Today's study sessions and classes, in time order.
  const items = plan.items.filter((i) => i.date === today);
  const classes = fixed.filter((f) => f.start && f.end && (f.date === today || (f.date === null && f.weekday === weekday(today))));
  const rows: Row[] = [
    ...items.map((i) => ({ key: i.id, start: i.start, end: fromMin(toMin(i.start) + i.minutes), title: i.title, sub: parts([courseName(i.courseId), i.why]), item: i })),
    ...classes.map((f) => ({ key: 'f' + f.id, start: f.start!, end: f.end!, title: f.title, cls: true })),
  ].sort((a, b) => a.start.localeCompare(b.start));
  const next = rows.find((r) => toMin(r.end) > plan.nowMinutes && !r.item?.done);

  const planned = items.reduce((s, i) => s + i.minutes, 0);
  const done = items.filter((i) => i.done).reduce((s, i) => s + i.minutes, 0);
  const upcoming = assessments
    .filter((a) => !a.done && a.date >= today && a.date <= addDays(today, 21))
    .sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')));
  const thisWeek = upcoming.filter((a) => a.date <= addDays(today, 7)).length;
  const risk = new Map(plan.atRisk.map((r) => [r.assessmentId, r.reason]));
  const sessionsLeft = items.filter((i) => !i.done).length;

  const summary = rows.length === 0
    ? (courses.length ? d0.nothingToday : d0.nothingNoCourses)
    : sessionsLeft === 0 && items.length
      ? (first ? fill(d0.allDoneName, { name: first }) : d0.allDone)
      : [
          fill(d0.left, { items: list([sessionsLeft ? plural(d0.sessions, sessionsLeft) : '', classes.length ? plural(d0.classes, classes.length) : ''].filter(Boolean)) }),
          thisWeek ? plural(d0.dueThisWeek, thisWeek) : '',
        ].filter(Boolean).join(' ');

  // Someone who has not studied here yet, with nothing to count down to: the first steps, in place of the next exam.
  const begin = personal && !upcoming.length && !!progress && !progress.days.some((x) => x.minutes);

  const last8 = progress?.days.slice(-8).map((x) => x.minutes);
  const quizSpark = progress?.recentQuizzes.slice(0, 8).reverse().map((q) => q.percent);

  return (
    <div className="grid grid-cols-12 gap-3.5 sm:gap-4 lg:gap-5">
      <Hero first={first} summary={summary} done={done} planned={planned} next={next} now={plan.nowMinutes} begin={begin && !courses.length} className="col-span-12 lg:col-span-8" />
      {begin ? (
        <FirstSteps course={courses.at(-1)?.id} exam={assessments.length > 0} className="col-span-12 lg:col-span-4" />
      ) : <NextExam upcoming={upcoming} courses={courses} plan={plan} risk={risk} className="col-span-12 lg:col-span-4" />}

      {error && <div className="col-span-12"><ErrorNote text={error} /></div>}
      <HowItWent assessments={assessments} courses={courses} today={today} now={plan.nowMinutes} client={planner} onSaved={() => { planner.assessments().then((x) => setD((y) => (y ? { ...y, assessments: x } : y))).catch(() => {}); }} className="col-span-12" />
      <ReminderPrompt className="col-span-12" />
      <FocusBox uni={uni} className="col-span-12" />

      <StatTile tone="blue" className="col-span-6 lg:col-span-3" icon={Clock} label={d0.studyToday} display={dur(planned ? done : 0)} hint={planned ? fill(d0.ofPlanned, { planned: dur(planned) }) : d0.nothingPlanned} spark={last8} href="/planner" />
      <StatTile
        tone="sun"
        className="col-span-6 lg:col-span-3"
        icon={Flame}
        label={t.progress.dayStreak}
        display={progress ? plural(t.progress.days, progress.totals.streak) : '–'}
        hint={progress ? (progress.totals.activeToday ? d0.streakDone : progress.totals.streak ? d0.streakKeep : d0.streakStart) : undefined}
        spark={last8}
        href="/progress"
      />
      <StatTile tone="violet" className="col-span-6 lg:col-span-3" icon={Layers} label={d0.cardsDue} value={lib?.cardsDue ?? 0} hint={lib?.openMistakes ? plural(d0.mistakesToFix, lib.openMistakes) : d0.readyToReview} href="/library" warn={(lib?.openMistakes ?? 0) > 0} />
      <StatTile
        tone="emerald"
        className="col-span-6 lg:col-span-3"
        icon={Trophy}
        label={t.progress.quizAverage}
        display={progress?.totals.quizPercent != null ? `${Math.round(progress.totals.quizPercent)}%` : '–'}
        hint={progress ? (progress.totals.quizzes ? plural(t.progress.quizzes, progress.totals.quizzes) : t.progress.noQuizzesYet) : undefined}
        spark={quizSpark}
        href="/progress"
      />

      <WeekChart progress={progress} className="col-span-12 lg:col-span-7" />

      <Panel icon={ListChecks} tone="emerald" title={d0.today} aside={t.nav.items.planner.label} href="/planner" className="col-span-12 lg:col-span-5">
        {rows.length === 0 ? (
          <EmptyState compact title={d0.freeDay} body={courses.length ? d0.freeDayCourses : d0.freeDayNoCourses} />
        ) : (
          <ol className="@container flex flex-col gap-2">
            {rows.map((r, i) => {
              const isNext = r === next;
              const past = toMin(r.end) <= plan.nowMinutes;
              const finished = r.item?.done;
              const dim = finished || (r.cls && past);
              const stripe = finished ? 'bg-success-fill' : r.cls ? 'bg-[#94a3b8]' : isNext ? 'tone-navy' : 'bg-spark';
              return (
                <li
                  key={r.key}
                  className={`msg-in flex items-center gap-3 rounded-2xl border px-3 py-2.5 ${isNext ? 'border-blue/50 bg-blue-pale shadow-[0_0_0_3px_rgb(var(--accent-rgb)/0.14)]' : 'border-line bg-bg-subtle'} ${dim ? 'opacity-60' : ''}`}
                  style={{ animationDelay: `${120 + i * 50}ms` }}
                >
                  <span className="hidden w-12 shrink-0 font-mono text-xs font-bold text-muted @sm:block">{r.start}</span>
                  <span aria-hidden className={`w-1 self-stretch rounded-full ${stripe}`} />
                  {r.item ? (
                    <button
                      aria-label={fill(r.item.done ? d0.markNotDone : d0.markDone, { title: r.title })}
                      aria-pressed={!!r.item.done}
                      disabled={busy}
                      onClick={(e) => toggle(r.item!, e.currentTarget)}
                      className={`tap-more grid size-6 shrink-0 place-items-center rounded-full border-2 transition-all duration-200 active:scale-90 ${
                        r.item.done ? 'border-success-fill bg-success-fill text-white' : 'border-line bg-surface-solid hover:border-blue hover:shadow-[0_0_0_4px_rgb(var(--accent-rgb)/0.14)]'
                      }`}
                    >
                      {r.item.done && (
                        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="check-draw" /></svg>
                      )}
                    </button>
                  ) : (
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-solid text-muted ring-1 ring-line" aria-label={d0.class}>
                      <GraduationCap size={16} aria-hidden />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-xs font-bold text-muted @sm:hidden"><span dir="ltr">{r.start}–{r.end}</span></p>
                    <p className={`line-clamp-3 text-sm font-bold text-ink ${finished ? 'line-through decoration-2' : ''}`}><bdi>{r.title}</bdi></p>
                    {r.sub && <p className="line-clamp-1 text-xs text-muted">{r.sub}</p>}
                  </div>
                  {finished ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-success"><Check size={16} aria-hidden />{d0.done}</span>
                  ) : isNext && r.item ? (
                    <button type="button" aria-label={fill(t.focus.startAria, { title: r.title })} onClick={() => openFocus({ target: { itemId: r.item!.id, title: r.title, courseId: r.item!.courseId }, minutes: r.item!.minutes })} className="btn-primary shrink-0 px-2.5 py-1.5 text-xs">
                      <Play size={17} aria-hidden /> <span className="hidden @sm:inline">{t.focus.start}</span>
                    </button>
                  ) : isNext ? (
                    <span className="tone-navy inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-2xs font-bold text-white">
                      <span className="pulse-dot size-1.5 rounded-full bg-white" aria-hidden />
                      {toMin(r.start) <= plan.nowMinutes ? d0.now : d0.next}
                    </span>
                  ) : (
                    <span className="shrink-0 text-xs font-bold text-muted">{r.cls ? d0.class : d0.later}</span>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {plan.unplaced.length > 0 && (
          <p className="mt-3 flex items-center gap-2 rounded-xl bg-gold-soft/60 px-3 py-2 text-xs font-medium text-warning">
            <AlertTriangle size={17} aria-hidden />
            {plural(d0.didNotFit, plan.unplaced.length)}
          </p>
        )}
      </Panel>

      {TUTOR_ON && <AskTutor className="col-span-12 lg:col-span-7" />}
      <StudyDays progress={progress} wide={!TUTOR_ON && !hasTopics} className={TUTOR_ON || hasTopics ? 'col-span-12 lg:col-span-5' : 'col-span-12'} />

      {hasTopics && (
        <Panel icon={GraduationCap} tone="violet" title={d0.topicsByCourse} aside={d0.courses} href="/courses" className={TUTOR_ON ? 'col-span-12' : 'col-span-12 lg:col-span-7'}>
          <ul className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
            {courses.filter((c) => c.topics.length).map((c, i) => {
              const n = c.topics.length;
              const m = c.topics.filter((x) => x.status === 'mastered').length;
              const s = c.topics.filter((x) => x.status === 'studied').length;
              return (
                <li key={c.id}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                    <span dir="auto" className="truncate font-semibold text-ink">{c.title}</span>
                    <span className="shrink-0 text-xs font-bold text-ink" dir="ltr">{Math.round(((m + s * 0.5) / n) * 100)}%</span>
                  </div>
                  <div className="bar-reveal flex h-2.5 gap-0.5 overflow-hidden rounded-full border border-line bg-bg-subtle" style={cssVars({ '--d': `${250 + i * 120}ms` })} role="img" aria-label={fill(d0.topicsAria, { m, n, s })}>
                    <div className="rounded-full bg-gradient-to-r from-[#16a34a] to-[#4ade80]" style={{ width: `${(m / n) * 100}%` }} />
                    <div className="rounded-full bg-gradient-to-r from-blue-fill to-fill-2" style={{ width: `${(s / n) * 100}%` }} />
                  </div>
                  <p className="mt-1 text-2xs text-muted">{fill(d0.topicsLine, { m, s, k: n - m - s })}</p>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </div>
  );
}

/** The next exam or deadline: how long until it, how ready you are (its topics mastered or studied), and what follows it. */
function NextExam({ upcoming, courses, plan, risk, className }: {
  upcoming: Assessment[]; courses: Course[]; plan: Plan; risk: Map<string, string>; className: string;
}) {
  const { t, fill, plural, day, parts } = useI18n();
  const d0 = t.dashboard;
  const a = upcoming[0];
  if (!a) {
    return (
      <Panel icon={Exam} tone="rose" title={d0.nextExam} className={className}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-4 text-center">
          <span aria-hidden className="tone-emerald tone-shadow grid size-12 place-items-center rounded-2xl text-white"><Check size={25} /></span>
          <p className="max-w-56 text-sm text-muted">{d0.noExam}</p>
        </div>
      </Panel>
    );
  }
  const course = courses.find((c) => c.id === a.courseId);
  const topics = (course?.topics ?? []).filter((x) => a.topicIds.includes(x.id));
  const ready = topics.length ? (topics.filter((x) => x.status === 'mastered').length + topics.filter((x) => x.status === 'studied').length * 0.5) / topics.length : null;
  const left = Math.max(0, daysTo(plan.today, a.date) * 1440 + toMin(a.time ?? '09:00') - plan.nowMinutes);
  const days = Math.floor(left / 1440);
  const hours = Math.floor((left % 1440) / 60);
  const why = risk.get(a.id);
  const urgent = days <= 2;
  const exam = !HAND_IN.has(a.type);
  return (
    <Panel {...(exam ? { icon: Exam, tone: 'rose' as const } : NOTIFICATION_LOOK.assignment)} title={exam ? d0.nextExam : d0.nextDeadline} aside={d0.all} href="/planner" className={className}>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className={`text-4xl font-extrabold leading-none tracking-tight ${urgent ? 'text-error' : 'text-ink'}`}>{days ? plural(t.progress.days, days) : fill(d0.hoursShort, { n: hours })}</span>
        {days > 0 && <span className="text-base font-semibold text-muted">{fill(d0.hoursShort, { n: hours })}</span>}
      </p>
      <p dir="auto" className="mt-3 line-clamp-2 text-lg font-extrabold leading-snug text-ink wrap-anywhere">{a.title}</p>
      <p className="text-xs text-muted">{parts([t.planner.types[a.type] ?? a.type, a.weightPercent != null ? `${a.weightPercent}%` : '', course?.title, `${day(a.date)}${a.time ? ` · ${a.time}` : ''}`])}</p>
      {ready !== null ? (
        <>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full border border-line bg-bg-subtle" role="img" aria-label={`${d0.readiness} ${Math.round(ready * 100)}%`}>
            <div className="bar-reveal h-full rounded-full bg-gradient-to-r from-blue-fill to-fill-2" style={{ width: `${Math.max(4, ready * 100)}%` }} />
          </div>
          <p className="mt-1.5 flex justify-between text-xs text-muted"><span>{d0.readiness}</span><b className="text-ink" dir="ltr">{Math.round(ready * 100)}%</b></p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {topics.slice(0, 4).map((x) => (
              <span key={x.id} dir="auto" className="max-w-full truncate rounded-lg border border-line bg-bg-subtle px-2 py-1 text-xs font-semibold text-muted">{x.title}</span>
            ))}
          </div>
        </>
      ) : (
        <p className="mt-3 text-xs text-muted">{d0.noExamTopics}</p>
      )}
      {why && <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-warning"><AlertTriangle size={16} aria-hidden />{why}</p>}
      {upcoming.length > 1 && (
        <div className="mt-auto pt-4">
          <p className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-muted">{d0.afterThat}</p>
          <ul className="space-y-1">
            {upcoming.slice(1, 3).map((x) => {
              const n = daysTo(plan.today, x.date);
              return (
                <li key={x.id} className="flex items-center gap-2 text-sm">
                  <span dir="auto" className="min-w-0 flex-1 truncate font-medium text-ink">{x.title}</span>
                  <span className={`shrink-0 text-xs font-bold ${n <= 7 ? 'text-warning' : 'text-muted'}`}>{n === 0 ? t.calendar.today : n === 1 ? t.calendar.tomorrow : plural(t.calendar.inDays, n)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Panel>
  );
}

/** Minutes studied on each of the last seven days: today's column is lit and labelled, and a tap shows another day's. */
function WeekChart({ progress, className }: { progress: Progress | null; className: string }) {
  const { t, fill, day, dur } = useI18n();
  const d0 = t.dashboard;
  const [picked, setPicked] = useState(6);
  if (!progress) return <Skeleton className={`h-72 rounded-3xl ${className}`} />;
  const week = progress.days.slice(-7);
  const total = week.reduce((s, x) => s + x.minutes, 0);
  const daily = progress.weeklyTarget / 7;
  const top = Math.max(daily, ...week.map((x) => x.minutes), 30);
  return (
    <Panel icon={BarChart3} tone="blue" title={d0.studyWeek} aside={fill(d0.ofTarget, { done: dur(total), target: dur(progress.weeklyTarget) })} href="/progress" className={className}>
      {total === 0 ? <ChartStart className="mt-4 flex-1" /> : <div role="img" aria-label={week.map((x) => fill(t.progress.dayTitle, { date: day(x.date, { weekday: 'long' }), time: x.minutes ? dur(x.minutes) : t.progress.noStudy })).join('. ')}>
        <div className="relative mt-6 flex h-40 items-end gap-2 sm:gap-3.5">
          {daily > 0 && <span aria-hidden className="absolute inset-x-0 border-t border-dashed border-blue/40" style={{ bottom: `${(daily / top) * 100}%` }} />}
          {week.map((x, i) => {
            const lit = i === picked;
            const h = x.minutes ? Math.max(6, (x.minutes / top) * 100) : 3;
            return (
              <div key={x.date} onClick={() => setPicked(i)} className="relative flex h-full min-w-0 flex-1 cursor-pointer items-end justify-center">
                <div
                  title={fill(t.progress.dayTitle, { date: day(x.date, { weekday: 'long', day: 'numeric', month: 'long' }), time: x.minutes ? dur(x.minutes) : t.progress.noStudy })}
                  className={`grow-up relative w-full max-w-11 rounded-b-md rounded-t-xl bg-gradient-to-t from-blue-fill to-fill-2 shadow-[inset_0_1px_0_rgb(255_255_255/0.45)] transition-[opacity,box-shadow] duration-300 ${lit ? 'shadow-[inset_0_1px_0_rgb(255_255_255/0.45),0_0_30px_-4px_rgb(var(--accent-rgb)/0.9)]' : 'opacity-45'}`}
                  style={{ height: `${h}%`, ...cssVars({ '--i': i }) }}
                >
                  {lit && x.minutes > 0 && (
                    <span className={`absolute -top-7 whitespace-nowrap ${i === 0 ? 'start-0' : i === week.length - 1 ? 'end-0' : 'left-1/2 -translate-x-1/2'}`}>
                      <span className="app-pop block rounded-lg bg-ink px-2 py-0.5 text-2xs font-bold text-bg">{dur(x.minutes)}</span>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div aria-hidden className="mt-2 flex gap-2 sm:gap-3.5">
          {week.map((x, i) => (
            <span key={x.date} className={`min-w-0 flex-1 truncate text-center text-xs font-semibold ${i === picked ? 'text-ink' : 'text-muted'}`}>
              <span className="sm:hidden" dir="ltr">{Number(x.date.slice(8))}</span>
              <span className="hidden sm:inline">{day(x.date, { weekday: 'short' })}</span>
            </span>
          ))}
        </div>
      </div>}
    </Panel>
  );
}

/** Ask the AI Tutor straight from the dashboard: the question (or a suggestion) opens the tutor with it filled in. */
function AskTutor({ className }: { className: string }) {
  const { t } = useI18n();
  const d0 = t.dashboard;
  const router = useRouter();
  const [q, setQ] = useState('');
  const open = (text: string) => {
    try {
      if (text.trim()) sessionStorage.setItem(TUTOR_DRAFT_KEY, text.trim());
    } catch {
      // Storage refused: the tutor still opens, empty.
    }
    router.push('/tutor');
  };
  return (
    <Panel icon={Sparkles} title={t.nav.items.tutor.label} aside={d0.usesMaterials} className={className}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          open(q);
        }}
        className="flex items-center gap-2 rounded-2xl border border-line bg-bg-subtle p-1.5 ps-4 transition-colors focus-within:border-blue/50"
      >
        <MessageCircle size={22} aria-hidden className="shrink-0 text-blue" />
        <input
          dir="auto"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={d0.askPlaceholder}
          aria-label={t.tutor.question}
          maxLength={4000}
          className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none placeholder:text-muted"
        />
        <button type="submit" aria-label={t.nav.items.tutor.label} className="btn-primary size-10 shrink-0 rounded-xl p-0">
          <ArrowUp size={20} aria-hidden />
        </button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {t.tutor.suggestions.map((s) => (
          <button key={s} type="button" onClick={() => open(s)} className="rounded-xl border border-line bg-bg-subtle px-3 py-2 text-xs font-semibold text-muted transition-colors hover:border-blue/50 hover:text-ink">
            {s}
          </button>
        ))}
      </div>
    </Panel>
  );
}

/** The last six weeks, one square a day, darker the more was studied. */
/** The last six weeks as squares, in three rows; `wide` puts them in one row when the panel has the whole width. */
function StudyDays({ progress, wide = false, className }: { progress: Progress | null; wide?: boolean; className: string }) {
  const { t, fill, day, dur } = useI18n();
  const d0 = t.dashboard;
  if (!progress) return <Skeleton className={`h-56 rounded-3xl ${className}`} />;
  const cells = progress.days.slice(-42);
  const active = cells.filter((x) => x.minutes > 0 || x.quizzes > 0).length;
  const level = (m: number) => (m <= 0 ? 'border border-line bg-bg-subtle' : m < 30 ? 'bg-blue-fill/30' : m < 60 ? 'bg-blue-fill/60' : 'bg-blue-fill shadow-[0_0_12px_-3px_rgb(var(--accent-rgb)/0.9)]');
  return (
    <Panel icon={CalendarDays} tone="sun" title={t.progress.studyDays} aside={d0.lastSixWeeks} href="/progress" className={className}>
      <div className={`grid grid-cols-[repeat(14,minmax(0,1fr))] gap-1.5 ${wide ? 'lg:grid-cols-[repeat(42,minmax(0,1fr))]' : ''}`}>
        {cells.map((x, i) => (
          <span
            key={x.date}
            title={fill(t.progress.dayTitle, { date: day(x.date, { weekday: 'short', day: 'numeric', month: 'short' }), time: x.minutes ? dur(x.minutes) : t.progress.noStudy })}
            className={`pop-in aspect-square rounded-md ${level(x.minutes)}`}
            style={cssVars({ '--i': i })}
          />
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted">
        <span>{fill(d0.daysOf, { n: active, total: cells.length })}</span>
        <span className="flex items-center gap-1">
          {t.progress.less}
          <span aria-hidden className="size-2.5 rounded-sm border border-line bg-bg-subtle" />
          <span aria-hidden className="size-2.5 rounded-sm bg-blue-fill/30" />
          <span aria-hidden className="size-2.5 rounded-sm bg-blue-fill/60" />
          <span aria-hidden className="size-2.5 rounded-sm bg-blue-fill" />
          {t.progress.more}
        </span>
      </div>
    </Panel>
  );
}


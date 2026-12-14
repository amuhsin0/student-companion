'use client';

import {
  AlertTriangle, ArrowRight, CalendarClock, CalendarDays, Clock, GraduationCap, Layers, Moon, NotebookPen,
  Sparkles, Sun, Sunrise, Target, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { EmptyState, ErrorNote, IconTile, ProgressRing, Skeleton, StatTile, Star, cssVars } from '@/components/ui';
import { celebrate } from '@/lib/celebrate';
import { kindTone } from '@/lib/kind-style';
import { libraryApi, type LibrarySummary } from '@/lib/library';
import { currentUniversity } from '@/lib/me';
import {
  addDays, dayLabel, fromMin, KIND_LABEL, messageOf, plannerApi, toMin, weekday,
  type Assessment, type Course, type FixedEvent, type Plan, type PlanItem,
} from '@/lib/planner';

interface Data { plan: Plan; courses: Course[]; assessments: Assessment[]; fixed: FixedEvent[]; library: LibrarySummary | null }
type Row = { key: string; start: string; end: string; title: string; sub?: string; item?: PlanItem; cls?: boolean };

const daysTo = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const inDays = (n: number) => (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`);
const hours = (m: number) => (m < 60 ? `${m} min` : `${Math.round((m / 60) * 10) / 10} h`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Good morning / afternoon / evening, with a matching picture. */
function greeting(): { word: string; icon: LucideIcon } {
  const h = new Date().getHours();
  if (h < 12) return { word: 'Good morning', icon: Sunrise };
  if (h < 18) return { word: 'Good afternoon', icon: Sun };
  return { word: 'Good evening', icon: Moon };
}

export default function Dashboard() {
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
        <Hero first={first} summary="Welcome to ZANORA. Once you belong to a university, your plan, courses and deadlines show here." />
        <EmptyState title="Your week will show here" body="When your university adds you to its courses, you’ll see today’s classes, deadlines and study sessions." />
      </>
    );
  }
  return <Today uni={uni} first={first} />;
}

/** The greeting banner: the time of day, a line about today, and a ring of how much of today's study is done. */
function Hero({ first, summary, done = 0, planned = 0, next, now = 0, children }: {
  first: string; summary: React.ReactNode; done?: number; planned?: number; next?: Row; now?: number; children?: React.ReactNode;
}) {
  const { word, icon: Icon } = greeting();
  const share = planned ? done / planned : 0;
  return (
    <section className="brand-panel relative mb-6 overflow-hidden rounded-3xl px-6 py-7 shadow-[0_24px_50px_-28px_rgb(23_37_84/0.8)] sm:px-8">
      <div aria-hidden className="welcome-drift pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[#38bdf8]/25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:radial-gradient(rgb(255_255_255)_1px,transparent_1px)] [background-size:20px_20px] [mask-image:linear-gradient(to_left,black,transparent_70%)]" />
      <Star className="sparkle absolute right-[36%] top-5 size-4 text-gold" />
      <Star className="sparkle absolute bottom-6 right-[44%] size-2.5 text-[#fde68a]" style={cssVars({ '--d': '-1.6s' })} />
      <div className="relative flex flex-wrap items-center gap-6">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm font-medium text-white/75">
            <Icon size={16} aria-hidden className="text-gold" />
            {new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{word}{first ? `, ${first}` : ''}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/80 sm:text-base">{summary}</p>
          {(next || children) && (
            <div className="mt-5 flex flex-wrap items-center gap-2">
              {children}
              {next && (
                <span className="inline-flex max-w-full items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm ring-1 ring-white/20 backdrop-blur">
                  <span className="pulse-dot size-2 shrink-0 rounded-full bg-[#86efac]" aria-hidden />
                  <span className="truncate"><span className="text-white/70">{toMin(next.start) <= now ? 'Now' : 'Next'}:</span> {next.title} · {next.start}</span>
                </span>
              )}
            </div>
          )}
        </div>
        {planned > 0 && (
          <ProgressRing value={share} size={124} label={`${hours(done)} of ${hours(planned)} studied today`}>
            <div>
              <p className="text-2xl font-bold">{Math.round(share * 100)}%</p>
              <p className="text-[11px] text-white/70">of today</p>
            </div>
          </ProgressRing>
        )}
      </div>
    </section>
  );
}


function DashboardLoading({ first }: { first: string }) {
  return (
    <div role="status">
      <span className="sr-only">Loading your day…</span>
      <Hero first={first} summary={<span className="inline-block h-4 w-64 max-w-full animate-pulse rounded bg-white/20" />} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[6.5rem] rounded-2xl" />)}
      </div>
      <div className="grid gap-6 lg:grid-cols-5">
        <Skeleton className="h-80 rounded-2xl lg:col-span-3" />
        <Skeleton className="h-80 rounded-2xl lg:col-span-2" />
      </div>
    </div>
  );
}

function Today({ uni, first }: { uni: string; first: string }) {
  const planner = useMemo(() => plannerApi(uni), [uni]);
  const library = useMemo(() => libraryApi(uni), [uni]);
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const plan = await planner.plan();
      const [courses, assessments, fixed, lib] = await Promise.all([
        planner.courses(), planner.assessments(), planner.fixedEvents(), library.summary().catch(() => null),
      ]);
      setD({ plan, courses, assessments, fixed, library: lib });
    } catch (e) {
      setError(messageOf(e));
    }
  }, [planner, library]);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (it: PlanItem, button: HTMLElement) => {
    setBusy(true);
    try {
      const plan = await planner.updateItem(it.id, { done: !it.done });
      setD((x) => (x ? { ...x, plan } : x));
      if (!it.done) celebrate(button, { count: 18, power: 0.7 });
      library.summary().then((lib) => setD((x) => (x ? { ...x, library: lib } : x))).catch(() => {});
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !d) return <><Hero first={first} summary="Your day could not be loaded just now." /><ErrorNote text={error} onRetry={() => void load()} /></>;
  if (!d) return <DashboardLoading first={first} />;

  const { plan, courses, assessments, fixed, library: lib } = d;
  const today = plan.today;
  const courseName = (id?: string) => courses.find((c) => c.id === id)?.title;

  // Today's study sessions and classes, in time order.
  const items = plan.items.filter((i) => i.date === today);
  const classes = fixed.filter((f) => f.start && f.end && (f.date === today || (f.date === null && f.weekday === weekday(today))));
  const rows: Row[] = [
    ...items.map((i) => ({ key: i.id, start: i.start, end: fromMin(toMin(i.start) + i.minutes), title: i.title, sub: [courseName(i.courseId), i.why].filter(Boolean).join(' · '), item: i })),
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
    ? (courses.length ? 'Nothing planned today. Enjoy the time off, or add a session in My Planner.' : 'Add your courses and deadlines in My Planner, and it fills your free time with study sessions.')
    : sessionsLeft === 0 && items.length
      ? `Every study session today is done. Brilliant work${first ? `, ${first}` : ''}!`
      : `You have ${plural(sessionsLeft, 'study session')} left${classes.length ? ` and ${plural(classes.length, 'class', 'classes')}` : ''} today${thisWeek ? `, and ${plural(thisWeek, 'deadline')} this week` : ''}.`;

  return (
    <>
      <Hero first={first} summary={summary} done={done} planned={planned} next={next} now={plan.nowMinutes}>
        <Link href="/planner" className="group inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-navy shadow-lg transition-transform hover:-translate-y-0.5">
          Open My Planner <ArrowRight size={15} aria-hidden className="arrow-nudge" />
        </Link>
      </Hero>

      {error && <div className="mb-4"><ErrorNote text={error} /></div>}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={Clock} tone="blue" label="Study today" display={planned ? `${hours(done)}` : '0 min'} hint={planned ? `of ${hours(planned)} planned` : 'nothing planned'} href="/planner" />
        <StatTile icon={CalendarDays} tone="amber" label="Deadlines this week" value={thisWeek} hint={plan.atRisk.length ? `${plan.atRisk.length} need more time` : 'next 7 days'} href="/planner" warn={plan.atRisk.length > 0} />
        <StatTile icon={Layers} tone="violet" label="Flashcards due" value={lib?.cardsDue ?? 0} hint="ready to review" href="/library" />
        <StatTile icon={NotebookPen} tone="rose" label="Mistakes to fix" value={lib?.openMistakes ?? 0} hint="to put right" href="/library" />
      </div>

      <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-5">
        <section className="card overflow-hidden lg:col-span-3">
          <Header icon={CalendarClock} tone="blue" title="Today" sub={dayLabel(today, { weekday: 'long', day: 'numeric', month: 'long' })} href="/planner" link="My Planner" />
          {rows.length === 0 ? (
            <EmptyState compact title="A free day" body={courses.length ? 'Enjoy the time off, or add a session in My Planner.' : 'Add your courses and deadlines in My Planner to get a plan.'} />
          ) : (
            <ol className="relative px-3 py-3 sm:px-4">
              {/* The day's timeline: a rail with a dot or tick box for each item. */}
              <span aria-hidden className="absolute bottom-6 top-6 left-[5.5rem] w-px bg-gradient-to-b from-line via-blue/30 to-line sm:left-[8.75rem]" />
              {rows.map((r, i) => {
                const isNext = r === next;
                const past = toMin(r.end) <= plan.nowMinutes;
                const dim = r.item?.done || (r.cls && past);
                return (
                  <li
                    key={r.key}
                    className={`msg-in relative flex items-start gap-3 rounded-xl px-2 py-2.5 sm:gap-4 ${isNext ? 'bg-blue-pale ring-1 ring-blue/20' : 'hover:bg-bg-subtle'} ${dim ? 'opacity-60' : ''}`}
                    style={{ animationDelay: `${120 + i * 50}ms` }}
                  >
                    <span className="w-11 shrink-0 pt-1 text-right font-mono text-xs text-muted sm:w-[5.5rem]">{r.start}<span className="hidden sm:inline">–{r.end}</span></span>
                    {r.item ? (
                      <button
                        aria-label={r.item.done ? `Mark "${r.title}" not done` : `Mark "${r.title}" done`}
                        aria-pressed={!!r.item.done}
                        disabled={busy}
                        onClick={(e) => toggle(r.item!, e.currentTarget)}
                        className={`relative z-10 mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg border-2 transition-all duration-200 active:scale-90 ${
                          r.item.done ? 'border-success-fill bg-success-fill text-white' : 'border-line bg-surface hover:border-blue hover:shadow-[0_0_0_4px_rgb(37_99_235/0.12)]'
                        }`}
                      >
                        {r.item.done && (
                          <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="check-draw" /></svg>
                        )}
                      </button>
                    ) : (
                      <span className="relative z-10 mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-bg-subtle text-muted ring-1 ring-line" aria-label="Class">
                        <GraduationCap size={14} aria-hidden />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-semibold text-ink ${r.item?.done ? 'line-through decoration-2' : ''}`}>
                        {r.title}
                        {isNext && (
                          <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-blue-fill px-2 py-0.5 align-middle text-[11px] font-bold text-white">
                            <span className="pulse-dot size-1.5 rounded-full bg-white" aria-hidden />
                            {toMin(r.start) <= plan.nowMinutes ? 'Now' : 'Next'}
                          </span>
                        )}
                      </p>
                      {r.sub && <p className="mt-0.5 text-xs text-muted">{r.sub}</p>}
                    </div>
                    <span className={`chip hidden shrink-0 sm:inline-flex ${r.cls ? 'bg-bg-subtle text-muted' : kindTone(r.item!.kind)}`}>{r.cls ? 'Class' : KIND_LABEL[r.item!.kind] ?? r.item!.kind}</span>
                  </li>
                );
              })}
            </ol>
          )}
          {plan.unplaced.length > 0 && (
            <p className="flex items-center gap-2 border-t border-line bg-gold-soft/50 px-5 py-3 text-xs font-medium text-warning">
              <AlertTriangle size={14} aria-hidden />
              {plural(plan.unplaced.length, 'session')} did not fit this week. My Planner shows which.
            </p>
          )}
        </section>

        <div className="space-y-6 lg:col-span-2">
          <section className="card overflow-hidden">
            <Header icon={Target} tone="amber" title="Coming up" sub="Next three weeks" href="/planner" link="All" />
            <ul className="space-y-1 p-2">
              {upcoming.slice(0, 6).map((a) => {
                const n = daysTo(today, a.date);
                const why = risk.get(a.id);
                const urgent = n <= 2;
                const soon = n <= 7;
                const [, month, day] = a.date.split('-');
                return (
                  <li key={a.id} className="flex items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-bg-subtle">
                    <span className={`grid w-12 shrink-0 place-items-center rounded-xl py-1.5 text-center ${urgent ? 'tone-rose text-white' : soon ? 'tone-amber text-white' : 'bg-bg-subtle text-ink ring-1 ring-line'}`}>
                      <span className="text-base font-bold leading-none">{Number(day)}</span>
                      <span className="mt-0.5 text-[10px] font-semibold uppercase opacity-80">{new Date(Date.UTC(2000, Number(month) - 1, 1)).toLocaleString(undefined, { month: 'short', timeZone: 'UTC' })}</span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{a.title}</p>
                      <p className="truncate text-xs text-muted">
                        <span className="capitalize">{a.type}</span>{a.weightPercent != null ? ` · ${a.weightPercent}%` : ''}{courseName(a.courseId) ? ` · ${courseName(a.courseId)}` : ''}
                      </p>
                      {why && <p className="mt-1 flex items-center gap-1 text-xs font-medium text-warning"><AlertTriangle size={12} aria-hidden />{why}</p>}
                    </div>
                    <span className={`shrink-0 text-xs font-bold ${urgent ? 'text-error' : soon ? 'text-warning' : 'text-muted'}`}>{inDays(n)}{a.time ? <span className="block text-right font-normal text-muted">{a.time}</span> : null}</span>
                  </li>
                );
              })}
              {!upcoming.length && <li className="px-3 py-6 text-center text-sm text-muted">No exams or deadlines in the next three weeks. 🎉</li>}
            </ul>
          </section>

          <section className="card overflow-hidden">
            <Header icon={GraduationCap} tone="emerald" title="Topics by course" href="/courses" link="Courses" />
            <ul className="space-y-4 px-5 py-4">
              {courses.filter((c) => c.topics.length).map((c, i) => {
                const n = c.topics.length;
                const m = c.topics.filter((t) => t.status === 'mastered').length;
                const s = c.topics.filter((t) => t.status === 'studied').length;
                return (
                  <li key={c.id}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                      <span className="truncate font-semibold text-ink">{c.title}</span>
                      <span className="shrink-0 text-xs font-medium text-muted">{Math.round(((m + s * 0.5) / n) * 100)}%</span>
                    </div>
                    <div className="bar-reveal flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-bg-subtle" style={cssVars({ '--d': `${250 + i * 120}ms` })} role="img" aria-label={`${m} of ${n} topics mastered, ${s} studied`}>
                      <div className="rounded-full bg-gradient-to-r from-[#16a34a] to-[#4ade80]" style={{ width: `${(m / n) * 100}%` }} />
                      <div className="rounded-full bg-gradient-to-r from-[#2563eb] to-[#60a5fa]" style={{ width: `${(s / n) * 100}%` }} />
                    </div>
                    <p className="mt-1 text-[11px] text-muted">{m} mastered · {s} studied · {n - m - s} new</p>
                  </li>
                );
              })}
              {!courses.some((c) => c.topics.length) && <li className="text-sm text-muted">Add topics to your courses to track them here.</li>}
            </ul>
          </section>

          {lib && lib.cardsDue + lib.openMistakes > 0 && (
            <Link href="/library" className="card sheen group flex items-center gap-3 px-5 py-4">
              <IconTile icon={Sparkles} tone="violet" size="sm" />
              <span className="flex-1 text-sm font-medium text-ink">
                {[lib.cardsDue ? `${plural(lib.cardsDue, 'card')} to review` : '', lib.openMistakes ? `${plural(lib.openMistakes, 'mistake')} to put right` : ''].filter(Boolean).join(' and ')}
              </span>
              <ArrowRight size={16} className="arrow-nudge text-muted" aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </>
  );
}

function Header({ icon, tone, title, sub, href, link }: { icon: LucideIcon; tone: 'blue' | 'amber' | 'emerald'; title: string; sub?: string; href: string; link: string }) {
  return (
    <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
      <IconTile icon={icon} tone={tone} size="sm" />
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold text-ink">{title}</h2>
        {sub && <p className="truncate text-xs text-muted">{sub}</p>}
      </div>
      <Link href={href} className="group inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-blue hover:bg-blue-pale">
        {link}<ArrowRight size={12} aria-hidden className="arrow-nudge" />
      </Link>
    </div>
  );
}


'use client';

import { AlertTriangle, ArrowRight, BookOpen, CalendarDays, Check, Clock, GraduationCap, Layers, NotebookPen } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { api } from '@/lib/auth';
import { libraryApi, type LibrarySummary } from '@/lib/library';
import {
  addDays, dayLabel, fromMin, KIND_LABEL, messageOf, plannerApi, toMin, weekday,
  type Assessment, type Course, type FixedEvent, type Plan, type PlanItem,
} from '@/lib/planner';

interface Data { plan: Plan; courses: Course[]; assessments: Assessment[]; fixed: FixedEvent[]; library: LibrarySummary | null }
type Row = { key: string; start: string; end: string; title: string; sub?: string; item?: PlanItem; cls?: boolean };

const daysTo = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
const hours = (m: number) => (m < 60 ? `${m} min` : `${Math.round((m / 60) * 10) / 10} h`);

export default function Dashboard() {
  const { user } = useAuth();
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    api<{ memberships: { university: { id: string } }[] }>('/me')
      .then((m) => setUni(m.memberships[0]?.university.id ?? null))
      .catch(() => setUni(null));
  }, []);
  const first = (user.displayName ?? '').split(' ')[0];
  return (
    <>
      <h1 className="text-2xl font-semibold text-ink">{greeting()}{first ? `, ${first}` : ''}</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Here is what matters today.</p>
      {uni === undefined ? (
        <p className="text-sm text-muted" role="status">Loading your day…</p>
      ) : uni === null ? (
        <p className="text-sm text-muted">You are not a member of a university yet. Once you are, your plan, courses and deadlines show here.</p>
      ) : (
        <Today uni={uni} />
      )}
    </>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function Today({ uni }: { uni: string }) {
  const planner = useMemo(() => plannerApi(uni), [uni]);
  const library = useMemo(() => libraryApi(uni), [uni]);
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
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

  const toggle = async (it: PlanItem) => {
    setBusy(true);
    try {
      const plan = await planner.updateItem(it.id, { done: !it.done });
      setD((x) => (x ? { ...x, plan } : x));
      library.summary().then((lib) => setD((x) => (x ? { ...x, library: lib } : x))).catch(() => {});
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !d) return <p className="rounded-lg border border-error/40 bg-error/10 px-4 py-3 text-sm text-ink" role="alert">{error}</p>;
  if (!d) return <p className="text-sm text-muted" role="status">Loading your day…</p>;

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

  return (
    <>
      {error && <p className="mb-4 rounded-lg border border-error/40 bg-error/10 px-4 py-3 text-sm text-ink" role="alert">{error}</p>}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon={<Clock size={16} />} label="Study today" value={planned ? `${hours(done)} of ${hours(planned)}` : 'Nothing planned'} href="/planner" />
        <Tile icon={<CalendarDays size={16} />} label="Deadlines this week" value={String(thisWeek)} href="/planner" warn={plan.atRisk.length > 0} />
        <Tile icon={<Layers size={16} />} label="Flashcards due" value={lib ? String(lib.cardsDue) : '—'} href="/library" />
        <Tile icon={<NotebookPen size={16} />} label="Mistakes to fix" value={lib ? String(lib.openMistakes) : '—'} href="/library" />
      </div>

      <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-5">
        <section className="overflow-hidden rounded-2xl border border-line bg-surface lg:col-span-3">
          <Header title={`Today · ${dayLabel(today, { weekday: 'long', day: 'numeric', month: 'long' })}`} href="/planner" link="Open My Planner" />
          {rows.length === 0 ? (
            <p className="px-5 py-8 text-sm text-muted">
              Nothing planned today. {courses.length ? 'Enjoy the time off, or add a session in My Planner.' : 'Add your courses and deadlines in My Planner, and it fills your free time with study sessions.'}
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((r) => {
                const isNext = r === next;
                const past = toMin(r.end) <= plan.nowMinutes;
                return (
                  <li key={r.key} className={`flex items-start gap-3 px-4 py-3 sm:gap-4 sm:px-5 ${isNext ? 'bg-blue-pale/50' : ''} ${r.item?.done || (r.cls && past) ? 'opacity-60' : ''}`}>
                    <span className="w-11 shrink-0 pt-0.5 font-mono text-xs text-muted sm:w-24">{r.start}<span className="hidden sm:inline">–{r.end}</span></span>
                    {r.item ? (
                      <button
                        aria-label={r.item.done ? `Mark "${r.title}" not done` : `Mark "${r.title}" done`}
                        aria-pressed={!!r.item.done}
                        disabled={busy}
                        onClick={() => toggle(r.item!)}
                        className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border ${r.item.done ? 'border-success bg-success text-white' : 'border-line hover:border-blue'}`}
                      >
                        {r.item.done && <Check size={14} aria-hidden />}
                      </button>
                    ) : (
                      <GraduationCap size={18} className="mt-0.5 shrink-0 text-muted" aria-label="Class" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-medium text-ink ${r.item?.done ? 'line-through' : ''}`}>
                        {r.title}
                        {isNext && <span className="ml-2 rounded-full bg-blue px-2 py-0.5 text-[11px] font-semibold text-white">{toMin(r.start) <= plan.nowMinutes ? 'Now' : 'Next'}</span>}
                      </p>
                      {r.sub && <p className="mt-0.5 text-xs text-muted">{r.sub}</p>}
                    </div>
                    <span className="hidden shrink-0 rounded-full bg-bg-subtle px-2 py-0.5 text-xs text-muted sm:inline">{r.cls ? 'Class' : KIND_LABEL[r.item!.kind] ?? r.item!.kind}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {plan.unplaced.length > 0 && (
            <p className="border-t border-line px-5 py-3 text-xs text-warning">{plan.unplaced.length} session{plan.unplaced.length === 1 ? '' : 's'} did not fit this week. My Planner shows which.</p>
          )}
        </section>

        <div className="space-y-6 lg:col-span-2">
          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            <Header title="Coming up" href="/planner" link="All deadlines" />
            <ul className="divide-y divide-line">
              {upcoming.slice(0, 6).map((a) => {
                const n = daysTo(today, a.date);
                const why = risk.get(a.id);
                return (
                  <li key={a.id} className="px-5 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink">{a.title}</p>
                        <p className="text-xs text-muted">
                          <span className="capitalize">{a.type}</span>{a.weightPercent != null ? ` · ${a.weightPercent}%` : ''} · {courseName(a.courseId)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`text-sm font-semibold ${n <= 2 ? 'text-error' : n <= 7 ? 'text-warning' : 'text-ink'}`}>{inDays(n)}</p>
                        <p className="text-xs text-muted">{dayLabel(a.date)}{a.time ? ` · ${a.time}` : ''}</p>
                      </div>
                    </div>
                    {why && <p className="mt-1 flex items-center gap-1 text-xs text-warning"><AlertTriangle size={12} aria-hidden />{why}</p>}
                  </li>
                );
              })}
              {!upcoming.length && <li className="px-5 py-6 text-sm text-muted">No exams or deadlines in the next three weeks.</li>}
            </ul>
          </section>

          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            <Header title="Topics by course" href="/courses" link="My Courses" />
            <ul className="space-y-4 px-5 py-4">
              {courses.filter((c) => c.topics.length).map((c) => {
                const n = c.topics.length;
                const m = c.topics.filter((t) => t.status === 'mastered').length;
                const s = c.topics.filter((t) => t.status === 'studied').length;
                return (
                  <li key={c.id}>
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                      <span className="truncate font-medium text-ink">{c.title}</span>
                      <span className="shrink-0 text-xs text-muted">{m} mastered · {s} studied · {n - m - s} new</span>
                    </div>
                    <div className="flex h-2 overflow-hidden rounded-full bg-bg-subtle" role="img" aria-label={`${m} of ${n} topics mastered, ${s} studied`}>
                      <div className="bg-success" style={{ width: `${(m / n) * 100}%` }} />
                      <div className="bg-blue" style={{ width: `${(s / n) * 100}%` }} />
                    </div>
                  </li>
                );
              })}
              {!courses.some((c) => c.topics.length) && <li className="text-sm text-muted">Add topics to your courses to track them here.</li>}
            </ul>
          </section>

          {lib && lib.cardsDue + lib.openMistakes > 0 && (
            <Link href="/library" className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-5 py-4 hover:border-blue">
              <BookOpen size={18} className="text-blue" aria-hidden />
              <span className="flex-1 text-sm text-ink">
                {[lib.cardsDue ? `${lib.cardsDue} card${lib.cardsDue === 1 ? '' : 's'} to review` : '', lib.openMistakes ? `${lib.openMistakes} mistake${lib.openMistakes === 1 ? '' : 's'} to put right` : ''].filter(Boolean).join(' and ')}
              </span>
              <ArrowRight size={16} className="text-muted" aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </>
  );
}

function Tile({ icon, label, value, href, warn }: { icon: React.ReactNode; label: string; value: string; href: string; warn?: boolean }) {
  return (
    <Link href={href} className="rounded-2xl border border-line bg-surface px-4 py-3 hover:border-blue">
      <p className="flex items-center gap-1.5 text-xs text-muted"><span className={warn ? 'text-warning' : 'text-blue'} aria-hidden>{icon}</span>{label}</p>
      <p className="mt-1 text-lg font-semibold text-ink">{value}</p>
    </Link>
  );
}

function Header({ title, href, link }: { title: string; href: string; link: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
      <h2 className="font-semibold text-ink">{title}</h2>
      <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-xs text-blue hover:underline">{link}<ArrowRight size={12} aria-hidden /></Link>
    </div>
  );
}

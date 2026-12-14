'use client';

import { AlertTriangle, ArrowRight, Brain, Clock, Flame, GraduationCap } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/auth';
import { dayLabel, messageOf } from '@/lib/planner';
import { progressApi, type Progress, type ProgressCourse } from '@/lib/progress';

const RANGES = [4, 8, 12, 26] as const;
const hours = (m: number) => (m < 60 ? `${m} min` : `${Math.round((m / 60) * 10) / 10} h`);
const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });
const scoreColour = (p: number) => (p >= 80 ? 'text-success' : p >= 50 ? 'text-warning' : 'text-error');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function MyProgress() {
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    api<{ memberships: { university: { id: string } }[] }>('/me')
      .then((m) => setUni(m.memberships[0]?.university.id ?? null))
      .catch(() => setUni(null));
  }, []);
  return (
    <>
      <h1 className="text-2xl font-semibold text-ink">My Progress</h1>
      <p className="mb-6 mt-1 text-sm text-muted">What you have studied, how your quizzes are going and where to focus next.</p>
      {uni === undefined ? (
        <p className="text-sm text-muted" role="status">Loading your progress…</p>
      ) : uni === null ? (
        <p className="text-sm text-muted">You are not a member of a university yet. Once you are, your study history shows here.</p>
      ) : (
        <Report uni={uni} />
      )}
    </>
  );
}

function Report({ uni }: { uni: string }) {
  const client = useMemo(() => progressApi(uni), [uni]);
  const [weeks, setWeeks] = useState<number>(8);
  const [p, setP] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    client.get(weeks).then((r) => live && (setP(r), setError(null))).catch((e) => live && setError(messageOf(e)));
    return () => { live = false; };
  }, [client, weeks]);

  if (error && !p) return <p className="rounded-lg border border-error/40 bg-error/10 px-4 py-3 text-sm text-ink" role="alert">{error}</p>;
  if (!p) return <p className="text-sm text-muted" role="status">Loading your progress…</p>;

  const t = p.totals;
  const nothing = !t.minutes && !t.quizzes && !t.topics && !p.recentQuizzes.length;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{short(p.from)} – {short(p.today)}</p>
        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5" role="group" aria-label="Period">
          {RANGES.map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={weeks === w}
              onClick={() => setWeeks(w)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${weeks === w ? 'bg-blue text-white' : 'text-muted hover:text-ink'}`}
            >
              {w} weeks
            </button>
          ))}
        </div>
      </div>
      {error && <p className="mb-4 rounded-lg border border-error/40 bg-error/10 px-4 py-3 text-sm text-ink" role="alert">{error}</p>}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon={<Clock size={14} />} label="Time studied" value={hours(t.minutes)} sub={plural(t.sessions, 'session')} />
        <Tile icon={<Flame size={14} />} label="Day streak" value={plural(t.streak, 'day')} sub={`${plural(t.activeDays, 'active day')} in this period`} />
        <Tile icon={<Brain size={14} />} label="Quiz average" value={t.quizPercent === null ? '—' : `${t.quizPercent}%`} sub={plural(t.quizzes, 'quiz', 'quizzes')} />
        <Tile icon={<GraduationCap size={14} />} label="Topics mastered" value={`${t.mastered} of ${t.topics}`} sub={`${t.studied} studied · ${plural(t.mistakesFixed, "mistake")} fixed`} />
      </div>

      {nothing ? (
        <section className="rounded-2xl border border-line bg-surface px-5 py-8 text-sm text-muted">
          Nothing to show yet. Tick off study sessions in <Link href="/planner" className="text-blue hover:underline">My Planner</Link> and take quizzes in the{' '}
          <Link href="/library" className="text-blue hover:underline">Study Library</Link>, and your progress builds up here.
        </section>
      ) : (
        <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-5">
          <div className="min-w-0 space-y-6 lg:col-span-3">
            <WeeklyChart p={p} />
            <Activity p={p} />
            <section className="overflow-hidden rounded-2xl border border-line bg-surface">
              <Header title="By course" href="/courses" link="My Courses" />
              <ul className="divide-y divide-line">
                {p.courses.map((c) => <CourseRow key={c.id} c={c} />)}
                {!p.courses.length && <li className="px-5 py-6 text-sm text-muted">No courses yet.</li>}
              </ul>
            </section>
          </div>

          <div className="min-w-0 space-y-6 lg:col-span-2">
            <section className="overflow-hidden rounded-2xl border border-line bg-surface">
              <Header title="Needs attention" href="/library" link="Study Library" />
              <ul className="divide-y divide-line">
                {p.weakTopics.map((w) => (
                  <li key={w.topicId} className="px-5 py-3">
                    <p className="text-sm font-medium text-ink">{w.title}</p>
                    <p className="text-xs text-muted">{w.courseTitle}</p>
                    <p className="mt-1 flex items-center gap-1 text-xs text-warning">
                      <AlertTriangle size={12} aria-hidden />
                      {[w.openMistakes ? plural(w.openMistakes, 'mistake') + ' to fix' : null, w.lastQuizPercent !== null ? `last quiz ${w.lastQuizPercent}%` : null].filter(Boolean).join(' · ')}
                    </p>
                  </li>
                ))}
                {!p.weakTopics.length && <li className="px-5 py-6 text-sm text-muted">No weak spots right now: no open mistakes and no quiz under 80%.</li>}
              </ul>
            </section>

            <section className="overflow-hidden rounded-2xl border border-line bg-surface">
              <Header title="Recent quizzes" href="/library" link="All quizzes" />
              <ul className="divide-y divide-line">
                {p.recentQuizzes.map((q) => (
                  <li key={q.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{q.title}</p>
                      <p className="truncate text-xs text-muted">{dayLabel(q.date)}{q.courseTitle ? ` · ${q.courseTitle}` : ''}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`text-sm font-semibold ${scoreColour(q.percent)}`}>{q.percent}%</p>
                      <p className="text-xs text-muted">{q.score} of {q.total}</p>
                    </div>
                  </li>
                ))}
                {!p.recentQuizzes.length && <li className="px-5 py-6 text-sm text-muted">No quizzes taken yet.</li>}
              </ul>
            </section>
          </div>
        </div>
      )}
    </>
  );
}

/** Time studied each week, as bars against the weekly target from the planner settings. */
function WeeklyChart({ p }: { p: Progress }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(p.weeklyTarget, ...p.weekly.map((w) => w.minutes), 60) * 1.1;
  const every = Math.ceil(p.weekly.length / 8);
  const last = p.weekly.length - 1;
  return (
    <section className="rounded-2xl border border-line bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-3">
        <h2 className="font-semibold text-ink">Time studied each week</h2>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <span className="inline-block w-4 border-t-2 border-dashed border-muted" aria-hidden />
          Target {hours(p.weeklyTarget)}
        </span>
      </div>
      <div className="px-5 pb-3 pt-6">
        <div className="relative h-40" role="img" aria-label={`Time studied per week. This week ${hours(p.weekly[last]!.minutes)}; target ${hours(p.weeklyTarget)}.`}>
          <div className="absolute inset-x-0 border-t-2 border-dashed border-muted/60" style={{ bottom: `${(p.weeklyTarget / top) * 100}%` }} aria-hidden />
          <div className="absolute inset-0 flex items-end gap-1 border-b border-line sm:gap-2">
            {p.weekly.map((w, i) => (
              <div
                key={w.weekStart}
                className="relative flex h-full flex-1 items-end justify-center"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                {i === last && w.minutes > 0 && (
                  <span className="absolute -translate-y-1 whitespace-nowrap text-[11px] font-medium text-ink" style={{ bottom: `${(w.minutes / top) * 100}%` }}>{hours(w.minutes)}</span>
                )}
                <div
                  className={`w-full max-w-10 rounded-t ${i === last ? 'bg-blue' : 'bg-blue/60'} ${hover === i ? 'ring-2 ring-blue/40' : ''}`}
                  style={{ height: `${(w.minutes / top) * 100}%`, minHeight: w.minutes ? 2 : 0 }}
                />
                {hover === i && (
                  <div className={`pointer-events-none absolute top-0 z-10 w-max rounded-lg ${i >= p.weekly.length - 2 ? "right-0" : i <= 1 ? "left-0" : "left-1/2 -translate-x-1/2"} border border-line bg-surface px-3 py-2 text-xs shadow-lg`}>
                    <p className="font-medium text-ink">Week of {short(w.weekStart)}</p>
                    <p className="text-muted">{hours(w.minutes)} studied</p>
                    <p className="text-muted">{w.quizzes ? `${plural(w.quizzes, 'quiz', 'quizzes')} · ${w.quizPercent}%` : 'No quizzes'}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-1 flex h-4 gap-1 sm:gap-2" aria-hidden>
          {p.weekly.map((w, i) => (
            <span key={w.weekStart} className="relative flex-1 text-[10px] text-muted">
              <span className={`absolute whitespace-nowrap ${i === last ? "right-0" : "left-1/2 -translate-x-1/2"} ${i !== last && (last - i) % (every * 2) !== 0 ? "hidden sm:inline" : ""}`}>
                {i === last ? 'This week' : (last - i) % every === 0 && last - i >= every ? short(w.weekStart) : ''}
              </span>
            </span>
          ))}
        </div>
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

const LEVELS = ['bg-bg-subtle', 'bg-blue/25', 'bg-blue/45', 'bg-blue/70', 'bg-blue'];
const level = (m: number) => (m <= 0 ? 0 : m < 30 ? 1 : m < 60 ? 2 : m < 120 ? 3 : 4);

/** One square per day, a column per week (Monday at the top), darker for more time studied. */
function Activity({ p }: { p: Progress }) {
  const cols = Array.from({ length: p.weeks }, (_, i) => p.days.slice(i * 7, i * 7 + 7));
  return (
    <section className="rounded-2xl border border-line bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-3">
        <h2 className="font-semibold text-ink">Study days</h2>
        <span className="flex items-center gap-1 text-xs text-muted">
          Less{LEVELS.map((c) => <span key={c} className={`h-2.5 w-2.5 rounded-sm ${c}`} aria-hidden />)}More
        </span>
      </div>
      <div className="flex gap-2 overflow-x-auto px-5 py-4">
        <div className="grid shrink-0 grid-rows-7 gap-1 text-[10px] leading-3 text-muted" aria-hidden>
          {['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].map((d, i) => <span key={i} className="h-3">{d}</span>)}
        </div>
        <div className="flex gap-1">
          {cols.map((week, i) => (
            <div key={i} className="grid grid-rows-7 gap-1">
              {week.map((d) => (
                <span
                  key={d.date}
                  title={`${dayLabel(d.date)}: ${d.minutes ? hours(d.minutes) : 'no study'}${d.quizzes ? `, ${plural(d.quizzes, 'quiz', 'quizzes')}` : ''}`}
                  className={`h-3 w-3 rounded-sm ${LEVELS[level(d.minutes)]} ${d.quizzes && !d.minutes ? 'ring-1 ring-inset ring-blue/50' : ''}`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function CourseRow({ c }: { c: ProgressCourse }) {
  const { total: n, mastered: m, studied: s } = c.topics;
  const stats = [
    `${hours(c.minutes)} studied`,
    c.quizPercent !== null ? `quizzes ${c.quizPercent}%` : 'no quizzes',
    c.openMistakes ? plural(c.openMistakes, 'open mistake') : null,
    c.cards ? `${c.learnedCards} of ${plural(c.cards, 'card')} learned` : null,
  ].filter(Boolean);
  return (
    <li className="px-5 py-3">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-ink">{c.title}</span>
          {c.official && <span className="shrink-0 rounded-full bg-blue-pale px-2 py-0.5 text-[11px] font-medium text-blue">Official</span>}
        </span>
        <span className="shrink-0 text-xs text-muted">{n ? `${m} of ${n} mastered` : 'No topics'}</span>
      </div>
      {n > 0 && (
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-bg-subtle" role="img" aria-label={`${m} of ${n} topics mastered, ${s} studied, ${n - m - s} new`}>
          {m > 0 && <div className="rounded-full bg-success" style={{ width: `${(m / n) * 100}%` }} />}
          {s > 0 && <div className="rounded-full bg-blue" style={{ width: `${(s / n) * 100}%` }} />}
        </div>
      )}
      <p className="mt-1.5 text-xs text-muted">{stats.join(' · ')}</p>
    </li>
  );
}

function Tile({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3">
      <p className="flex items-center gap-1.5 text-xs text-muted"><span className="text-blue" aria-hidden>{icon}</span>{label}</p>
      <p className="mt-1 text-lg font-semibold text-ink">{value}</p>
      <p className="truncate text-xs text-muted">{sub}</p>
    </div>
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

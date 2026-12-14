'use client';

import { AlertTriangle, CalendarClock, Check, ChevronLeft, ChevronRight, GripVertical, Lock, MoveRight, RefreshCw, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/auth';
import {
  addDays, dayLabel, fromMin, KIND_LABEL, messageOf, plannerApi, toMin, weekday, weekStart,
  type Assessment, type Course, type FixedEvent, type Plan, type PlanItem, type PlannerApi,
} from '@/lib/planner';
import { SetupPanel } from './setup-panel';

type View = 'day' | 'week';

export default function PlannerPage() {
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    api<{ memberships: { university: { id: string } }[] }>('/me')
      .then((me) => setUni(me.memberships[0]?.university.id ?? null))
      .catch(() => setUni(null));
  }, []);

  if (uni === undefined) return <p className="text-sm text-muted" role="status">Loading your plan…</p>;
  if (uni === null) return <p className="text-sm text-muted">You are not a member of a university yet, so there is no plan to show.</p>;
  return <Planner client={plannerApi(uni)} />;
}

function Planner({ client }: { client: PlannerApi }) {
  const [view, setView] = useState<View>('day');
  const [anchor, setAnchor] = useState<string | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [fixed, setFixed] = useState<FixedEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const range = useCallback(
    (a: string, v: View) => (v === 'day' ? [a, a] : [weekStart(a), addDays(weekStart(a), 6)]) as [string, string],
    [],
  );

  const refresh = useCallback(async () => {
    setError(null);
    try {
      // Without a date yet, the first call tells us "today" in the student's own zone.
      const p = anchor ? await client.plan(...range(anchor, view)) : await client.plan();
      if (!anchor) {
        setAnchor(p.today); // loads that day's range on the next run
        return;
      }
      const [c, a, f] = await Promise.all([client.courses(), client.assessments(), client.fixedEvents()]);
      setPlan(p);
      setCourses(c);
      setAssessments(a);
      setFixed(f);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [anchor, client, range, view]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Use the browser's time zone until the student picks one.
  useEffect(() => {
    if (!plan) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (plan.settings.timezone === 'UTC' && tz && tz !== 'UTC') void client.settings({ timezone: tz }).then(() => refresh());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.settings.timezone]);

  /** Runs a change, then reloads the plan and the inputs. */
  const act = useCallback(
    async (fn: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
        await refresh();
      } catch (e) {
        setError(messageOf(e));
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  if (!plan || !anchor) {
    return (
      <>
        <h1 className="mb-8 text-2xl font-semibold text-ink">My Planner</h1>
        {error ? <ErrorBox text={error} /> : <p className="text-sm text-muted" role="status">Loading your plan…</p>}
      </>
    );
  }

  const step = view === 'day' ? 1 : 7;
  const days = view === 'day' ? [anchor] : Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i));
  const courseName = (id?: string) => courses.find((c) => c.id === id)?.title;

  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-ink">My Planner</h1>
          <p className="mt-1 text-sm text-muted">
            Study sessions fitted around your classes and deadlines.{' '}
            {plan.plannedAt && <>Updated {new Date(plan.plannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="View" className="flex rounded-lg border border-line bg-surface p-0.5 text-sm">
            {(['day', 'week'] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={`rounded-md px-3 py-1.5 font-medium capitalize ${view === v ? 'bg-blue text-white' : 'text-muted hover:text-ink'}`}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="flex items-center rounded-lg border border-line bg-surface text-sm">
            <button aria-label="Previous" onClick={() => setAnchor(addDays(anchor, -step))} className="p-2 text-muted hover:text-ink"><ChevronLeft size={16} /></button>
            <button onClick={() => setAnchor(plan.today)} className="px-2 py-1.5 font-medium text-ink">Today</button>
            <button aria-label="Next" onClick={() => setAnchor(addDays(anchor, step))} className="p-2 text-muted hover:text-ink"><ChevronRight size={16} /></button>
          </div>
          <button
            onClick={() => act(() => client.replan())}
            disabled={busy}
            className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink hover:bg-bg-subtle disabled:opacity-50"
          >
            <RefreshCw size={15} className={busy ? 'animate-spin' : undefined} aria-hidden /> Replan
          </button>
        </div>
      </header>

      {error && <ErrorBox text={error} />}

      {plan.atRisk.length > 0 && (
        <div className="mb-4 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-ink" role="alert">
          <p className="mb-1 flex items-center gap-2 font-semibold"><AlertTriangle size={16} className="text-warning" aria-hidden /> Not enough time before:</p>
          <ul className="ml-6 list-disc">
            {plan.atRisk.map((r) => <li key={r.assessmentId}><b>{r.title}</b> on {dayLabel(r.date)}. {r.reason}</li>)}
          </ul>
        </div>
      )}
      {plan.unplaced.length > 0 && (
        <div className="mb-4 rounded-xl border border-line bg-surface p-4 text-sm text-ink">
          <p className="mb-1 font-semibold">Missed sessions that did not fit in the next {plan.settings.horizonDays} days</p>
          <ul className="ml-6 list-disc text-muted">
            {plan.unplaced.map((u) => <li key={u.id}>{u.title} (planned for {dayLabel(u.date)})</li>)}
          </ul>
        </div>
      )}

      <div className={view === 'day' ? 'grid gap-6 [&>*]:min-w-0 lg:grid-cols-[1fr_20rem]' : ''}>
        <section aria-label={view === 'day' ? dayLabel(anchor, { weekday: 'long', day: 'numeric', month: 'long' }) : 'This week'}>
          {courses.length === 0 && (
            <div className="mb-4 rounded-xl border border-dashed border-line bg-surface p-6 text-sm text-muted">
              <p className="font-semibold text-ink">Add a course to get a plan</p>
              <p className="mt-1">Add your courses and their topics, your exams and deadlines, and your weekly classes. The planner fills your free time with study sessions and rebuilds the plan whenever something changes.</p>
            </div>
          )}
          {view === 'day' ? (
            <Day
              date={anchor}
              plan={plan}
              fixed={fixed}
              courseName={courseName}
              busy={busy}
              onToggle={(it) => act(() => client.updateItem(it.id, { done: !it.done }))}
              onUnlock={(it) => act(() => client.updateItem(it.id, { locked: false }))}
              onMove={(it, to) => act(() => client.updateItem(it.id, to))}
              onRemove={(it) => act(() => client.removeItem(it.id))}
              onAdd={(item) => act(() => client.addItem(item))}
            />
          ) : (
            <Week
              days={days}
              plan={plan}
              fixed={fixed}
              onPick={(d) => { setAnchor(d); setView('day'); }}
              onMove={(id, date) => act(() => client.updateItem(id, { date }))}
            />
          )}
        </section>
        {view === 'day' && (
        <SetupPanel
          client={client}
          plan={plan}
          courses={courses}
          assessments={assessments}
          fixed={fixed}
          busy={busy}
          act={act}
        />
        )}
      </div>
    </>
  );
}

// ---- Day view ------------------------------------------------------------------------------

function fixedOn(fixed: FixedEvent[], d: string) {
  return fixed.filter((f) => (f.date ? f.date === d : f.weekday === weekday(d)));
}

function Day(props: {
  date: string;
  plan: Plan;
  fixed: FixedEvent[];
  courseName: (id?: string) => string | undefined;
  busy: boolean;
  onToggle: (it: PlanItem) => void;
  onUnlock: (it: PlanItem) => void;
  onMove: (it: PlanItem, to: { date: string; start: string }) => void;
  onRemove: (it: PlanItem) => void;
  onAdd: (it: { date: string; start: string; minutes: number; title: string }) => void;
}) {
  const { date, plan } = props;
  const items = plan.items.filter((x) => x.date === date);
  const blocks = fixedOn(props.fixed, date);
  const allDay = blocks.find((b) => !b.start);
  const off = plan.settings.daysOff.includes(weekday(date));
  const total = items.reduce((t, x) => t + x.minutes, 0);
  const rows = [
    ...items.map((it) => ({ at: it.start, it, b: undefined })),
    ...blocks.filter((b) => b.start).map((b) => ({ at: b.start!, it: undefined, b })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div className="rounded-2xl border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 className="font-semibold text-ink">
          {date === plan.today ? 'Today · ' : ''}
          {dayLabel(date, { weekday: 'long', day: 'numeric', month: 'long' })}
        </h2>
        <span className="text-sm text-muted">{Math.round((total / 60) * 10) / 10} h planned</span>
      </div>
      {allDay && <p className="border-b border-line px-5 py-3 text-sm text-muted">{allDay.title}: all day, no study planned.</p>}
      {off && !allDay && <p className="border-b border-line px-5 py-3 text-sm text-muted">Day off. Only reviews for an exam or deadline today are planned.</p>}
      {rows.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted">Nothing planned for this day.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((r) =>
            r.b ? (
              <li key={'f' + r.b.id} className="flex items-center gap-4 bg-bg-subtle px-5 py-3 text-sm text-muted">
                <span className="w-24 shrink-0 font-mono text-xs">{r.b.start}–{r.b.end}</span>
                <CalendarClock size={16} aria-hidden />
                <span>{r.b.title}</span>
              </li>
            ) : (
              <Session key={r.it!.id} it={r.it!} past={date < plan.today || (date === plan.today && toMin(r.it!.start) + r.it!.minutes <= plan.nowMinutes)} {...props} />
            ),
          )}
        </ul>
      )}
      <AddOwn date={date} busy={props.busy} onAdd={props.onAdd} defaultStart={plan.settings.startTime} />
    </div>
  );
}

function Session({ it, past, courseName, busy, onToggle, onUnlock, onMove, onRemove }: {
  it: PlanItem;
  past: boolean;
  courseName: (id?: string) => string | undefined;
  busy: boolean;
  onToggle: (it: PlanItem) => void;
  onUnlock: (it: PlanItem) => void;
  onMove: (it: PlanItem, to: { date: string; start: string }) => void;
  onRemove: (it: PlanItem) => void;
}) {
  const end = fromMin(toMin(it.start) + it.minutes);
  const [moving, setMoving] = useState(false);
  const [toDate, setToDate] = useState(it.date);
  const [toStart, setToStart] = useState(it.start);
  return (
    <li className={`px-5 py-4 ${it.done ? 'opacity-60' : ''}`}>
    <div className="flex items-start gap-4">
      <span className="w-24 shrink-0 pt-0.5 font-mono text-xs text-muted">{it.start}–{end}</span>
      <button
        aria-label={it.done ? `Mark "${it.title}" not done` : `Mark "${it.title}" done`}
        aria-pressed={!!it.done}
        disabled={busy}
        onClick={() => onToggle(it)}
        className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border ${it.done ? 'border-success bg-success text-white' : 'border-line hover:border-blue'}`}
      >
        {it.done && <Check size={14} aria-hidden />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-medium text-ink ${it.done ? 'line-through' : ''}`}>{it.title}</p>
        <p className="mt-0.5 text-xs text-muted">
          {[courseName(it.courseId), it.why].filter(Boolean).join(' · ')}
          {past && !it.done && it.source === 'auto' && <span className="text-warning"> · Not done yet: it moves to your next free slot when the plan updates</span>}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${it.source === 'student' ? 'bg-blue-pale text-blue' : 'bg-bg-subtle text-muted'}`}>
          {KIND_LABEL[it.kind] ?? it.kind}
        </span>
        {it.locked && (
          <button aria-label="Unlock: let the planner move it again" title="Locked where you put it. Click to let the planner move it." onClick={() => onUnlock(it)} className="text-muted hover:text-ink">
            <Lock size={14} />
          </button>
        )}
        {!it.done && (
          <button aria-label={`Move "${it.title}"`} aria-expanded={moving} title="Move to another day or time" onClick={() => setMoving(!moving)} className="text-muted hover:text-ink">
            <MoveRight size={14} />
          </button>
        )}
        {it.source === 'student' && (
          <button aria-label={`Remove "${it.title}"`} onClick={() => onRemove(it)} className="text-muted hover:text-error">
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </div>
      {moving && (
        <form
          className="ml-28 mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setMoving(false);
            onMove(it, { date: toDate, start: toStart });
          }}
        >
          <input aria-label="New date" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="input py-1" />
          <input aria-label="New start time" type="time" value={toStart} onChange={(e) => setToStart(e.target.value)} className="input py-1" />
          <button disabled={busy} className="btn-primary py-1">Move</button>
          {it.source === 'auto' && <span className="text-xs text-muted">It stays where you put it until you unlock it.</span>}
        </form>
      )}
    </li>
  );
}

function AddOwn({ date, busy, onAdd, defaultStart }: { date: string; busy: boolean; defaultStart: string; onAdd: (it: { date: string; start: string; minutes: number; title: string }) => void }) {
  const [title, setTitle] = useState('');
  const [start, setStart] = useState(defaultStart);
  const [minutes, setMinutes] = useState(60);
  return (
    <form
      className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        onAdd({ date, start, minutes, title: title.trim() });
        setTitle('');
      }}
    >
      <input aria-label="Session title" placeholder="Add your own session, e.g. Group study" value={title} onChange={(e) => setTitle(e.target.value)} className="input min-w-48 flex-1" />
      <input aria-label="Start" type="time" value={start} onChange={(e) => setStart(e.target.value)} className="input w-28" />
      <select aria-label="Length" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="input w-24">
        {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} min</option>)}
      </select>
      <button disabled={busy || !title.trim()} className="btn-primary">Add</button>
    </form>
  );
}

// ---- Week view -----------------------------------------------------------------------------

function Week({ days, plan, fixed, onPick, onMove }: {
  days: string[];
  plan: Plan;
  fixed: FixedEvent[];
  onPick: (d: string) => void;
  onMove: (id: string, date: string) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  return (
    <>
      <p className="mb-3 text-xs text-muted">Drag a session to another day to move it there at the same time. Open a day to change the time.</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-7">
        {days.map((d) => {
          const items = plan.items.filter((x) => x.date === d);
          const blocks = fixedOn(fixed, d);
          const mins = items.reduce((t, x) => t + x.minutes, 0);
          const today = d === plan.today;
          return (
            <div
              key={d}
              onDragOver={(e) => { e.preventDefault(); setOver(d); }}
              onDragLeave={() => setOver((o) => (o === d ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData('text/plain');
                const it = plan.items.find((x) => x.id === id);
                if (it && it.date !== d) onMove(id, d);
              }}
              className={`flex min-h-40 flex-col rounded-xl border bg-surface p-3 ${over === d ? 'border-blue ring-2 ring-blue/30' : today ? 'border-blue' : 'border-line'}`}
            >
              <button onClick={() => onPick(d)} className="mb-2 text-left" aria-label={`Open ${dayLabel(d, { weekday: 'long', day: 'numeric', month: 'long' })}`}>
                <span className={`block text-xs font-semibold ${today ? 'text-blue' : 'text-muted'}`}>{dayLabel(d, { weekday: 'short' })}</span>
                <span className="block text-lg font-semibold text-ink">{dayLabel(d, { day: 'numeric', month: 'short' })}</span>
                <span className="block text-xs text-muted">{mins ? `${Math.round((mins / 60) * 10) / 10} h` : plan.settings.daysOff.includes(weekday(d)) ? 'Day off' : '—'}</span>
              </button>
              <ul className="space-y-1">
                {blocks.map((b) => <li key={b.id} className="line-clamp-2 rounded bg-bg-subtle px-1.5 py-0.5 text-[11px] leading-snug text-muted">{b.start ?? 'All day'} {b.title}</li>)}
                {items.map((x) => (
                  <li
                    key={x.id}
                    draggable={!x.done}
                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', x.id); e.dataTransfer.effectAllowed = 'move'; }}
                    title={x.title}
                    className={`flex items-start gap-1 rounded px-1.5 py-0.5 text-[11px] leading-snug ${x.done ? 'text-muted line-through' : 'cursor-grab ' + (x.source === 'student' ? 'bg-blue-pale text-blue' : 'bg-blue-soft/40 text-ink')}`}
                  >
                    {!x.done && <GripVertical size={10} className="mt-0.5 shrink-0 opacity-50" aria-hidden />}
                    {x.locked && <Lock size={9} className="shrink-0" aria-label="locked" />}
                    <span className="line-clamp-2 break-words"><span className="font-mono">{x.start}</span> {x.title}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ---- Bits ----------------------------------------------------------------------------------

function ErrorBox({ text }: { text: string }) {
  return (
    <p className="mb-4 flex items-center gap-2 rounded-lg border border-error/40 bg-error/10 px-4 py-3 text-sm text-ink" role="alert">
      <Undo2 size={15} className="text-error" aria-hidden /> {text}
    </p>
  );
}

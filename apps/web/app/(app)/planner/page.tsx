'use client';

import {
  AlertTriangle, CalendarClock, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, GraduationCap, GripVertical, Lock, MoveRight, Plus,
  RefreshCw, Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DoneBox, EmptyState, ErrorNote, IconTile, LoadingBlock, PageHeader, Segmented, cssVars } from '@/components/ui';
import { celebrate } from '@/lib/celebrate';
import { kindTone } from '@/lib/kind-style';
import { currentUniversity } from '@/lib/me';
import {
  addDays, dayLabel, fromMin, KIND_LABEL, messageOf, plannerApi, toMin, weekday, weekStart,
  type Assessment, type Course, type FixedEvent, type Plan, type PlanItem, type PlannerApi,
} from '@/lib/planner';
import { SetupPanel } from './setup-panel';

type View = 'day' | 'week';
const SUBTITLE = 'Study sessions fitted around your classes and deadlines.';

export default function PlannerPage() {
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    currentUniversity().then(setUni);
  }, []);

  if (uni === undefined) return <><PageHeader icon={CalendarDays} tone="blue" title="My Planner" subtitle={SUBTITLE} /><LoadingBlock label="Loading your plan…" rows={5} /></>;
  if (uni === null) return <><PageHeader icon={CalendarDays} tone="blue" title="My Planner" subtitle={SUBTITLE} /><EmptyState title="No plan yet" body="You are not a member of a university yet, so there is no plan to show." /></>;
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
        <PageHeader icon={CalendarDays} tone="blue" title="My Planner" subtitle={SUBTITLE} />
        {error ? <ErrorNote text={error} onRetry={() => void refresh()} /> : <LoadingBlock label="Loading your plan…" rows={5} />}
      </>
    );
  }

  const step = view === 'day' ? 1 : 7;
  const days = view === 'day' ? [anchor] : Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i));
  const courseName = (id?: string) => courses.find((c) => c.id === id)?.title;

  return (
    <>
      <PageHeader
        icon={CalendarDays}
        tone="blue"
        title="My Planner"
        subtitle={<>{SUBTITLE} {plan.plannedAt && <>Updated {new Date(plan.plannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</>}</>}
      >
        <Segmented
          label="View"
          tabs
          value={view}
          onChange={setView}
          options={[{ id: 'day', label: 'Day', icon: CalendarClock }, { id: 'week', label: 'Week', icon: CalendarRange }]}
        />
        <div className="flex items-center rounded-xl border border-line bg-surface p-1 text-sm shadow-sm">
          <button aria-label="Previous" onClick={() => setAnchor(addDays(anchor, -step))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg-subtle hover:text-ink"><ChevronLeft size={16} /></button>
          <button onClick={() => setAnchor(plan.today)} className={`rounded-lg px-2.5 py-1 font-semibold transition-colors hover:bg-bg-subtle ${anchor === plan.today ? 'text-blue' : 'text-ink'}`}>Today</button>
          <button aria-label="Next" onClick={() => setAnchor(addDays(anchor, step))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg-subtle hover:text-ink"><ChevronRight size={16} /></button>
        </div>
        <button onClick={() => act(() => client.replan())} disabled={busy} className="btn-primary">
          <RefreshCw size={15} className={busy ? 'animate-spin' : undefined} aria-hidden /> Replan
        </button>
      </PageHeader>

      {error && <div className="mb-4"><ErrorNote text={error} /></div>}

      {plan.atRisk.length > 0 && (
        <div className="mb-4 flex gap-3 rounded-2xl border border-warning/30 bg-gold-soft/60 p-4 text-sm text-ink" role="alert">
          <IconTile icon={AlertTriangle} tone="amber" size="sm" />
          <div>
            <p className="font-semibold">Not enough time before:</p>
            <ul className="mt-1 space-y-0.5">
              {plan.atRisk.map((r) => <li key={r.assessmentId}><b>{r.title}</b> on {dayLabel(r.date)}. <span className="text-muted">{r.reason}</span></li>)}
            </ul>
          </div>
        </div>
      )}
      {plan.unplaced.length > 0 && (
        <div className="card mb-4 p-4 text-sm text-ink">
          <p className="font-semibold">Missed sessions that did not fit in the next {plan.settings.horizonDays} days</p>
          <ul className="mt-1 space-y-0.5 text-muted">
            {plan.unplaced.map((u) => <li key={u.id}>· {u.title} (planned for {dayLabel(u.date)})</li>)}
          </ul>
        </div>
      )}

      <div className={view === 'day' ? 'grid gap-6 [&>*]:min-w-0 lg:grid-cols-[1fr_20rem]' : ''}>
        <section aria-label={view === 'day' ? dayLabel(anchor, { weekday: 'long', day: 'numeric', month: 'long' }) : 'This week'}>
          {courses.length === 0 && (
            <div className="card mb-4 border-dashed p-5">
              <div className="flex gap-3">
                <IconTile icon={GraduationCap} tone="indigo" size="sm" />
                <div className="text-sm">
                  <p className="font-semibold text-ink">Add a course to get a plan</p>
                  <p className="mt-1 text-muted">Add your courses and their topics, your exams and deadlines, and your weekly classes. The planner fills your free time with study sessions and rebuilds the plan whenever something changes.</p>
                </div>
              </div>
            </div>
          )}
          {view === 'day' ? (
            <Day
              key={anchor}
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
  const done = items.filter((x) => x.done).reduce((t, x) => t + x.minutes, 0);
  const rows = [
    ...items.map((it) => ({ at: it.start, it, b: undefined })),
    ...blocks.filter((b) => b.start).map((b) => ({ at: b.start!, it: undefined, b })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const isToday = date === plan.today;

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
        <span className={`grid w-12 shrink-0 place-items-center rounded-xl py-1.5 text-center ${isToday ? 'tone-navy text-white shadow-md' : 'bg-bg-subtle text-ink ring-1 ring-line'}`}>
          <span className="text-[10px] font-semibold uppercase opacity-80">{dayLabel(date, { weekday: 'short' })}</span>
          <span className="text-lg font-bold leading-none">{Number(date.slice(8, 10))}</span>
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-ink">
            {isToday ? 'Today · ' : ''}
            {dayLabel(date, { weekday: 'long', day: 'numeric', month: 'long' })}
          </h2>
          <p className="text-xs text-muted">{Math.round((total / 60) * 10) / 10} h planned{total ? ` · ${Math.round((done / total) * 100)}% done` : ''}</p>
        </div>
        {total > 0 && (
          <div className="h-2 w-full overflow-hidden rounded-full bg-bg-subtle sm:w-28" role="img" aria-label={`${Math.round((done / total) * 100)}% of the day's study done`}>
            <div className="h-full rounded-full bg-gradient-to-r from-[#16a34a] to-[#4ade80] transition-[width] duration-700" style={{ width: `${(done / total) * 100}%` }} />
          </div>
        )}
      </div>
      {allDay && <p className="border-b border-line bg-bg-subtle px-5 py-3 text-sm text-muted">{allDay.title}: all day, no study planned.</p>}
      {off && !allDay && <p className="border-b border-line bg-bg-subtle px-5 py-3 text-sm text-muted">Day off. Only reviews for an exam or deadline today are planned.</p>}
      {rows.length === 0 ? (
        <EmptyState compact title="Nothing planned for this day" body="Add your own session below, or enjoy the free time." />
      ) : (
        <ul className="space-y-1 p-2">
          {rows.map((r, i) =>
            r.b ? (
              <li key={'f' + r.b.id} className="msg-in flex items-center gap-3 rounded-xl bg-bg-subtle/70 px-3 py-3 text-sm text-muted sm:gap-4" style={{ animationDelay: `${80 + i * 40}ms` }}>
                <span className="hidden w-24 shrink-0 font-mono text-xs sm:block">{r.b.start}–{r.b.end}</span>
                <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-surface ring-1 ring-line"><CalendarClock size={14} aria-hidden /></span>
                <span className="min-w-0">
                  <span className="block font-mono text-[11px] sm:hidden">{r.b.start}–{r.b.end}</span>
                  <span className="font-medium text-ink">{r.b.title}</span>
                </span>
                <span className="chip ml-auto bg-surface text-muted ring-1 ring-line">Class</span>
              </li>
            ) : (
              <Session key={r.it!.id} index={i} it={r.it!} past={date < plan.today || (isToday && toMin(r.it!.start) + r.it!.minutes <= plan.nowMinutes)} {...props} />
            ),
          )}
        </ul>
      )}
      <AddOwn date={date} busy={props.busy} onAdd={props.onAdd} defaultStart={plan.settings.startTime} />
    </div>
  );
}

function Session({ it, index, past, courseName, busy, onToggle, onUnlock, onMove, onRemove }: {
  it: PlanItem;
  index: number;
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
    <li className={`msg-in rounded-xl px-3 py-3 transition-colors hover:bg-bg-subtle ${it.done ? 'opacity-60' : ''}`} style={{ animationDelay: `${80 + index * 40}ms` }}>
      <div className="flex items-start gap-3 sm:gap-4">
        <span className="hidden w-24 shrink-0 pt-1 font-mono text-xs text-muted sm:block">{it.start}–{end}</span>
        <DoneBox
          done={!!it.done}
          disabled={busy}
          label={it.done ? `Mark "${it.title}" not done` : `Mark "${it.title}" done`}
          onToggle={(el) => {
            if (!it.done) celebrate(el, { count: 18, power: 0.7 });
            onToggle(it);
          }}
        />
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[11px] text-muted sm:hidden">{it.start}–{end}</p>
          <p className={`text-sm font-semibold text-ink ${it.done ? 'line-through decoration-2' : ''}`}>{it.title}</p>
          <p className="mt-0.5 text-xs text-muted">
            {[courseName(it.courseId), it.why].filter(Boolean).join(' · ')}
            {past && !it.done && it.source === 'auto' && <span className="font-medium text-warning"> · Not done yet: it moves to your next free slot when the plan updates</span>}
          </p>
          <span className={`chip mt-1.5 sm:hidden ${it.source === 'student' ? 'bg-blue-pale text-blue' : kindTone(it.kind)}`}>{KIND_LABEL[it.kind] ?? it.kind}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className={`chip hidden sm:inline-flex ${it.source === 'student' ? 'bg-blue-pale text-blue' : kindTone(it.kind)}`}>
            {KIND_LABEL[it.kind] ?? it.kind}
          </span>
          {it.locked && (
            <button aria-label="Unlock: let the planner move it again" title="Locked where you put it. Click to let the planner move it." onClick={() => onUnlock(it)} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-surface hover:text-ink">
              <Lock size={14} />
            </button>
          )}
          {!it.done && (
            <button aria-label={`Move "${it.title}"`} aria-expanded={moving} title="Move to another day or time" onClick={() => setMoving(!moving)} className={`rounded-lg p-1.5 transition-colors hover:bg-surface hover:text-ink ${moving ? 'bg-surface text-blue' : 'text-muted'}`}>
              <MoveRight size={14} />
            </button>
          )}
          {it.source === 'student' && (
            <button aria-label={`Remove "${it.title}"`} onClick={() => onRemove(it)} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error">
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
      {moving && (
        <form
          className="fade-in mt-3 flex flex-wrap items-center gap-2 sm:ml-28"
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
      className="flex flex-wrap items-center gap-2 border-t border-line bg-bg-subtle/60 px-5 py-3"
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
      <button disabled={busy || !title.trim()} className="btn-primary"><Plus size={15} aria-hidden /> Add</button>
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
      <p className="mb-3 flex items-center gap-1.5 text-xs text-muted"><GripVertical size={13} aria-hidden /> Drag a session to another day to move it there at the same time. Open a day to change the time.</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-7">
        {days.map((d, i) => {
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
              className={`msg-in relative flex min-h-44 flex-col overflow-hidden rounded-2xl border bg-surface p-3 shadow-sm transition-all duration-200 ${over === d ? 'scale-[1.02] border-blue ring-4 ring-blue/15' : today ? 'border-blue/50' : 'border-line'}`}
              style={cssVars({ animationDelay: `${i * 50}ms` })}
            >
              {today && <span aria-hidden className="tone-navy absolute inset-x-0 top-0 h-1" />}
              <button onClick={() => onPick(d)} className="mb-2 rounded-lg text-left transition-colors hover:text-blue" aria-label={`Open ${dayLabel(d, { weekday: 'long', day: 'numeric', month: 'long' })}`}>
                <span className={`block text-xs font-bold uppercase tracking-wide ${today ? 'text-blue' : 'text-muted'}`}>{dayLabel(d, { weekday: 'short' })}</span>
                <span className="block text-lg font-bold text-ink">{dayLabel(d, { day: 'numeric', month: 'short' })}</span>
                <span className="block text-xs text-muted">{mins ? `${Math.round((mins / 60) * 10) / 10} h` : plan.settings.daysOff.includes(weekday(d)) ? 'Day off' : '—'}</span>
              </button>
              <ul className="space-y-1">
                {blocks.map((b) => <li key={b.id} className="line-clamp-2 rounded-md bg-bg-subtle px-1.5 py-1 text-[11px] leading-snug text-muted">{b.start ?? 'All day'} {b.title}</li>)}
                {items.map((x) => (
                  <li
                    key={x.id}
                    draggable={!x.done}
                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', x.id); e.dataTransfer.effectAllowed = 'move'; }}
                    title={x.title}
                    className={`flex items-start gap-1 rounded-md px-1.5 py-1 text-[11px] leading-snug transition-transform ${x.done ? 'text-muted line-through' : `cursor-grab hover:-translate-y-px active:cursor-grabbing ${x.source === 'student' ? 'bg-blue-pale text-blue' : kindTone(x.kind)}`}`}
                  >
                    {!x.done && <GripVertical size={10} className="mt-0.5 shrink-0 opacity-50" aria-hidden />}
                    {x.locked && <Lock size={9} className="mt-0.5 shrink-0" aria-label="locked" />}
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

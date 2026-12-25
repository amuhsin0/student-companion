'use client';

import {
  AlarmClock, AlertTriangle, CalendarCheck, CalendarClock, CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Clock, GraduationCap, GripVertical, ListChecks,
  Lock, MoveRight, Play, Plus, RefreshCw, Target, Timer, Trash2,
} from '@/components/icons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { MinutesPicker } from '@/components/focus-timer';
import { useI18n } from '@/components/i18n-provider';
import { DoneBox, EmptyState, ErrorNote, IconTile, LoadingBlock, PageHeader, Segmented, StatRow, StatTile, cssVars } from '@/components/ui';
import { celebrate } from '@/lib/celebrate';
import { useSynced } from '@/lib/changes';
import { useFound } from '@/lib/find';
import { lastMinutes, onFocusSaved, openAlarms, openFocus, startNow } from '@/lib/focus';
import { kindTone } from '@/lib/kind-style';
import { currentUniversity } from '@/lib/me';
import {
  addDays, fromMin, isMissing, plannerApi, toMin, weekday, weekStart,
  type Assessment, type Course, type FixedEvent, type Plan, type PlanItem, type PlannerApi,
} from '@/lib/planner';
import { rich } from '@/lib/i18n/rich';
import { SetupPanel } from './setup-panel';

type View = 'day' | 'week';

export default function PlannerPage() {
  const { t } = useI18n();
  const p = t.planner;
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    currentUniversity().then(setUni);
  }, []);

  if (uni === undefined) return <><PageHeader icon={CalendarDays} tone="blue" title={t.nav.items.planner.label} subtitle={p.subtitle} /><LoadingBlock label={p.loading} rows={5} /></>;
  if (uni === null) return <><PageHeader icon={CalendarDays} tone="blue" title={t.nav.items.planner.label} subtitle={p.subtitle} /><EmptyState title={p.noPlanTitle} body={p.noPlanBody} /></>;
  return <Planner uni={uni} />;
}

function Planner({ uni }: { uni: string }) {
  const client = useMemo<PlannerApi>(() => plannerApi(uni, true), [uni]);
  const { t, fill, day, time, dur, err } = useI18n();
  const p = t.planner;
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
      setError(err(e));
    }
  }, [anchor, client, range, view, err]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Found with the search: a day, or a part of the plan's settings, which show beside a day.
  useFound('planner', !!anchor, (to) => {
    if (to.page !== 'planner') return false;
    if (to.day) setAnchor(to.day);
    if (to.day || to.setup) setView('day');
  });

  // Changes made offline have reached the server (which may have planned around them).
  useSynced(() => void refresh());
  // A focus timer that has just been saved is a session done.
  useEffect(() => onFocusSaved(() => void refresh()), [refresh]);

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
        return true;
      } catch (e) {
        // Changed somewhere else since this screen read it: it shows what is there now.
        if (isMissing(e)) await refresh();
        setError(err(e));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refresh, err],
  );

  if (!plan || !anchor) {
    return (
      <>
        <PageHeader icon={CalendarDays} tone="blue" title={t.nav.items.planner.label} subtitle={p.subtitle} />
        {error ? <ErrorNote text={error} onRetry={() => void refresh()} /> : <LoadingBlock label={p.loading} rows={5} />}
      </>
    );
  }

  const step = view === 'day' ? 1 : 7;
  const days = view === 'day' ? [anchor] : Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i));
  const courseName = (id?: string) => courses.find((c) => c.id === id)?.title;
  const shown = plan.items.filter((x) => days.includes(x.date));
  const totalMin = shown.reduce((s, x) => s + x.minutes, 0);
  const doneMin = shown.filter((x) => x.done).reduce((s, x) => s + x.minutes, 0);
  const doneCount = shown.filter((x) => x.done).length;
  const ahead = assessments.filter((a) => !a.done && a.date >= plan.today).sort((a, b) => a.date.localeCompare(b.date));
  const classes = days.reduce((n, d) => n + fixedOn(fixed, d).length, 0);

  return (
    <>
      <PageHeader
        icon={CalendarDays}
        tone="blue"
        title={t.nav.items.planner.label}
        subtitle={<>{p.subtitle} {plan.plannedAt && fill(p.updated, { time: time(plan.plannedAt) })}</>}
      >
        <Segmented
          label={p.view}
          tabs
          value={view}
          onChange={setView}
          options={[{ id: 'day', label: p.day, icon: CalendarClock }, { id: 'week', label: p.week, icon: CalendarRange }]}
        />
        <div className="flex items-center rounded-2xl border border-line bg-surface p-1 text-sm shadow-sm">
          <button aria-label={p.previous} onClick={() => setAnchor(addDays(anchor, -step))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg-subtle hover:text-ink"><ChevronLeft size={19} className="rtl:-scale-x-100" /></button>
          <button onClick={() => setAnchor(plan.today)} className={`rounded-lg px-2 py-1.5 font-bold transition-colors hover:bg-bg-subtle ${anchor === plan.today ? 'text-blue' : 'text-ink'}`}>{t.calendar.today}</button>
          <button aria-label={p.next} onClick={() => setAnchor(addDays(anchor, step))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg-subtle hover:text-ink"><ChevronRight size={19} className="rtl:-scale-x-100" /></button>
        </div>
        <button onClick={() => act(() => client.replan())} disabled={busy} className="btn-ghost py-2.5 max-sm:px-2.5">
          <RefreshCw size={18} className={busy ? 'animate-spin' : undefined} aria-hidden /> {p.replan}
        </button>
        <button onClick={() => openAlarms()} className="btn-ghost py-2.5 max-sm:px-2.5"><AlarmClock size={18} aria-hidden /> {t.alarm.title}</button>
        <button onClick={() => openFocus()} className="btn-primary max-sm:px-3"><Timer size={19} aria-hidden /> {t.focus.title}</button>
      </PageHeader>

      <StatRow>
        <StatTile icon={Clock} tone="navy" label={p.statPlanned} display={dur(totalMin)} hint={fill(p.statDoneHint, { time: dur(doneMin) })} />
        <StatTile icon={ListChecks} tone="emerald" label={p.statSessions} value={shown.length} hint={shown.length ? fill(p.percentDone, { n: Math.round((doneCount / shown.length) * 100) }) : p.nothingTitle} />
        <StatTile icon={Target} tone="violet" label={p.statDeadlines} value={ahead.length} hint={ahead[0] ? fill(p.statNext, { date: day(ahead[0].date, { day: 'numeric', month: 'short' }) }) : p.statNoDeadlines} warn={plan.atRisk.length > 0} />
        <StatTile icon={CalendarCheck} tone="blue" label={p.statClasses} value={classes} hint={view === 'day' ? p.statThisDay : p.thisWeek} />
      </StatRow>

      {error && <div className="mb-4"><ErrorNote text={error} /></div>}

      {plan.atRisk.length > 0 && (
        <div className="mb-4 flex gap-3 rounded-2xl border border-warning/40 bg-gold-soft p-4 text-sm text-ink" role="alert">
          <IconTile icon={AlertTriangle} tone="sun" size="sm" />
          <div className="min-w-0">
            <p className="font-semibold">{p.notEnoughTime}</p>
            <ul className="mt-1.5 space-y-2">
              {plan.atRisk.map((r) => <li key={r.assessmentId}>{rich(p.riskLine, { title: <b><bdi>{r.title}</bdi></b>, date: day(r.date) })} <span className="text-muted">{r.reason}</span></li>)}
            </ul>
          </div>
        </div>
      )}
      {plan.unplaced.length > 0 && (
        <div className="card mb-4 p-4 text-sm text-ink">
          <p className="font-semibold">{fill(p.missedTitle, { n: plan.settings.horizonDays })}</p>
          <ul className="mt-1 space-y-0.5 text-muted">
            {plan.unplaced.map((u) => <li key={u.id}>· {fill(p.missedLine, { title: u.title, date: day(u.date) })}</li>)}
          </ul>
        </div>
      )}

      <div className={view === 'day' ? 'grid gap-6 [&>*]:min-w-0 lg:grid-cols-[1fr_20rem]' : ''}>
        <section aria-label={view === 'day' ? day(anchor, { weekday: 'long', day: 'numeric', month: 'long' }) : p.thisWeek}>
          {courses.length === 0 && (
            <div className="card mb-4 p-5">
              <div className="flex gap-3">
                <IconTile icon={GraduationCap} tone="indigo" size="sm" />
                <div className="text-sm">
                  <p className="font-semibold text-ink">{p.addCourseTitle}</p>
                  <p className="mt-1 text-muted">{p.addCourseBody}</p>
                </div>
              </div>
            </div>
          )}
          {view === 'day' ? (
            <Day
              key={anchor}
              uni={uni}
              date={anchor}
              plan={plan}
              fixed={fixed}
              courseName={courseName}
              busy={busy}
              onToggle={(it) => act(() => client.tick(it, !it.done))}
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
  uni: string;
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
  const { t, fill, day, dur, parts } = useI18n();
  const p = t.planner;
  const { date, plan } = props;
  const items = plan.items.filter((x) => x.date === date);
  const blocks = fixedOn(props.fixed, date);
  const allDay = blocks.find((b) => !b.start);
  const off = plan.settings.daysOff.includes(weekday(date));
  const total = items.reduce((s, x) => s + x.minutes, 0);
  const done = items.filter((x) => x.done).reduce((s, x) => s + x.minutes, 0);
  const pct = total ? Math.round((done / total) * 100) : 0;
  const rows = [
    ...items.map((it) => ({ at: it.start, it, b: undefined })),
    ...blocks.filter((b) => b.start).map((b) => ({ at: b.start!, it: undefined, b })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const isToday = date === plan.today;

  return (
    // Narrow beside the plan settings even on a wide screen, so what is in it is laid out by the card's own width.
    <div className="card @container overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 px-5 pb-2 pt-5">
        <span className={`grid min-w-14 shrink-0 place-items-center rounded-2xl px-1.5 py-2 text-center ${isToday ? 'tone-navy tone-shadow text-white' : 'bg-bg-subtle text-ink ring-1 ring-line'}`}>
          <span className="whitespace-nowrap px-0.5 text-3xs font-semibold uppercase">{day(date, { weekday: 'short' })}</span>
          <span className="text-xl font-extrabold leading-none">{Number(date.slice(8, 10))}</span>
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-md font-bold text-ink">
            {isToday ? fill(p.todayAnd, { date: day(date, { weekday: 'long', day: 'numeric', month: 'long' }) }) : day(date, { weekday: 'long', day: 'numeric', month: 'long' })}
          </h2>
          <p className="text-xs text-muted">{parts([fill(p.planned, { time: dur(total) }), total ? fill(p.percentDone, { n: pct }) : ''])}</p>
        </div>
        {total > 0 && (
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-bg-subtle ring-1 ring-inset ring-line @2xl:w-32" role="img" aria-label={fill(p.dayDoneAria, { n: pct })}>
            <div className="h-full rounded-full bg-gradient-to-r from-[#16a34a] to-[#4ade80] transition-[width] duration-700" style={{ width: `${(done / total) * 100}%` }} />
          </div>
        )}
      </div>
      {allDay && <p className="mx-5 mt-2 rounded-2xl bg-bg-subtle px-4 py-3 text-sm text-muted ring-1 ring-line">{fill(p.allDay, { title: allDay.title })}</p>}
      {off && !allDay && <p className="mx-5 mt-2 rounded-2xl bg-bg-subtle px-4 py-3 text-sm text-muted ring-1 ring-line">{p.dayOff}</p>}
      {rows.length === 0 ? (
        <EmptyState compact title={p.nothingTitle} body={p.nothingBody} />
      ) : (
        <ul className="space-y-2 p-4 pt-3">
          {rows.map((r, i) =>
            r.b ? (
              <li key={'f' + r.b.id} className="list-row msg-in text-sm text-muted sm:gap-4" style={{ animationDelay: `${80 + i * 40}ms` }}>
                <span className="hidden w-24 shrink-0 font-mono text-xs font-bold sm:block">{r.b.start}–{r.b.end}</span>
                <span aria-hidden className="w-1 self-stretch rounded-full bg-[#94a3b8]" />
                <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-surface ring-1 ring-line"><CalendarClock size={17} aria-hidden /></span>
                <span className="min-w-0">
                  <span className="block font-mono text-2xs sm:hidden">{r.b.start}–{r.b.end}</span>
                  <span className="font-medium text-ink"><bdi>{r.b.title}</bdi></span>
                </span>
                <span className="chip ms-auto bg-surface text-muted ring-1 ring-line">{t.dashboard.class}</span>
              </li>
            ) : (
              <Session key={r.it!.id} index={i} it={r.it!} startable={isToday} past={date < plan.today || (isToday && toMin(r.it!.start) + r.it!.minutes <= plan.nowMinutes)} now={isToday && toMin(r.it!.start) <= plan.nowMinutes && plan.nowMinutes < toMin(r.it!.start) + r.it!.minutes} {...props} />
            ),
          )}
        </ul>
      )}
      <AddOwn
        date={date}
        busy={props.busy}
        onAdd={props.onAdd}
        // Today, the next five minutes on the clock; another day, when its studying starts.
        defaultStart={isToday ? fromMin(Math.min(Math.ceil((plan.nowMinutes + 1) / 5) * 5, 23 * 60 + 55)) : plan.settings.startTime}
        onStartNow={isToday ? (title, minutes) => startNow({ uni: props.uni, title }, minutes) : undefined}
      />
    </div>
  );
}

function Session({ it, index, past, now, startable, courseName, busy, onToggle, onUnlock, onMove, onRemove }: {
  it: PlanItem;
  index: number;
  past: boolean;
  now?: boolean;
  /** On today's sessions: the focus timer can be started from it. */
  startable: boolean;
  courseName: (id?: string) => string | undefined;
  busy: boolean;
  onToggle: (it: PlanItem) => void;
  onUnlock: (it: PlanItem) => void;
  onMove: (it: PlanItem, to: { date: string; start: string }) => void;
  onRemove: (it: PlanItem) => void;
}) {
  const { t, fill, parts } = useI18n();
  const p = t.planner;
  const kind = t.planner.kinds[it.kind] ?? it.kind;
  const end = fromMin(toMin(it.start) + it.minutes);
  const [moving, setMoving] = useState(false);
  const [toDate, setToDate] = useState(it.date);
  const [toStart, setToStart] = useState(it.start);
  const start = startable && !it.done && (
    <button aria-label={fill(t.focus.startAria, { title: it.title })} onClick={() => openFocus({ target: { itemId: it.id, title: it.title, courseId: it.courseId }, minutes: it.minutes })} className="btn-primary px-2.5 py-1.5 text-xs">
      <Play size={16} aria-hidden /> {t.focus.start}
    </button>
  );
  return (
    <li data-thing={`session-${it.id}`} className={`list-row msg-in block ${now && !it.done ? 'list-row-now' : ''} ${it.done ? 'opacity-60' : ''}`} style={{ animationDelay: `${80 + index * 40}ms` }}>
      <div className="flex items-start gap-3 @2xl:gap-4">
        <span className="hidden w-24 shrink-0 pt-1 font-mono text-xs font-bold text-muted @2xl:block">{it.start}–{end}</span>
        <span aria-hidden className={`w-1 self-stretch rounded-full ${it.done ? 'bg-success-fill' : now ? 'tone-navy' : 'bg-spark'}`} />
        <DoneBox
          done={!!it.done}
          disabled={busy}
          label={fill(it.done ? t.dashboard.markNotDone : t.dashboard.markDone, { title: it.title })}
          onToggle={(el) => {
            if (!it.done) celebrate(el, { count: 18, power: 0.7 });
            onToggle(it);
          }}
        />
        <div className="min-w-0 flex-1">
          <p className="font-mono text-2xs text-muted @2xl:hidden">{it.start}–{end}</p>
          <p className={`text-sm font-semibold text-ink ${it.done ? 'line-through decoration-2' : ''}`}><bdi>{it.title}</bdi></p>
          <p className="mt-0.5 text-xs text-muted">
            {parts([courseName(it.courseId), it.why])}
            {past && !it.done && it.source === 'auto' && <span className="font-medium text-warning">{t.common.dot}{p.notDoneYet}</span>}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 @2xl:hidden">
            {start}
            <span className={`chip ${it.source === 'student' ? 'bg-blue-pale text-blue' : kindTone(it.kind)}`}>{kind}</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {start && <span className="hidden @2xl:inline-flex">{start}</span>}
          <span className={`chip hidden @2xl:inline-flex ${it.source === 'student' ? 'bg-blue-pale text-blue' : kindTone(it.kind)}`}>
            {kind}
          </span>
          {it.locked && (
            <button aria-label={p.unlock} title={p.lockedTitle} onClick={() => onUnlock(it)} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-surface hover:text-ink">
              <Lock size={17} />
            </button>
          )}
          {!it.done && (
            <button aria-label={fill(p.moveAria, { title: it.title })} aria-expanded={moving} title={p.moveTitle} onClick={() => setMoving(!moving)} className={`rounded-lg p-1.5 transition-colors hover:bg-surface hover:text-ink ${moving ? 'bg-surface text-blue' : 'text-muted'}`}>
              <MoveRight size={17} className="rtl:-scale-x-100" />
            </button>
          )}
          {it.source === 'student' && (
            <button aria-label={fill(p.removeAria, { title: it.title })} onClick={() => onRemove(it)} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error">
              <Trash2 size={17} />
            </button>
          )}
        </div>
      </div>
      {moving && (
        <form
          className="fade-in mt-3 flex flex-wrap items-center gap-2 @2xl:ms-28"
          onSubmit={(e) => {
            e.preventDefault();
            setMoving(false);
            onMove(it, { date: toDate, start: toStart });
          }}
        >
          <input aria-label={p.newDate} type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="input py-1" />
          <input aria-label={p.newStart} type="time" value={toStart} onChange={(e) => setToStart(e.target.value)} className="input py-1" />
          <button disabled={busy} className="btn-primary py-1">{p.move}</button>
          {it.source === 'auto' && <span className="text-xs text-muted">{p.staysPut}</span>}
        </form>
      )}
    </li>
  );
}

/** A session of the student's own: a name if they like, how long, then start it at once or put it in the plan at a time. */
function AddOwn({ date, busy, onAdd, defaultStart, onStartNow }: {
  date: string;
  busy: boolean;
  defaultStart: string;
  onAdd: (it: { date: string; start: string; minutes: number; title: string }) => void;
  /** Starts the focus timer; false when another one was going. */
  onStartNow?: (title: string, minutes: number) => boolean;
}) {
  const { t } = useI18n();
  const p = t.planner;
  const [title, setTitle] = useState('');
  const [start, setStart] = useState(defaultStart);
  const [minutes, setMinutes] = useState(() => Math.max(5, lastMinutes()));
  const name = title.trim() || t.focus.studying;
  return (
    <form
      className="mx-4 mb-4 space-y-3 rounded-2xl border border-dashed border-line bg-bg-subtle/60 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!minutes || !start) return;
        onAdd({ date, start, minutes, title: name });
        setTitle('');
      }}
    >
      <p className="text-sm font-semibold text-ink">{t.focus.newSession}</p>
      <input dir="auto" aria-label={p.sessionTitle} placeholder={t.focus.namePlaceholder} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} className="input w-full" />
      <MinutesPicker value={minutes} onChange={setMinutes} min={5} />
      <div className="flex flex-wrap items-center gap-2">
        {onStartNow && (
          <button type="button" disabled={!minutes} onClick={() => onStartNow(name, minutes) && setTitle('')} className="btn-primary"><Play size={17} aria-hidden /> {t.focus.startNow}</button>
        )}
        <span className="flex flex-wrap items-center gap-2 text-sm text-muted @2xl:ms-auto">
          {onStartNow ? t.focus.orAt : t.focus.at}
          <input aria-label={p.start} type="time" required value={start} onChange={(e) => setStart(e.target.value)} className="input w-32 py-1.5" />
          <button disabled={busy || !minutes} className={onStartNow ? 'btn-ghost' : 'btn-primary'}><Plus size={18} aria-hidden /> {t.common.add}</button>
        </span>
      </div>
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
  const { t, fill, day, dur } = useI18n();
  const p = t.planner;
  const [over, setOver] = useState<string | null>(null);
  return (
    <>
      <p className="mb-3 flex items-center gap-1.5 text-xs text-muted"><GripVertical size={16} aria-hidden className="shrink-0" /> {p.dragHint}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-7">
        {days.map((d, i) => {
          const items = plan.items.filter((x) => x.date === d);
          const blocks = fixedOn(fixed, d);
          const mins = items.reduce((s, x) => s + x.minutes, 0);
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
              className={`card msg-in relative flex min-h-48 flex-col overflow-hidden p-3 transition-all duration-200 ${over === d ? 'scale-[1.02] !border-blue ring-4 ring-blue/15' : today ? '!border-blue/50 shadow-[0_0_0_3px_rgb(var(--accent-rgb)/0.12)]' : ''}`}
              style={cssVars({ animationDelay: `${i * 50}ms` })}
            >
              {today && <span aria-hidden className="tone-navy absolute inset-x-0 top-0 h-1" />}
              <button onClick={() => onPick(d)} className="mb-2 rounded-lg text-start transition-colors hover:text-blue" aria-label={fill(p.openDay, { date: day(d, { weekday: 'long', day: 'numeric', month: 'long' }) })}>
                <span className={`block text-xs font-bold uppercase tracking-wide ${today ? 'text-blue' : 'text-muted'}`}>{day(d, { weekday: 'short' })}</span>
                <span className="block text-lg font-bold text-ink">{day(d, { day: 'numeric', month: 'short' })}</span>
                <span className="block text-xs text-muted">{mins ? dur(mins) : plan.settings.daysOff.includes(weekday(d)) ? p.dayOffShort : '—'}</span>
              </button>
              <ul className="space-y-1">
                {blocks.map((b) => <li key={b.id} className="line-clamp-2 rounded-lg bg-bg-subtle px-2 py-1 text-2xs leading-snug text-muted ring-1 ring-line">{b.start ?? p.allDayShort} {b.title}</li>)}
                {items.map((x) => (
                  <li
                    key={x.id}
                    draggable={!x.done}
                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', x.id); e.dataTransfer.effectAllowed = 'move'; }}
                    title={x.title}
                    className={`flex items-start gap-1 rounded-lg px-2 py-1 text-2xs leading-snug transition-transform ${x.done ? 'text-muted line-through' : `cursor-grab hover:-translate-y-px active:cursor-grabbing ${x.source === 'student' ? 'bg-blue-pale text-blue' : kindTone(x.kind)}`}`}
                  >
                    {!x.done && <GripVertical size={13} className="mt-0.5 shrink-0 opacity-50" aria-hidden />}
                    {x.locked && <Lock size={9} className="mt-0.5 shrink-0" aria-label={p.locked} />}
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

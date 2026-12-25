'use client';

import { ArrowRight, GraduationCap, Plus, SlidersHorizontal, X } from '@/components/icons';
import Link from 'next/link';
import { useState } from 'react';
import { ResultBadge, ResultBox } from '@/components/exam-result';
import { useI18n } from '@/components/i18n-provider';
import { DoneBox, PanelHead } from '@/components/ui';
import { celebrate } from '@/lib/celebrate';
import { useFound } from '@/lib/find';
import { addDays, type Assessment, type Course, type FixedEvent, type Plan, type PlannerApi } from '@/lib/planner';

type Tab = 'courses' | 'deadlines' | 'timetable' | 'hours';
const TABS: Tab[] = ['courses', 'deadlines', 'timetable', 'hours'];
const TYPES = ['final', 'midterm', 'quiz', 'lab', 'assignment', 'project', 'report'];
const STATUS_NEXT = { new: 'studied', studied: 'mastered', mastered: 'new' } as const;
const STATUS_STYLE = { new: 'bg-bg-subtle text-muted', studied: 'bg-blue-pale text-blue', mastered: 'bg-success/15 text-success' };

interface Props {
  client: PlannerApi;
  plan: Plan;
  courses: Course[];
  assessments: Assessment[];
  fixed: FixedEvent[];
  busy: boolean;
  act: (fn: () => Promise<unknown>) => Promise<boolean>;
}

/** Everything the planner plans from. Each change rebuilds the plan. */
export function SetupPanel(props: Props) {
  const { t } = useI18n();
  const u = t.setup;
  const [tab, setTab] = useState<Tab>(props.courses.length ? 'deadlines' : 'courses');
  useFound('plan-setup', true, (to) => { if (to.page !== 'planner' || !to.setup) return false; setTab(to.setup); });
  return (
    <aside className="h-fit card overflow-hidden" aria-label={u.aria}>
      <PanelHead icon={SlidersHorizontal} tone="blue" title={u.title} hint={u.sub} className="px-5 pt-5" />
      <div role="tablist" className="mx-4 mt-3 flex gap-1 overflow-x-auto rounded-2xl bg-bg-subtle p-1 text-sm ring-1 ring-line">
        {TABS.map((id) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`flex-1 shrink-0 rounded-xl px-2.5 py-1.5 font-semibold transition-colors ${tab === id ? 'bg-surface-solid text-blue shadow-sm ring-1 ring-line' : 'text-muted hover:text-ink'}`}
          >
            {u.tabs[id]}
          </button>
        ))}
      </div>
      <div key={tab} className="fade-in p-4 text-sm">
        {tab === 'courses' && <Courses {...props} />}
        {tab === 'deadlines' && <Deadlines {...props} />}
        {tab === 'timetable' && <Timetable {...props} />}
        {tab === 'hours' && <Hours {...props} />}
      </div>
    </aside>
  );
}

function Courses({ client, courses, busy, act }: Props) {
  const { t, fill } = useI18n();
  const u = t.setup;
  const [title, setTitle] = useState('');
  const [difficulty, setDifficulty] = useState(3);
  return (
    <div className="space-y-4">
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          void act(() => client.addCourse({ title: title.trim(), difficulty }));
          setTitle('');
        }}
      >
        <input aria-label={u.courseName} placeholder={u.coursePlaceholder} value={title} onChange={(e) => setTitle(e.target.value)} className="input w-full" />
        <div className="flex gap-2">
          <select aria-label={u.difficulty} value={difficulty} onChange={(e) => setDifficulty(Number(e.target.value))} className="input flex-1">
            {[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>{fill(d === 1 ? u.difficultyEasy : d === 5 ? u.difficultyHard : u.difficultyN, { n: d })}</option>)}
          </select>
          <button disabled={busy || !title.trim()} className="btn-primary">{t.common.add}</button>
        </div>
      </form>
      {courses.map((c) => <CourseCard key={c.id} c={c} client={client} busy={busy} act={act} />)}
      {courses.length > 0 && <p className="text-xs text-muted">{u.tapTopic}</p>}
    </div>
  );
}

function CourseCard({ c, client, busy, act }: { c: Course; client: PlannerApi; busy: boolean; act: Props['act'] }) {
  const { t, fill, plural, parts } = useI18n();
  const u = t.setup;
  const [topic, setTopic] = useState('');
  return (
    <div data-thing={`plan-${c.id}`} className="rounded-xl border border-line p-3 transition-colors hover:border-blue/30">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-ink"><bdi>{c.title}</bdi></p>
          <p className="text-xs text-muted">{parts([fill(u.difficultyN, { n: c.difficulty }), plural(u.topics, c.topics.length)])}</p>
        </div>
        {c.official ? <OfficialBadge /> : <button aria-label={fill(u.deleteAria, { title: c.title })} onClick={() => confirm(fill(u.deleteCourseConfirm, { title: c.title })) && act(() => client.removeCourse(c.id))} className="text-muted hover:text-error"><X size={18} /></button>}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {c.topics.map((tp) => (
          <button
            key={tp.id}
            disabled={busy}
            title={fill(u.topicTitle, { status: u.status[tp.status] })}
            onClick={() => act(() => client.updateTopic(tp.id, STATUS_NEXT[tp.status]))}
            className={`rounded-full px-2.5 py-1 text-xs font-medium transition-transform active:scale-95 ${STATUS_STYLE[tp.status]}`}
          >
            {tp.title}
          </button>
        ))}
      </div>
      {!c.official && <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!topic.trim()) return;
          void act(() => client.addTopic(c.id, topic.trim()));
          setTopic('');
        }}
      >
        <input aria-label={fill(u.newTopicAria, { title: c.title })} placeholder={u.addTopic} value={topic} onChange={(e) => setTopic(e.target.value)} className="input flex-1 py-1 text-xs" />
        <button aria-label={u.addTopicAria} disabled={busy || !topic.trim()} className="btn-ghost"><Plus size={17} /></button>
      </form>}
    </div>
  );
}

function Deadlines({ client, plan, courses, assessments, busy, act }: Props) {
  const { t, fill, day, parts } = useI18n();
  const u = t.setup;
  // Deadlines are added to your own courses; official ones get theirs from My Courses.
  const own = courses.filter((c) => !c.official);
  const [courseId, setCourseId] = useState(own[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [type, setType] = useState('midterm');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const course = own.find((c) => c.id === courseId) ?? own[0];
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [weight, setWeight] = useState('');
  const [rating, setRating] = useState<string | null>(null);
  if (!courses.length) return <p className="text-muted">{u.addCourseFirst}</p>;
  // Also the one they are saying how it went for, and those of the last two weeks that are not finished.
  const upcoming = assessments.filter((a) => a.date >= plan.today || a.id === rating || (!a.done && a.date >= addDays(plan.today, -14)));
  return (
    <div className="space-y-4">
      {!own.length ? (
        <Link href="/courses" className="group flex items-center gap-3 rounded-2xl border border-line bg-bg-subtle p-3 text-sm text-muted">
          <span aria-hidden className="tone-emerald tone-shadow grid size-9 shrink-0 place-items-center rounded-xl text-white"><GraduationCap size={20} /></span>
          <span className="min-w-0 flex-1">{u.deadlinesInCourses}</span>
          <ArrowRight size={19} aria-hidden className="arrow-nudge shrink-0 text-blue rtl:-scale-x-100" />
        </Link>
      ) : <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!course || !title.trim() || !date) return;
          void act(() => client.addAssessment({ courseId: course.id, title: title.trim(), type, date, time: time || null, topicIds, weightPercent: weight === '' ? null : Number(weight) }));
          setTitle('');
          setTopicIds([]);
          setWeight('');
        }}
      >
        <select aria-label={u.course} value={course?.id} onChange={(e) => { setCourseId(e.target.value); setTopicIds([]); }} className="input w-full">
          {courses.filter((c) => !c.official).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <input aria-label={u.titleLabel} placeholder={u.titlePlaceholder} value={title} onChange={(e) => setTitle(e.target.value)} className="input w-full" />
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <select aria-label={u.type} value={type} onChange={(e) => setType(e.target.value)} className="input min-w-0">
            {TYPES.map((ty) => <option key={ty} value={ty}>{t.planner.types[ty] ?? ty}</option>)}
          </select>
          <input aria-label={u.weightAria} type="number" min={0} max={100} placeholder={u.weightPlaceholder} value={weight} onChange={(e) => setWeight(e.target.value)} className="input min-w-0" />
        </div>
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <input aria-label={u.date} type="date" value={date} min={plan.today} onChange={(e) => setDate(e.target.value)} className="input min-w-0" />
          <input aria-label={u.time} type="time" value={time} onChange={(e) => setTime(e.target.value)} className="input min-w-0" />
        </div>
        {course && course.topics.length > 0 && (
          <fieldset>
            <legend className="mb-1 text-xs text-muted">{u.covers}</legend>
            <div className="flex flex-wrap gap-1.5">
              {course.topics.map((tp) => {
                const on = topicIds.includes(tp.id);
                return (
                  <button
                    type="button"
                    key={tp.id}
                    aria-pressed={on}
                    onClick={() => setTopicIds(on ? topicIds.filter((x) => x !== tp.id) : [...topicIds, tp.id])}
                    className={`rounded-full border px-2 py-0.5 text-xs font-medium transition-all active:scale-95 ${on ? 'border-blue bg-blue-pale text-blue' : 'border-line text-muted hover:border-blue/40 hover:text-ink'}`}
                  >
                    {tp.title}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        <button disabled={busy || !title.trim() || !date} className="btn-primary w-full">{u.addDeadline}</button>
      </form>}
      <ul className="space-y-2">
        {upcoming.map((a) => (
          <li key={a.id} data-thing={`due-${a.id}`} className="flex flex-wrap items-start gap-3 rounded-xl border border-line px-3 py-2 transition-colors hover:border-blue/30">
            <span className="mt-0.5">
              <DoneBox
                size="sm" done={a.done} disabled={busy}
                label={fill(a.done ? t.dashboard.markNotDone : t.dashboard.markDone, { title: a.title })}
                onToggle={(el) => {
                  if (!a.done) celebrate(el, { count: 12, power: 0.6 });
                  setRating(a.done ? null : a.id);
                  void act(() => client.setAssessmentDone(a.id, !a.done));
                }}
              />
            </span>
            <div className="min-w-0 flex-1">
              <p className={a.done && !a.rating && a.mark == null ? 'text-muted line-through' : 'font-medium text-ink'}><bdi>{a.title}</bdi></p>
              <p className="text-xs text-muted">
                {parts([
                  a.weightPercent != null ? `${t.planner.types[a.type] ?? a.type} (${a.weightPercent}%)` : t.planner.types[a.type] ?? a.type,
                  day(a.date),
                  a.time ?? '',
                  courses.find((c) => c.id === a.courseId)?.title ?? '',
                ])}
              </p>
              {a.done && <p className="mt-1"><ResultBadge exam={a} open={rating === a.id} onOpen={() => setRating(rating === a.id ? null : a.id)} /></p>}
            </div>
            {a.official ? <OfficialBadge /> : <button aria-label={fill(u.deleteAria, { title: a.title })} onClick={() => act(() => client.removeAssessment(a.id))} className="text-muted hover:text-error"><X size={18} /></button>}
            {a.done && rating === a.id && <ResultBox exam={a} busy={busy} save={(how) => act(() => client.setResult(a.id, how))} onClose={() => setRating(null)} />}
          </li>
        ))}
        {!upcoming.length && <p className="text-muted">{u.noUpcoming}</p>}
      </ul>
    </div>
  );
}

function Timetable({ client, fixed, busy, act }: Props) {
  const { t, fill, names } = useI18n();
  const u = t.setup;
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(1);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:30');
  const [travel, setTravel] = useState(0);
  const weekly = fixed.filter((f) => f.weekday !== null).sort((a, b) => (a.weekday! - b.weekday!) || (a.start ?? '').localeCompare(b.start ?? ''));
  return (
    <div className="space-y-4">
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim() || start >= end) return;
          void act(() => client.addFixedEvent({ title: title.trim(), kind: 'class', weekday: day, date: null, start, end, travelMinutes: travel }));
          setTitle('');
        }}
      >
        <input aria-label={u.className} placeholder={u.classPlaceholder} value={title} onChange={(e) => setTitle(e.target.value)} className="input w-full" />
        <div className="grid grid-cols-[1fr_6rem_6rem] gap-2">
          <select aria-label={u.day} value={day} onChange={(e) => setDay(Number(e.target.value))} className="input min-w-0">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{names.days[d]}</option>)}
          </select>
          <input aria-label={u.starts} type="time" value={start} onChange={(e) => setStart(e.target.value)} className="input min-w-0 px-2" />
          <input aria-label={u.ends} type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="input min-w-0 px-2" />
        </div>
        <label className="flex items-center justify-between gap-2 text-xs text-muted">{u.travel}
          <select aria-label={u.travelAria} value={travel} onChange={(e) => setTravel(Number(e.target.value))} className="input w-24 py-1">
            {[0, 10, 15, 20, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <button disabled={busy || !title.trim() || start >= end} className="btn-primary w-full">{u.addClass}</button>
      </form>
      <ul className="space-y-2">
        {weekly.map((f) => (
          <li key={f.id} data-thing={`event-${f.id}`} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 transition-colors hover:border-blue/30">
            <span><b className="font-medium text-ink">{names.daysShort[f.weekday!]}</b> <span className="font-mono text-xs text-muted">{f.start}–{f.end}</span> {f.title}{f.travelMinutes ? <span className="text-xs text-muted">{t.common.dot}{fill(u.travelLine, { n: f.travelMinutes })}</span> : null}</span>
            {f.official ? <OfficialBadge /> : <button aria-label={fill(u.deleteAria, { title: f.title })} onClick={() => act(() => client.removeFixedEvent(f.id))} className="text-muted hover:text-error"><X size={18} /></button>}
          </li>
        ))}
        {!weekly.length && <p className="text-muted">{u.noClasses}</p>}
      </ul>
    </div>
  );
}

function Hours({ client, plan, busy, act }: Props) {
  const { t, fill, names } = useI18n();
  const u = t.setup;
  const s = plan.settings;
  const [f, setF] = useState(s);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void act(() => client.settings(f));
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted">{u.from}<input type="time" value={f.startTime} onChange={(e) => set('startTime', e.target.value)} className="input mt-1 w-full" /></label>
        <label className="text-xs text-muted">{u.until}<input type="time" value={f.endTime} onChange={(e) => set('endTime', e.target.value)} className="input mt-1 w-full" /></label>
        <label className="text-xs text-muted">{u.mostPerDay}<input type="number" min={30} max={720} step={10} value={f.dailyMinutes} onChange={(e) => set('dailyMinutes', Number(e.target.value))} className="input mt-1 w-full" /></label>
        <label className="text-xs text-muted">{u.sessionLength}<input type="number" min={15} max={180} step={5} value={f.sessionMinutes} onChange={(e) => set('sessionMinutes', Number(e.target.value))} className="input mt-1 w-full" /></label>
        <label className="text-xs text-muted">{u.breakLength}<input type="number" min={0} max={60} step={5} value={f.breakMinutes} onChange={(e) => set('breakMinutes', Number(e.target.value))} className="input mt-1 w-full" /></label>
        <label className="text-xs text-muted">{u.ahead}<input type="number" min={1} max={28} value={f.horizonDays} onChange={(e) => set('horizonDays', Number(e.target.value))} className="input mt-1 w-full" /></label>
      </div>
      <fieldset>
        <legend className="mb-1 text-xs text-muted">{u.daysOff}</legend>
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = f.daysOff.includes(d);
            return (
              <button type="button" key={d} aria-pressed={on} onClick={() => set('daysOff', on ? f.daysOff.filter((x) => x !== d) : [...f.daysOff, d])}
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all active:scale-95 ${on ? 'border-blue bg-blue-pale text-blue' : 'border-line text-muted hover:border-blue/40 hover:text-ink'}`}>
                {names.daysShort[d]}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-xs text-muted">{u.freeEvenings}</legend>
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = f.freeEvenings.includes(d);
            return (
              <button type="button" key={d} aria-pressed={on} onClick={() => set('freeEvenings', on ? f.freeEvenings.filter((x) => x !== d) : [...f.freeEvenings, d])}
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all active:scale-95 ${on ? 'border-blue bg-blue-pale text-blue' : 'border-line text-muted hover:border-blue/40 hover:text-ink'}`}>
                {names.daysShort[d]}
              </button>
            );
          })}
        </div>
        <label className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">{u.eveningStarts}
          <input type="time" value={f.eveningStart} onChange={(e) => set('eveningStart', e.target.value)} className="input w-28 py-1" />
        </label>
      </fieldset>
      <p className="text-xs text-muted">{fill(u.timeZone, { tz: s.timezone })}</p>
      <button disabled={busy} className="btn-primary w-full">{u.save}</button>
    </form>
  );
}

/** Marks rows that come from My Courses: they are changed there, not here. */
function OfficialBadge() {
  const { t } = useI18n();
  return <span title={t.setup.officialTitle} className="shrink-0 rounded-full bg-blue-pale px-2 py-0.5 text-2xs font-medium text-blue">{t.nav.items.courses.label}</span>;
}

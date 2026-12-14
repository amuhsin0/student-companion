'use client';

import { Plus, SlidersHorizontal, X } from 'lucide-react';
import { useState } from 'react';
import { IconTile } from '@/components/ui';
import { dayLabel, WEEKDAYS, type Assessment, type Course, type FixedEvent, type Plan, type PlannerApi } from '@/lib/planner';

type Tab = 'courses' | 'deadlines' | 'timetable' | 'hours';
const TABS: { id: Tab; label: string }[] = [
  { id: 'courses', label: 'Courses' },
  { id: 'deadlines', label: 'Deadlines' },
  { id: 'timetable', label: 'Classes' },
  { id: 'hours', label: 'Hours' },
];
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
  act: (fn: () => Promise<unknown>) => Promise<void>;
}

/** Everything the planner plans from. Each change rebuilds the plan. */
export function SetupPanel(props: Props) {
  const [tab, setTab] = useState<Tab>(props.courses.length ? 'deadlines' : 'courses');
  return (
    <aside className="h-fit card overflow-hidden" aria-label="What the plan is built from">
      <div className="flex items-center gap-3 px-4 pb-2 pt-4">
        <IconTile icon={SlidersHorizontal} tone="slate" size="sm" />
        <div>
          <h2 className="text-sm font-semibold text-ink">Plan settings</h2>
          <p className="text-xs text-muted">Each change rebuilds your plan.</p>
        </div>
      </div>
      <div role="tablist" className="flex overflow-x-auto border-b border-line px-2 text-sm">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px shrink-0 border-b-2 px-2.5 py-2.5 font-semibold transition-colors ${tab === t.id ? 'border-blue text-blue' : 'border-transparent text-muted hover:text-ink'}`}
          >
            {t.label}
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
        <input aria-label="Course name" placeholder="Course, e.g. Electronic Circuits" value={title} onChange={(e) => setTitle(e.target.value)} className="input w-full" />
        <div className="flex gap-2">
          <select aria-label="Difficulty" value={difficulty} onChange={(e) => setDifficulty(Number(e.target.value))} className="input flex-1">
            {[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>Difficulty {d}{d === 1 ? ' (easy)' : d === 5 ? ' (hard)' : ''}</option>)}
          </select>
          <button disabled={busy || !title.trim()} className="btn-primary">Add</button>
        </div>
      </form>
      {courses.map((c) => <CourseCard key={c.id} c={c} client={client} busy={busy} act={act} />)}
      {courses.length > 0 && <p className="text-xs text-muted">Tap a topic to mark it studied, then mastered. Weak topics are planned first.</p>}
    </div>
  );
}

function CourseCard({ c, client, busy, act }: { c: Course; client: PlannerApi; busy: boolean; act: Props['act'] }) {
  const [topic, setTopic] = useState('');
  return (
    <div className="rounded-xl border border-line p-3 transition-colors hover:border-blue/30">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-ink">{c.title}</p>
          <p className="text-xs text-muted">{c.official ? 'Official course · ' : ''}Difficulty {c.difficulty} · {c.topics.length} topics</p>
        </div>
        {c.official ? <OfficialBadge /> : <button aria-label={`Delete ${c.title}`} onClick={() => confirm(`Delete ${c.title}, its topics and its deadlines?`) && act(() => client.removeCourse(c.id))} className="text-muted hover:text-error"><X size={15} /></button>}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {c.topics.map((t) => (
          <button
            key={t.id}
            disabled={busy}
            title={`${t.status}: tap to change`}
            onClick={() => act(() => client.updateTopic(t.id, STATUS_NEXT[t.status]))}
            className={`rounded-full px-2 py-0.5 text-xs font-medium transition-transform active:scale-95 ${STATUS_STYLE[t.status]}`}
          >
            {t.title}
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
        <input aria-label={`New topic in ${c.title}`} placeholder="Add a topic" value={topic} onChange={(e) => setTopic(e.target.value)} className="input flex-1 py-1 text-xs" />
        <button aria-label="Add topic" disabled={busy || !topic.trim()} className="btn-ghost"><Plus size={14} /></button>
      </form>}
    </div>
  );
}

function Deadlines({ client, plan, courses, assessments, busy, act }: Props) {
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
  if (!courses.length) return <p className="text-muted">Add a course first.</p>;
  const upcoming = assessments.filter((a) => a.date >= plan.today);
  return (
    <div className="space-y-4">
      <form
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
        <select aria-label="Course" value={course?.id} onChange={(e) => { setCourseId(e.target.value); setTopicIds([]); }} className="input w-full">
          {courses.filter((c) => !c.official).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <input aria-label="Title" placeholder="e.g. Circuits midterm" value={title} onChange={(e) => setTitle(e.target.value)} className="input w-full" />
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)} className="input min-w-0 capitalize">
            {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <input aria-label="Share of the grade, percent" type="number" min={0} max={100} placeholder="% of grade" value={weight} onChange={(e) => setWeight(e.target.value)} className="input min-w-0" />
        </div>
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <input aria-label="Date" type="date" value={date} min={plan.today} onChange={(e) => setDate(e.target.value)} className="input min-w-0" />
          <input aria-label="Start or deadline time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="input min-w-0" />
        </div>
        {course && course.topics.length > 0 && (
          <fieldset>
            <legend className="mb-1 text-xs text-muted">Topics it covers</legend>
            <div className="flex flex-wrap gap-1.5">
              {course.topics.map((t) => {
                const on = topicIds.includes(t.id);
                return (
                  <button
                    type="button"
                    key={t.id}
                    aria-pressed={on}
                    onClick={() => setTopicIds(on ? topicIds.filter((x) => x !== t.id) : [...topicIds, t.id])}
                    className={`rounded-full border px-2 py-0.5 text-xs font-medium transition-all active:scale-95 ${on ? 'border-blue bg-blue-pale text-blue' : 'border-line text-muted hover:border-blue/40 hover:text-ink'}`}
                  >
                    {t.title}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
        <button disabled={busy || !title.trim() || !date} className="btn-primary w-full">Add deadline</button>
      </form>
      <ul className="space-y-2">
        {upcoming.map((a) => (
          <li key={a.id} className="flex items-start justify-between gap-2 rounded-xl border border-line px-3 py-2 transition-colors hover:border-blue/30">
            <div>
              <p className="font-medium text-ink">{a.title}</p>
              <p className="text-xs text-muted"><span className="capitalize">{a.type}</span>{a.weightPercent != null ? ` (${a.weightPercent}%)` : ''} · {dayLabel(a.date)}{a.time ? ` · ${a.time}` : ''} · {courses.find((c) => c.id === a.courseId)?.title}</p>
            </div>
            {a.official ? <OfficialBadge /> : <button aria-label={`Delete ${a.title}`} onClick={() => act(() => client.removeAssessment(a.id))} className="text-muted hover:text-error"><X size={15} /></button>}
          </li>
        ))}
        {!upcoming.length && <p className="text-muted">No upcoming exams or deadlines.</p>}
      </ul>
    </div>
  );
}

function Timetable({ client, fixed, busy, act }: Props) {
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
        <input aria-label="Class name" placeholder="Weekly class, e.g. Circuits lab" value={title} onChange={(e) => setTitle(e.target.value)} className="input w-full" />
        <div className="grid grid-cols-[1fr_6rem_6rem] gap-2">
          <select aria-label="Day" value={day} onChange={(e) => setDay(Number(e.target.value))} className="input min-w-0">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{WEEKDAYS[d]}</option>)}
          </select>
          <input aria-label="Starts" type="time" value={start} onChange={(e) => setStart(e.target.value)} className="input min-w-0 px-2" />
          <input aria-label="Ends" type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="input min-w-0 px-2" />
        </div>
        <label className="flex items-center justify-between gap-2 text-xs text-muted">Travel each way (min)
          <select aria-label="Travel each way" value={travel} onChange={(e) => setTravel(Number(e.target.value))} className="input w-24 py-1">
            {[0, 10, 15, 20, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <button disabled={busy || !title.trim() || start >= end} className="btn-primary w-full">Add class</button>
      </form>
      <ul className="space-y-2">
        {weekly.map((f) => (
          <li key={f.id} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 transition-colors hover:border-blue/30">
            <span><b className="font-medium text-ink">{WEEKDAYS[f.weekday!]}</b> <span className="font-mono text-xs text-muted">{f.start}–{f.end}</span> {f.title}{f.travelMinutes ? <span className="text-xs text-muted"> · +{f.travelMinutes} min travel</span> : null}</span>
            {f.official ? <OfficialBadge /> : <button aria-label={`Delete ${f.title}`} onClick={() => act(() => client.removeFixedEvent(f.id))} className="text-muted hover:text-error"><X size={15} /></button>}
          </li>
        ))}
        {!weekly.length && <p className="text-muted">No classes yet. Sessions are never planned over a class.</p>}
      </ul>
    </div>
  );
}

function Hours({ client, plan, busy, act }: Props) {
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
        <label className="text-xs text-muted">From<input type="time" value={f.startTime} onChange={(e) => set('startTime', e.target.value)} className="input mt-1 w-full" /></label>
        <label className="text-xs text-muted">Until<input type="time" value={f.endTime} onChange={(e) => set('endTime', e.target.value)} className="input mt-1 w-full" /></label>
        <label className="text-xs text-muted">Most per day (min)<input type="number" min={30} max={720} step={10} value={f.dailyMinutes} onChange={(e) => set('dailyMinutes', Number(e.target.value))} className="input mt-1 w-full" /></label>
        <label className="text-xs text-muted">Session length (min)<input type="number" min={15} max={180} step={5} value={f.sessionMinutes} onChange={(e) => set('sessionMinutes', Number(e.target.value))} className="input mt-1 w-full" /></label>
        <label className="text-xs text-muted">Break (min)<input type="number" min={0} max={60} step={5} value={f.breakMinutes} onChange={(e) => set('breakMinutes', Number(e.target.value))} className="input mt-1 w-full" /></label>
        <label className="text-xs text-muted">Plan ahead (days)<input type="number" min={1} max={28} value={f.horizonDays} onChange={(e) => set('horizonDays', Number(e.target.value))} className="input mt-1 w-full" /></label>
      </div>
      <fieldset>
        <legend className="mb-1 text-xs text-muted">Days off</legend>
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = f.daysOff.includes(d);
            return (
              <button type="button" key={d} aria-pressed={on} onClick={() => set('daysOff', on ? f.daysOff.filter((x) => x !== d) : [...f.daysOff, d])}
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all active:scale-95 ${on ? 'border-blue bg-blue-pale text-blue' : 'border-line text-muted hover:border-blue/40 hover:text-ink'}`}>
                {WEEKDAYS[d]}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-xs text-muted">Free evenings (nothing after the time below)</legend>
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = f.freeEvenings.includes(d);
            return (
              <button type="button" key={d} aria-pressed={on} onClick={() => set('freeEvenings', on ? f.freeEvenings.filter((x) => x !== d) : [...f.freeEvenings, d])}
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all active:scale-95 ${on ? 'border-blue bg-blue-pale text-blue' : 'border-line text-muted hover:border-blue/40 hover:text-ink'}`}>
                {WEEKDAYS[d]}
              </button>
            );
          })}
        </div>
        <label className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">Evening starts at
          <input type="time" value={f.eveningStart} onChange={(e) => set('eveningStart', e.target.value)} className="input w-28 py-1" />
        </label>
      </fieldset>
      <p className="text-xs text-muted">Time zone: {s.timezone}</p>
      <button disabled={busy} className="btn-primary w-full">Save and replan</button>
    </form>
  );
}

/** Marks rows that come from an official course: changed by its lecturers in My Courses, not here. */
function OfficialBadge() {
  return <span title="From My Courses: your lecturers keep this up to date" className="shrink-0 rounded-full bg-blue-pale px-2 py-0.5 text-[11px] font-medium text-blue">Official</span>;
}

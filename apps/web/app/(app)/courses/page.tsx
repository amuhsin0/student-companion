'use client';

import { ArrowLeft, Bot, CalendarDays, Download, FileText, GraduationCap, Megaphone, Plus, Trash2, Undo2, Upload, Users, X } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/auth';
import {
  coursesApi,
  type CourseDetail, type CoursesApi, type CourseSummary, type EnrollResult, type MyRole, type TopicStatus,
} from '@/lib/courses';
import { dayLabel, messageOf, WEEKDAYS } from '@/lib/planner';
import { documentsApi, fileSize, type CourseDocument, type DocumentsApi } from '@/lib/tutor';

const TYPES = ['final', 'midterm', 'quiz', 'lab', 'assignment', 'project', 'report'];
const KINDS = ['lecture', 'lab', 'tutorial', 'seminar'];
const ROLE_LABEL: Record<MyRole, string> = { admin: 'Admin', lecturer: 'Teaching', student: 'Enrolled' };
const STATUS_NEXT: Record<TopicStatus, TopicStatus> = { new: 'studied', studied: 'mastered', mastered: 'new' };
const STATUS_STYLE: Record<TopicStatus, string> = {
  new: 'bg-bg-subtle text-muted',
  studied: 'bg-blue-pale text-blue',
  mastered: 'bg-success/15 text-success',
};

interface Me { memberships: { role: string; university: { id: string; kind?: string } }[] }

export default function CoursesPage() {
  const [me, setMe] = useState<{ uni: string; admin: boolean; personal: boolean } | null | undefined>(undefined);
  useEffect(() => {
    api<Me>('/me')
      .then((m) => {
        const uni = m.memberships[0]?.university.id;
        if (!uni) return setMe(null);
        const roles = m.memberships.filter((x) => x.university.id === uni).map((x) => x.role);
        setMe({ uni, admin: roles.includes('UNIVERSITY_ADMIN') || roles.includes('DEPARTMENT_ADMIN'), personal: m.memberships[0]?.university.kind === 'personal' });
      })
      .catch(() => setMe(null));
  }, []);

  if (me === undefined) return <p className="text-sm text-muted" role="status">Loading your courses…</p>;
  if (me === null) return <p className="text-sm text-muted">You are not a member of a university yet, so there are no courses to show.</p>;
  return <Courses uni={me.uni} admin={me.admin} personal={me.personal} />;
}

function Courses({ uni, admin, personal }: { uni: string; admin: boolean; personal: boolean }) {
  const client = useMemo(() => coursesApi(uni), [uni]);
  const docs = useMemo(() => documentsApi(uni), [uni]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  // A notification links to /courses?course=<id>: open that course.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('course');
    if (id) {
      setOpen(id);
      window.history.replaceState(null, '', '/courses');
    }
  }, []);

  const run = useCallback(async <T,>(fn: () => Promise<T>) => {
    setBusy(true);
    setError(null);
    try {
      const out = await fn();
      setTick((t) => t + 1);
      return out;
    } catch (e) {
      setError(messageOf(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);

  return (
    <>
      {error && (
        <p className="mb-4 flex items-center gap-2 rounded-lg border border-error/40 bg-error/10 px-4 py-3 text-sm text-ink" role="alert">
          <Undo2 size={15} className="text-error" aria-hidden /> {error}
        </p>
      )}
      {open ? (
        <Detail id={open} personal={personal} client={client} docs={docs} run={run} busy={busy} tick={tick} onBack={() => setOpen(null)} />
      ) : (
        <List client={client} admin={admin} personal={personal} run={run} busy={busy} tick={tick} onOpen={setOpen} />
      )}
    </>
  );
}

type Run = <T>(fn: () => Promise<T>) => Promise<T | undefined>;

// ---- The list -------------------------------------------------------------------------------

function List({ client, admin, personal, run, busy, tick, onOpen }: { client: CoursesApi; admin: boolean; personal: boolean; run: Run; busy: boolean; tick: number; onOpen: (id: string) => void }) {
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    client.list(archived).then(setCourses).catch(() => setCourses([]));
  }, [client, archived, tick]);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">My Courses</h1>
          <p className="mt-1 text-sm text-muted">
            {personal ? 'Your own courses: add the subjects you study, their topics, exams and materials. My Planner plans around them and the AI Tutor answers from your files.' : admin ? 'Your university’s courses. Lecturers keep topics, exams and the timetable up to date; enrolled students get them in My Planner.' : 'The courses you are enrolled on or teach. Their exams and classes appear in My Planner by themselves.'}
          </p>
        </div>
        <div className="flex gap-2">
          {admin && (
            <button onClick={() => setArchived(!archived)} aria-pressed={archived} className="btn-ghost px-3 py-1.5 text-sm">
              {archived ? 'Show current' : 'Show archived'}
            </button>
          )}
          {admin && !creating && <button onClick={() => setCreating(true)} className="btn-primary"><Plus size={15} aria-hidden />New course</button>}
        </div>
      </div>

      {creating && <NewCourse client={client} run={run} busy={busy} onDone={(id) => { setCreating(false); if (id) onOpen(id); }} />}

      {courses === null ? (
        <p className="text-sm text-muted" role="status">Loading…</p>
      ) : courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface px-6 py-14 text-center">
          <GraduationCap size={28} className="mx-auto mb-3 text-muted" aria-hidden />
          <p className="font-medium text-ink">{archived ? 'No archived courses.' : 'No courses yet.'}</p>
          <p className="mt-1 text-sm text-muted">{personal ? 'Add a subject you study, such as Biology or Maths.' : admin ? 'Create one, then add its lecturers and students.' : 'When your university enrols you on a course, it shows up here.'}</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {courses.map((c) => (
            <button key={c.id} onClick={() => onOpen(c.id)} className="flex flex-col rounded-2xl border border-line bg-surface p-5 text-left hover:border-blue">
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-blue">{c.code}</span>
                {!personal && <span className="rounded-full bg-bg-subtle px-2 py-0.5 text-[11px] text-muted">{ROLE_LABEL[c.myRole]}</span>}
              </div>
              <p className="mt-1 text-lg font-semibold text-ink">{c.title}</p>
              <p className="text-sm text-muted">{[c.term, c.department].filter(Boolean).join(' · ')}</p>
              {c.description && <p className="mt-2 line-clamp-2 text-sm text-muted">{c.description}</p>}
              <p className="mt-auto pt-4 text-xs text-muted">
                {c.topics} topic{c.topics === 1 ? '' : 's'}{c.myRole !== 'student' ? ` · ${c.students} student${c.students === 1 ? '' : 's'}` : ''}
              </p>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function NewCourse({ client, run, busy, onDone }: { client: CoursesApi; run: Run; busy: boolean; onDone: (id?: string) => void }) {
  const [f, setF] = useState({ code: '', title: '', term: '', difficulty: 3, departmentId: '' });
  const [departments, setDepartments] = useState<{ id: string; name: string; code: string }[]>([]);
  useEffect(() => {
    client.departments().then((d) => { setDepartments(d); setF((x) => ({ ...x, departmentId: x.departmentId || d[0]?.id || '' })); }).catch(() => {});
  }, [client]);

  return (
    <form
      className="mb-6 grid gap-3 rounded-2xl border border-line bg-surface p-5 sm:grid-cols-2 lg:grid-cols-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const c = await run(() => client.create({ code: f.code, title: f.title, term: f.term, difficulty: f.difficulty, departmentId: f.departmentId || null }));
        if (c) onDone(c.id);
      }}
    >
      <input aria-label="Code" placeholder="Code, e.g. EE201" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className="input" />
      <input aria-label="Title" placeholder="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className="input lg:col-span-2" />
      <input aria-label="Term" placeholder="Term, e.g. 2026 Fall" value={f.term} onChange={(e) => setF({ ...f, term: e.target.value })} className="input" />
      <select aria-label="Department" value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })} className="input">
        <option value="">No department</option>
        {departments.map((d) => <option key={d.id} value={d.id}>{d.code} · {d.name}</option>)}
      </select>
      <select aria-label="Difficulty" value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: Number(e.target.value) })} className="input">
        {[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>Difficulty {d}</option>)}
      </select>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-6">
        <button disabled={busy || !f.code.trim() || !f.title.trim() || !f.term.trim()} className="btn-primary">Create course</button>
        <button type="button" onClick={() => onDone()} className="btn-ghost px-3 py-1.5 text-sm">Cancel</button>
      </div>
    </form>
  );
}

// ---- One course -----------------------------------------------------------------------------

function Detail({ id, personal, client, docs, run, busy, tick, onBack }: { id: string; personal: boolean; client: CoursesApi; docs: DocumentsApi; run: Run; busy: boolean; tick: number; onBack: () => void }) {
  const [c, setC] = useState<CourseDetail | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    client.get(id).then(setC).catch(() => setMissing(true));
  }, [client, id, tick]);

  if (missing) return <p className="text-sm text-muted">This course is not available to you. <button onClick={onBack} className="text-blue underline">Back to courses</button></p>;
  if (!c) return <p className="text-sm text-muted" role="status">Loading…</p>;
  const topicName = (tid: string) => c.topics.find((t) => t.id === tid)?.title;

  return (
    <>
      <button onClick={onBack} className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft size={15} aria-hidden />All courses</button>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-sm font-semibold text-blue">{c.code}</p>
          <h1 className="text-2xl font-semibold text-ink">{c.title}</h1>
          <p className="mt-1 text-sm text-muted">{[c.term, c.department?.name, `difficulty ${c.difficulty} of 5`].filter(Boolean).join(' · ')}</p>
          {c.lecturers.length > 0 && <p className="mt-1 text-sm text-muted">Taught by {c.lecturers.map((l) => l.displayName ?? l.email).join(', ')}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {c.myRole === 'student' && <Link href="/planner" className="btn-ghost px-3 py-1.5 text-sm"><CalendarDays size={15} aria-hidden />Open My Planner</Link>}
          {c.myRole === 'admin' && (
            <button disabled={busy} onClick={() => run(() => client.update(c.id, { archived: !c.archived }))} className="btn-ghost px-3 py-1.5 text-sm">
              {c.archived ? 'Restore course' : 'Archive course'}
            </button>
          )}
        </div>
      </div>

      {c.archived && <p className="mb-4 rounded-lg bg-warning/10 px-4 py-3 text-sm text-ink">Archived: students no longer get this course in My Planner.</p>}
      {c.canEdit ? <Description c={c} client={client} run={run} busy={busy} /> : c.description && <p className="mb-6 max-w-3xl whitespace-pre-wrap text-sm text-ink">{c.description}</p>}

      <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-2">
        <Section title="Topics" hint={c.myRole === 'student' ? 'Tap a topic to mark how far you are: new, studied, mastered. My Planner plans by it.' : 'In teaching order. Students mark their own progress on each.'}>
          <div className="flex flex-wrap gap-1.5 p-4">
            {c.topics.map((t) =>
              c.myRole === 'student' ? (
                <button key={t.id} disabled={busy} onClick={() => run(() => client.setStatus(t.id, STATUS_NEXT[t.status ?? 'new']))} title={`${t.status}: tap to change`} className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLE[t.status ?? 'new']}`}>
                  {t.title}
                </button>
              ) : (
                <span key={t.id} className="inline-flex items-center gap-1 rounded-full bg-bg-subtle px-2.5 py-1 text-xs text-ink">
                  {t.title}
                  {c.canEdit && <button aria-label={`Remove topic ${t.title}`} onClick={() => confirm(`Remove ${t.title}? Students lose their progress on it.`) && run(() => client.removeTopic(c.id, t.id))} className="text-muted hover:text-error"><X size={12} /></button>}
                </span>
              ),
            )}
            {!c.topics.length && <p className="text-sm text-muted">No topics yet.</p>}
          </div>
          {c.canEdit && <AddTopic onAdd={(title) => run(() => client.addTopic(c.id, title))} busy={busy} />}
        </Section>

        <Section title="Exams and deadlines" hint={c.myRole === 'student' ? 'My Planner builds your study sessions towards these.' : 'Enrolled students’ plans update as soon as you save.'}>
          <ul className="divide-y divide-line">
            {c.assessments.map((a) => (
              <li key={a.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink">{a.title}</p>
                  <p className="text-xs text-muted">
                    <span className="capitalize">{a.type}</span>{a.weightPercent != null ? ` · ${a.weightPercent}% of the grade` : ''} · {dayLabel(a.date)}{a.time ? ` · ${a.time}` : ''}
                  </p>
                  {a.topicIds.length > 0 && <p className="mt-0.5 text-xs text-muted">Covers {a.topicIds.map(topicName).filter(Boolean).join(', ')}</p>}
                </div>
                {c.canEdit && <button aria-label={`Delete ${a.title}`} onClick={() => run(() => client.removeAssessment(c.id, a.id))} className="text-muted hover:text-error"><Trash2 size={14} /></button>}
              </li>
            ))}
            {!c.assessments.length && <li className="px-4 py-3 text-sm text-muted">Nothing scheduled yet.</li>}
          </ul>
          {c.canEdit && <AddAssessment c={c} client={client} run={run} busy={busy} />}
        </Section>

        <Section title="Materials" hint={c.canEdit ? 'PDF, text or Markdown, up to 15 MB. Students are notified; the AI Tutor answers from those marked for it.' : 'Files from your lecturers. The AI Tutor answers from these and shows the page it used.'}>
          <Materials courseId={c.id} canEdit={c.canEdit} docs={docs} run={run} busy={busy} tick={tick} />
          <TutorSetting c={c} client={client} run={run} busy={busy} />
        </Section>

        <Section title="Timetable" hint="Weekly classes. My Planner keeps these hours free.">
          <ul className="divide-y divide-line">
            {c.sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <b className="w-10 font-medium text-ink">{WEEKDAYS[s.weekday]}</b>
                <span className="font-mono text-xs text-muted">{s.start}–{s.end}</span>
                <span className="flex-1 capitalize text-ink">{s.kind}{s.location ? <span className="normal-case text-muted"> · {s.location}</span> : null}</span>
                {c.canEdit && <button aria-label={`Delete ${s.kind} on ${WEEKDAYS[s.weekday]}`} onClick={() => run(() => client.removeSession(c.id, s.id))} className="text-muted hover:text-error"><Trash2 size={14} /></button>}
              </li>
            ))}
            {!c.sessions.length && <li className="px-4 py-3 text-sm text-muted">No classes yet.</li>}
          </ul>
          {c.canEdit && <AddSession onAdd={(s) => run(() => client.addSession(c.id, s))} busy={busy} />}
        </Section>

        {c.students && !personal && (
          <Section title={`People · ${c.students.length} student${c.students.length === 1 ? '' : 's'}`} hint={c.canEnroll ? 'Enrol members of the university by email.' : 'Only an admin can change who is enrolled.'}>
            <ul className="max-h-72 divide-y divide-line overflow-y-auto">
              {[...c.lecturers.map((p) => ({ ...p, role: 'Lecturer' })), ...c.students.map((p) => ({ ...p, role: 'Student' }))].map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <Users size={14} className="text-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-ink">{p.displayName ?? p.email}<span className="text-muted"> · {p.email}</span></span>
                  <span className="text-xs text-muted">{p.role}</span>
                  {c.canEnroll && <button aria-label={`Unenrol ${p.email}`} onClick={() => confirm(`Unenrol ${p.email}?`) && run(() => client.unenroll(c.id, p.id))} className="text-muted hover:text-error"><X size={14} /></button>}
                </li>
              ))}
            </ul>
            {c.canEnroll && <Enroll c={c} client={client} run={run} busy={busy} />}
          </Section>
        )}

        {c.canEdit && !personal && (
          <Section title="Announcement" hint={`Sent as a notification to the ${c.students?.length ?? 0} student${c.students?.length === 1 ? '' : 's'} on this course.`}>
            <Announce c={c} client={client} run={run} busy={busy} />
          </Section>
        )}
      </div>
    </>
  );
}

function Announce({ c, client, run, busy }: { c: CourseDetail; client: CoursesApi; run: Run; busy: boolean }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sent, setSent] = useState<number | null>(null);
  return (
    <form
      className="space-y-2 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await run(() => client.announce(c.id, { title: title.trim(), body: body.trim() }));
        if (r) { setSent(r.sent); setTitle(''); setBody(''); }
      }}
    >
      <input aria-label="Announcement title" placeholder="Title, such as Lab moved to B12" value={title} maxLength={160} onChange={(e) => { setTitle(e.target.value); setSent(null); }} className="input w-full" />
      <textarea aria-label="Announcement message" placeholder="Message" value={body} maxLength={4000} rows={3} onChange={(e) => { setBody(e.target.value); setSent(null); }} className="input w-full" />
      <div className="flex items-center gap-3">
        <button disabled={busy || !title.trim() || !body.trim()} className="btn-primary"><Megaphone size={15} aria-hidden />Send</button>
        {sent !== null && <p className="text-xs text-success" role="status">Sent to {sent} student{sent === 1 ? '' : 's'}.</p>}
      </div>
    </form>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="border-b border-line px-4 py-3">
        <h2 className="font-semibold text-ink">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Description({ c, client, run, busy }: { c: CourseDetail; client: CoursesApi; run: Run; busy: boolean }) {
  const [text, setText] = useState(c.description);
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <div className="mb-6 max-w-3xl">
        {c.description ? <p className="whitespace-pre-wrap text-sm text-ink">{c.description}</p> : <p className="text-sm text-muted">No description yet.</p>}
        <button onClick={() => { setText(c.description); setEditing(true); }} className="mt-1 text-xs text-blue hover:underline">Edit description</button>
      </div>
    );
  }
  return (
    <form className="mb-6 max-w-3xl space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => client.update(c.id, { description: text }))) setEditing(false); }}>
      <textarea aria-label="Description" value={text} onChange={(e) => setText(e.target.value)} rows={4} className="input w-full" />
      <div className="flex gap-2">
        <button disabled={busy} className="btn-primary">Save</button>
        <button type="button" onClick={() => setEditing(false)} className="btn-ghost px-3 py-1.5 text-sm">Cancel</button>
      </div>
    </form>
  );
}

function AddTopic({ onAdd, busy }: { onAdd: (title: string) => Promise<unknown>; busy: boolean }) {
  const [title, setTitle] = useState('');
  return (
    <form className="flex gap-2 border-t border-line p-3" onSubmit={async (e) => { e.preventDefault(); if (await onAdd(title.trim())) setTitle(''); }}>
      <input aria-label="New topic" placeholder="Add a topic" value={title} onChange={(e) => setTitle(e.target.value)} className="input flex-1" />
      <button disabled={busy || !title.trim()} className="btn-primary"><Plus size={15} aria-hidden />Add</button>
    </form>
  );
}

function AddAssessment({ c, client, run, busy }: { c: CourseDetail; client: CoursesApi; run: Run; busy: boolean }) {
  const blank = { title: '', type: 'midterm', date: '', time: '', weight: '', topicIds: [] as string[] };
  const [f, setF] = useState(blank);
  return (
    <form
      className="space-y-2 border-t border-line p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(() => client.addAssessment(c.id, { title: f.title.trim(), type: f.type, date: f.date, time: f.time || null, weightPercent: f.weight === '' ? null : Number(f.weight), topicIds: f.topicIds }));
        if (ok) setF(blank);
      }}
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <input aria-label="Title" placeholder="Title, e.g. Midterm" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className="input col-span-2" />
        <select aria-label="Type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className="input capitalize">
          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <input aria-label="Share of the grade, percent" type="number" min={0} max={100} placeholder="% of grade" value={f.weight} onChange={(e) => setF({ ...f, weight: e.target.value })} className="input" />
        <input aria-label="Date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className="input col-span-1" />
        <input aria-label="Time" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} className="input col-span-1" />
      </div>
      {c.topics.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted">Covers:</span>
          {c.topics.map((t) => {
            const on = f.topicIds.includes(t.id);
            return (
              <button type="button" key={t.id} aria-pressed={on} onClick={() => setF({ ...f, topicIds: on ? f.topicIds.filter((x) => x !== t.id) : [...f.topicIds, t.id] })}
                className={`rounded-full border px-2 py-0.5 text-xs ${on ? 'border-blue bg-blue-pale text-blue' : 'border-line text-muted'}`}>
                {t.title}
              </button>
            );
          })}
        </div>
      )}
      <button disabled={busy || !f.title.trim() || !f.date} className="btn-primary"><Plus size={15} aria-hidden />Add</button>
    </form>
  );
}

function AddSession({ onAdd, busy }: { onAdd: (s: { kind: string; weekday: number; start: string; end: string; location: string | null }) => Promise<unknown>; busy: boolean }) {
  const [f, setF] = useState({ kind: 'lecture', weekday: 1, start: '09:00', end: '10:30', location: '' });
  return (
    <form className="grid grid-cols-2 gap-2 border-t border-line p-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void onAdd({ ...f, location: f.location.trim() || null }); }}>
      <select aria-label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} className="input capitalize">
        {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
      </select>
      <select aria-label="Day" value={f.weekday} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })} className="input">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{WEEKDAYS[d]}</option>)}
      </select>
      <input aria-label="Start" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} className="input" />
      <input aria-label="End" type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} className="input" />
      <input aria-label="Room" placeholder="Room" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} className="input" />
      <button disabled={busy || f.start >= f.end} className="btn-primary"><Plus size={15} aria-hidden />Add</button>
    </form>
  );
}

function Enroll({ c, client, run, busy }: { c: CourseDetail; client: CoursesApi; run: Run; busy: boolean }) {
  const [text, setText] = useState('');
  const [role, setRole] = useState<'STUDENT' | 'LECTURER'>('STUDENT');
  const [result, setResult] = useState<EnrollResult | null>(null);
  const emails = text.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return (
    <form
      className="space-y-2 border-t border-line p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await run(() => client.enroll(c.id, emails, role));
        if (r) { setResult(r); setText(''); }
      }}
    >
      <textarea aria-label="Emails to enrol" placeholder="Emails, separated by spaces, commas or new lines" value={text} onChange={(e) => setText(e.target.value)} rows={3} className="input w-full text-sm" />
      <div className="flex items-center gap-2">
        <select aria-label="Enrol as" value={role} onChange={(e) => setRole(e.target.value as 'STUDENT' | 'LECTURER')} className="input">
          <option value="STUDENT">as students</option>
          <option value="LECTURER">as lecturers</option>
        </select>
        <button disabled={busy || !emails.length} className="btn-primary">Enrol {emails.length || ''}</button>
      </div>
      {result && (
        <p className="text-xs text-muted" role="status">
          {[
            result.added.length ? `Enrolled ${result.added.length}.` : '',
            result.already.length ? `${result.already.length} already enrolled.` : '',
            result.notMembers.length ? `Not members of the university: ${result.notMembers.join(', ')}. Add them under members first.` : '',
          ].filter(Boolean).join(' ') || 'Nothing to do.'}
        </p>
      )}
    </form>
  );
}

function Materials({ courseId, canEdit, docs, run, busy, tick }: { courseId: string; canEdit: boolean; docs: DocumentsApi; run: Run; busy: boolean; tick: number }) {
  const [list, setList] = useState<CourseDocument[] | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [formKey, setFormKey] = useState(0);
  useEffect(() => {
    docs.list(courseId).then(setList).catch(() => setList([]));
  }, [docs, courseId, tick]);

  return (
    <>
      <ul className="max-h-80 divide-y divide-line overflow-y-auto">
        {list?.map((d) => (
          <li key={d.id} className="flex items-start gap-3 px-4 py-3">
            <FileText size={16} className={`mt-0.5 shrink-0 ${d.status === 'failed' ? 'text-error' : 'text-muted'}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">{d.title}</p>
              <p className="text-xs text-muted">
                {d.status === 'failed' ? <span className="text-error">{d.error}</span> : <>{d.pageCount} page{d.pageCount === 1 ? '' : 's'} · {fileSize(d.size)}{canEdit && !d.aiEnabled ? ' · hidden from the AI Tutor' : ''}</>}
              </p>
            </div>
            {canEdit && d.status === 'ready' && (
              <button
                disabled={busy}
                onClick={() => run(() => docs.update(d.id, { aiEnabled: !d.aiEnabled }))}
                aria-pressed={d.aiEnabled}
                aria-label={`AI Tutor may use ${d.title}`}
                title={d.aiEnabled ? 'The AI Tutor may use this. Click to hide it from the tutor.' : 'Hidden from the AI Tutor. Click to let it use this.'}
                className={`rounded-md p-1 ${d.aiEnabled ? 'text-blue' : 'text-muted/50'} hover:bg-bg-subtle`}
              >
                <Bot size={15} />
              </button>
            )}
            <button aria-label={`Download ${d.title}`} onClick={() => run(() => docs.download(d))} className="rounded-md p-1 text-muted hover:bg-bg-subtle hover:text-ink"><Download size={15} /></button>
            {canEdit && <button aria-label={`Delete ${d.title}`} onClick={() => confirm(`Delete ${d.title}? The AI Tutor's old answers keep their quotes but lose the link.`) && run(() => docs.remove(d.id))} className="rounded-md p-1 text-muted hover:bg-bg-subtle hover:text-error"><Trash2 size={15} /></button>}
          </li>
        ))}
        {list && !list.length && <li className="px-4 py-3 text-sm text-muted">{canEdit ? 'No materials yet. Upload lecture notes or slides as PDF.' : 'No materials yet.'}</li>}
        {!list && <li className="px-4 py-3 text-sm text-muted" role="status">Loading…</li>}
      </ul>
      {canEdit && (
        <form
          key={formKey}
          className="flex flex-wrap items-center gap-2 border-t border-line p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!file) return;
            const r = await run(() => docs.upload(courseId, file, title.trim() || undefined));
            if (r) { setFile(null); setTitle(''); setFormKey((k) => k + 1); }
          }}
        >
          <input aria-label="File to upload" type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="min-w-0 flex-1 text-sm text-muted file:mr-2 file:rounded-md file:border-0 file:bg-bg-subtle file:px-2.5 file:py-1.5 file:text-sm file:text-ink" />
          <input aria-label="Title (optional)" placeholder="Title (optional)" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className="input w-40 flex-1" />
          <button disabled={busy || !file} className="btn-primary"><Upload size={15} aria-hidden />{busy && file ? 'Reading…' : 'Upload'}</button>
        </form>
      )}
    </>
  );
}

const TUTOR_SETTINGS = [
  { id: 'open', label: 'Any explanation', about: 'Students choose how the tutor explains.' },
  { id: 'hints', label: 'Hints only', about: 'The tutor guides without giving answers or full solutions.' },
  { id: 'off', label: 'Off', about: 'The tutor does not use this course or its materials.' },
] as const;

/** How the AI Tutor treats this course. Its staff choose; students see the setting when it is not the default. */
function TutorSetting({ c, client, run, busy }: { c: { id: string; tutorMode: 'open' | 'hints' | 'off'; canEdit: boolean }; client: { update: (id: string, b: { tutorMode: 'open' | 'hints' | 'off' }) => Promise<unknown> }; run: Run; busy: boolean }) {
  if (!c.canEdit) {
    if (c.tutorMode === 'open') return null;
    return <p className="border-t border-line px-4 py-2.5 text-xs text-muted">{c.tutorMode === 'hints' ? 'For this course, the AI Tutor gives hints only.' : 'The AI Tutor is turned off for this course.'}</p>;
  }
  return (
    <fieldset className="border-t border-line px-4 py-3">
      <legend className="text-sm font-medium text-ink">AI Tutor for this course</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {TUTOR_SETTINGS.map((t) => (
          <label key={t.id} title={t.about} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${c.tutorMode === t.id ? 'border-blue bg-blue-pale text-blue' : 'border-line text-ink hover:bg-bg-subtle'}`}>
            <input type="radio" name={`tutor-${c.id}`} aria-label={t.label} value={t.id} className="sr-only" checked={c.tutorMode === t.id} disabled={busy} onChange={() => run(() => client.update(c.id, { tutorMode: t.id }))} />
            {t.label}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-muted">{TUTOR_SETTINGS.find((t) => t.id === c.tutorMode)?.about}</p>
    </fieldset>
  );
}

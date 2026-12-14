'use client';

import {
  ArrowLeft, ArrowRight, Bot, CalendarClock, CalendarDays, Check, Clock, Download, FileText, GraduationCap, ListChecks, Megaphone,
  PencilLine, Plus, Trash2, Upload, Users, X, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState, ErrorNote, IconTile, LoadingBlock, PageHeader, Skeleton, Star, cssVars, type Tone } from '@/components/ui';
import { getMe } from '@/lib/me';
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
  new: 'bg-bg-subtle text-muted ring-1 ring-line',
  studied: 'bg-blue-pale text-blue ring-1 ring-blue/20',
  mastered: 'bg-success/15 text-success ring-1 ring-success/25',
};
const SUBTITLE = 'Your courses, their topics, exams, timetable and materials.';

/** Each course keeps the same cover colour, picked from its code. */
const COVERS: Tone[] = ['navy', 'emerald', 'violet', 'blue', 'amber', 'indigo', 'rose', 'slate'];
const coverOf = (code: string) => COVERS[[...code].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % COVERS.length]!;

/** Whole days from today to a date (negative when it has passed). */
const daysUntil = (iso: string) => Math.round((Date.parse(iso + 'T00:00:00') - new Date(new Date().toDateString()).getTime()) / 86_400_000);

interface Me { memberships: { role: string; university: { id: string; kind?: string } }[] }

export default function CoursesPage() {
  const [me, setMe] = useState<{ uni: string; admin: boolean; personal: boolean } | null | undefined>(undefined);
  useEffect(() => {
    getMe<Me>()
      .then((m) => {
        const uni = m.memberships[0]?.university.id;
        if (!uni) return setMe(null);
        const roles = m.memberships.filter((x) => x.university.id === uni).map((x) => x.role);
        setMe({ uni, admin: roles.includes('UNIVERSITY_ADMIN') || roles.includes('DEPARTMENT_ADMIN'), personal: m.memberships[0]?.university.kind === 'personal' });
      })
      .catch(() => setMe(null));
  }, []);

  if (me === undefined) return <><PageHeader icon={GraduationCap} tone="emerald" title="My Courses" subtitle={SUBTITLE} /><CoursesLoading /></>;
  if (me === null) return <><PageHeader icon={GraduationCap} tone="emerald" title="My Courses" subtitle={SUBTITLE} /><EmptyState title="No courses yet" body="You are not a member of a university yet, so there are no courses to show." /></>;
  return <Courses uni={me.uni} admin={me.admin} personal={me.personal} />;
}

function CoursesLoading() {
  return (
    <div role="status" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <span className="sr-only">Loading your courses…</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="card overflow-hidden">
          <Skeleton className="h-24 rounded-none" />
          <div className="space-y-2 p-5"><Skeleton className="h-5 w-2/3" /><Skeleton className="h-4 w-1/2" /><Skeleton className="mt-4 h-3 w-1/3" /></div>
        </div>
      ))}
    </div>
  );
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
      {error && <div className="mb-4"><ErrorNote text={error} /></div>}
      {open ? (
        <Detail key={open} id={open} personal={personal} client={client} docs={docs} run={run} busy={busy} tick={tick} onBack={() => { setError(null); setOpen(null); }} />
      ) : (
        <List client={client} admin={admin} personal={personal} run={run} busy={busy} tick={tick} onOpen={(id) => { setError(null); setOpen(id); }} />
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

  const intro = personal
    ? 'Your own courses: add the subjects you study, their topics, exams and materials. My Planner plans around them and the AI Tutor answers from your files.'
    : admin
      ? 'Your university’s courses. Lecturers keep topics, exams and the timetable up to date; enrolled students get them in My Planner.'
      : 'The courses you are enrolled on or teach. Their exams and classes appear in My Planner by themselves.';
  const newCourse = <button onClick={() => setCreating(true)} className="btn-primary"><Plus size={15} aria-hidden />New course</button>;

  return (
    <>
      <PageHeader icon={GraduationCap} tone="emerald" title="My Courses" subtitle={intro}>
        {admin && (
          <button onClick={() => { setCourses(null); setArchived(!archived); }} aria-pressed={archived} className="btn-ghost">
            {archived ? 'Show current' : 'Show archived'}
          </button>
        )}
        {admin && !creating && newCourse}
      </PageHeader>

      {creating && <NewCourse client={client} run={run} busy={busy} onDone={(id) => { setCreating(false); if (id) onOpen(id); }} />}

      {courses === null ? (
        <CoursesLoading />
      ) : courses.length === 0 ? (
        <EmptyState
          title={archived ? 'No archived courses' : 'No courses yet'}
          body={personal ? 'Add a subject you study, such as Biology or Maths.' : admin ? 'Create one, then add its lecturers and students.' : 'When your university enrols you on a course, it shows up here.'}
          action={admin && !creating && !archived ? newCourse : undefined}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {courses.map((c, i) => (
            <button
              key={c.id}
              onClick={() => onOpen(c.id)}
              className="card msg-in group flex flex-col overflow-hidden text-left"
              style={{ animationDelay: `${Math.min(i, 9) * 55}ms` }}
            >
              <Cover tone={coverOf(c.code)} className="h-24 px-5 pt-4">
                <div className="relative flex items-start justify-between gap-2">
                  <span className="rounded-lg bg-white/20 px-2 py-0.5 font-mono text-xs font-bold tracking-wide ring-1 ring-white/25">{c.code}</span>
                  {!personal && <span className="rounded-full bg-black/15 px-2 py-0.5 text-[11px] font-semibold">{ROLE_LABEL[c.myRole]}</span>}
                </div>
              </Cover>
              <div className="flex flex-1 flex-col p-5 pt-4">
                <p className="text-lg font-semibold leading-snug text-ink">{c.title}</p>
                <p className="mt-0.5 text-sm text-muted">{[c.term, c.department].filter(Boolean).join(' · ')}</p>
                {c.description && <p className="mt-2 line-clamp-2 text-sm text-muted">{c.description}</p>}
                <div className="mt-auto flex items-center gap-4 pt-4 text-xs text-muted">
                  <span className="inline-flex items-center gap-1"><ListChecks size={13} aria-hidden />{c.topics} topic{c.topics === 1 ? '' : 's'}</span>
                  {c.myRole !== 'student' && <span className="inline-flex items-center gap-1"><Users size={13} aria-hidden />{c.students} student{c.students === 1 ? '' : 's'}</span>}
                  <ArrowRight size={15} aria-hidden className="arrow-nudge ml-auto text-blue opacity-60 transition-opacity group-hover:opacity-100" />
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** A course's coloured banner, with soft circles and a cap drawn in. */
function Cover({ tone, className = '', children }: { tone: Tone; className?: string; children: React.ReactNode }) {
  return (
    <div className={`tone-${tone} relative overflow-hidden text-white ${className}`}>
      <span aria-hidden className="absolute -right-8 -top-10 size-32 rounded-full bg-white/10" />
      <span aria-hidden className="absolute -bottom-12 right-20 size-24 rounded-full bg-white/10" />
      <span aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgb(255_255_255/0.18)_1px,transparent_0)] [background-size:14px_14px] opacity-60" />
      <GraduationCap aria-hidden size={70} strokeWidth={1.5} className="absolute -bottom-3 right-3 -rotate-12 text-white/25 transition-transform duration-500 motion-safe:group-hover:rotate-0 motion-safe:group-hover:scale-110" />
      <Star className="sparkle absolute right-24 top-4 size-3 text-white/70" style={cssVars({ '--t': '3s' })} />
      {children}
    </div>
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
      className="card fade-in mb-6 grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const c = await run(() => client.create({ code: f.code, title: f.title, term: f.term, difficulty: f.difficulty, departmentId: f.departmentId || null }));
        if (c) onDone(c.id);
      }}
    >
      <div className="flex items-center gap-2.5 sm:col-span-2 lg:col-span-6">
        <IconTile icon={Plus} tone="emerald" size="sm" />
        <h2 className="font-semibold text-ink">New course</h2>
      </div>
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
        <button disabled={busy || !f.code.trim() || !f.title.trim() || !f.term.trim()} className="btn-primary"><Check size={15} aria-hidden /> Create course</button>
        <button type="button" onClick={() => onDone()} className="btn-ghost">Cancel</button>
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

  const back = <button onClick={onBack} className="mb-4 inline-flex items-center gap-1.5 rounded-lg text-sm font-medium text-muted transition-colors hover:text-ink"><ArrowLeft size={15} aria-hidden />All courses</button>;
  if (missing) return <>{back}<EmptyState title="This course is not available to you" body="It may have been archived, or you are no longer enrolled on it." /></>;
  if (!c) return <>{back}<div role="status" className="space-y-4"><span className="sr-only">Loading the course…</span><Skeleton className="h-44 rounded-3xl" /><LoadingBlock rows={3} /></div></>;
  const topicName = (tid: string) => c.topics.find((t) => t.id === tid)?.title;
  const mastered = c.topics.filter((t) => t.status === 'mastered').length;
  const studied = c.topics.filter((t) => t.status === 'studied').length;
  const student = c.myRole === 'student';

  return (
    <>
      {back}
      <Cover tone={coverOf(c.code)} className="group mb-6 rounded-3xl p-6 shadow-[var(--shadow-md)] sm:p-7">
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0 max-w-2xl">
            <span className="rounded-lg bg-white/20 px-2 py-0.5 font-mono text-xs font-bold tracking-wide ring-1 ring-white/25">{c.code}</span>
            <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">{c.title}</h1>
            <p className="mt-1 text-sm text-white/80">{[c.term, c.department?.name, `difficulty ${c.difficulty} of 5`].filter(Boolean).join(' · ')}</p>
            {c.lecturers.length > 0 && <p className="mt-1 text-sm text-white/80">Taught by {c.lecturers.map((l) => l.displayName ?? l.email).join(', ')}</p>}
            {student && c.topics.length > 0 && (
              <div className="mt-4 max-w-sm">
                <div className="flex justify-between text-xs text-white/85"><span>{mastered} of {c.topics.length} topics mastered</span><span>{studied} studied</span></div>
                <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-white/20" role="img" aria-label={`${mastered} of ${c.topics.length} topics mastered, ${studied} studied`}>
                  <span className="bar-reveal h-full bg-white" style={{ width: `${(mastered / c.topics.length) * 100}%` }} />
                  <span className="bar-reveal h-full bg-white/50" style={cssVars({ width: `${(studied / c.topics.length) * 100}%`, '--d': '150ms' })} />
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {student && <Link href="/planner" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-[#172554] shadow-md transition-transform hover:-translate-y-0.5"><CalendarDays size={15} aria-hidden />Open My Planner</Link>}
            {c.myRole === 'admin' && (
              <button disabled={busy} onClick={() => run(() => client.update(c.id, { archived: !c.archived }))} className="rounded-xl bg-white/15 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/25 transition-colors hover:bg-white/25 disabled:opacity-60">
                {c.archived ? 'Restore course' : 'Archive course'}
              </button>
            )}
          </div>
        </div>
      </Cover>

      {c.archived && <p className="mb-4 rounded-2xl border border-warning/30 bg-gold-soft/60 px-4 py-3 text-sm text-ink">Archived: students no longer get this course in My Planner.</p>}
      {c.canEdit ? <Description c={c} client={client} run={run} busy={busy} /> : c.description && <p className="mb-6 max-w-3xl whitespace-pre-wrap text-sm leading-relaxed text-ink">{c.description}</p>}

      <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-2">
        <Section icon={ListChecks} tone="emerald" title="Topics" hint={student ? 'Tap a topic to mark how far you are: new, studied, mastered. My Planner plans by it.' : 'In teaching order. Students mark their own progress on each.'}>
          <div className="flex flex-wrap gap-1.5 p-4">
            {c.topics.map((t) =>
              student ? (
                <button key={t.id} disabled={busy} onClick={() => run(() => client.setStatus(t.id, STATUS_NEXT[t.status ?? 'new']))} title={`${t.status}: tap to change`} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-all active:scale-95 ${STATUS_STYLE[t.status ?? 'new']}`}>
                  {t.status === 'mastered' && <Check size={12} aria-hidden />}
                  {t.title}
                  <span className="sr-only"> ({t.status ?? 'new'})</span>
                </button>
              ) : (
                <span key={t.id} className="inline-flex items-center gap-1 rounded-full bg-bg-subtle px-2.5 py-1 text-xs text-ink ring-1 ring-line">
                  {t.title}
                  {c.canEdit && <button aria-label={`Remove topic ${t.title}`} onClick={() => confirm(`Remove ${t.title}? Students lose their progress on it.`) && run(() => client.removeTopic(c.id, t.id))} className="text-muted hover:text-error"><X size={12} /></button>}
                </span>
              ),
            )}
            {!c.topics.length && <p className="text-sm text-muted">No topics yet.</p>}
          </div>
          {student && c.topics.length > 0 && (
            <p className="flex flex-wrap gap-3 border-t border-line px-4 py-2.5 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-line" />New</span>
              <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-blue" />Studied</span>
              <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-success" />Mastered</span>
            </p>
          )}
          {c.canEdit && <AddTopic onAdd={(title) => run(() => client.addTopic(c.id, title))} busy={busy} />}
        </Section>

        <Section icon={CalendarClock} tone="amber" title="Exams and deadlines" hint={student ? 'My Planner builds your study sessions towards these.' : 'Enrolled students’ plans update as soon as you save.'}>
          <ul className="divide-y divide-line">
            {c.assessments.map((a) => {
              const d = daysUntil(a.date);
              const tone: Tone = d < 0 ? 'slate' : d <= 2 ? 'rose' : d <= 7 ? 'amber' : 'blue';
              const at = new Date(a.date + 'T00:00:00');
              return (
                <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                  <span aria-hidden className={`tone-${tone} grid w-11 shrink-0 place-items-center rounded-xl py-1 text-center text-white shadow-sm`}>
                    <span className="text-base font-bold leading-none">{at.getDate()}</span>
                    <span className="text-[10px] font-semibold uppercase">{at.toLocaleDateString('en-GB', { month: 'short' })}</span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">{a.title}</p>
                    <p className="text-xs text-muted">
                      <span className="capitalize">{a.type}</span>{a.weightPercent != null ? ` · ${a.weightPercent}% of the grade` : ''} · {dayLabel(a.date)}{a.time ? ` · ${a.time}` : ''}
                    </p>
                    {a.topicIds.length > 0 && <p className="mt-0.5 text-xs text-muted">Covers {a.topicIds.map(topicName).filter(Boolean).join(', ')}</p>}
                  </div>
                  {d >= 0 && d <= 7 && <span className={`chip shrink-0 ${d <= 2 ? 'bg-error/10 text-error' : 'bg-gold-soft text-gold-ink'}`}>{d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`}</span>}
                  {c.canEdit && <button aria-label={`Delete ${a.title}`} onClick={() => confirm(`Delete ${a.title}? Enrolled students’ plans change straight away.`) && run(() => client.removeAssessment(c.id, a.id))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error"><Trash2 size={14} /></button>}
                </li>
              );
            })}
            {!c.assessments.length && <li className="px-4 py-3 text-sm text-muted">Nothing scheduled yet.</li>}
          </ul>
          {c.canEdit && <AddAssessment c={c} client={client} run={run} busy={busy} />}
        </Section>

        <Section icon={FileText} tone="blue" title="Materials" hint={c.canEdit ? 'PDF, text or Markdown, up to 15 MB. Students are notified; the AI Tutor answers from those marked for it.' : 'Files from your lecturers. The AI Tutor answers from these and shows the page it used.'}>
          <Materials courseId={c.id} canEdit={c.canEdit} docs={docs} run={run} busy={busy} tick={tick} />
          <TutorSetting c={c} client={client} run={run} busy={busy} />
        </Section>

        <Section icon={Clock} tone="indigo" title="Timetable" hint="Weekly classes. My Planner keeps these hours free.">
          <ul className="divide-y divide-line">
            {c.sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <b className="w-11 shrink-0 rounded-lg bg-bg-subtle py-1 text-center text-xs font-semibold text-ink ring-1 ring-line">{WEEKDAYS[s.weekday]}</b>
                <span className="font-mono text-xs text-muted">{s.start}–{s.end}</span>
                <span className="flex-1 capitalize text-ink">{s.kind}{s.location ? <span className="normal-case text-muted"> · {s.location}</span> : null}</span>
                {c.canEdit && <button aria-label={`Delete ${s.kind} on ${WEEKDAYS[s.weekday]}`} onClick={() => confirm(`Delete the ${s.kind} on ${WEEKDAYS[s.weekday]} at ${s.start}?`) && run(() => client.removeSession(c.id, s.id))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error"><Trash2 size={14} /></button>}
              </li>
            ))}
            {!c.sessions.length && <li className="px-4 py-3 text-sm text-muted">No classes yet.</li>}
          </ul>
          {c.canEdit && <AddSession onAdd={(s) => run(() => client.addSession(c.id, s))} busy={busy} />}
        </Section>

        {c.students && !personal && (
          <Section icon={Users} tone="violet" title={`People · ${c.students.length} student${c.students.length === 1 ? '' : 's'}`} hint={c.canEnroll ? 'Enrol members of the university by email.' : 'Only an admin can change who is enrolled.'}>
            <ul className="max-h-72 divide-y divide-line overflow-y-auto">
              {[...c.lecturers.map((p) => ({ ...p, role: 'Lecturer' })), ...c.students.map((p) => ({ ...p, role: 'Student' }))].map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${p.role === 'Lecturer' ? 'tone-amber' : 'tone-navy'}`}>{(p.displayName ?? p.email).slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">{p.displayName ?? p.email}<span className="text-muted"> · {p.email}</span></span>
                  <span className={`chip ${p.role === 'Lecturer' ? 'bg-gold-soft text-gold-ink' : 'bg-bg-subtle text-muted'}`}>{p.role}</span>
                  {c.canEnroll && <button aria-label={`Unenrol ${p.email}`} onClick={() => confirm(`Unenrol ${p.email}?`) && run(() => client.unenroll(c.id, p.id))} className="rounded-lg p-1 text-muted transition-colors hover:bg-error/10 hover:text-error"><X size={14} /></button>}
                </li>
              ))}
            </ul>
            {c.canEnroll && <Enroll c={c} client={client} run={run} busy={busy} />}
          </Section>
        )}

        {c.canEdit && !personal && (
          <Section icon={Megaphone} tone="rose" title="Announcement" hint={`Sent as a notification to the ${c.students?.length ?? 0} student${c.students?.length === 1 ? '' : 's'} on this course.`}>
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
        {sent !== null && <p className="fade-in inline-flex items-center gap-1.5 text-xs font-medium text-success" role="status"><Check size={14} aria-hidden />Sent to {sent} student{sent === 1 ? '' : 's'}.</p>}
      </div>
    </form>
  );
}

function Section({ icon, tone, title, hint, children }: { icon: LucideIcon; tone: Tone; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <IconTile icon={icon} tone={tone} size="sm" />
        <div className="min-w-0">
          <h2 className="font-semibold text-ink">{title}</h2>
          {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
        </div>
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
        {c.description ? <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{c.description}</p> : <p className="text-sm text-muted">No description yet.</p>}
        <button onClick={() => { setText(c.description); setEditing(true); }} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-blue hover:underline"><PencilLine size={12} aria-hidden />Edit description</button>
      </div>
    );
  }
  return (
    <form className="mb-6 max-w-3xl space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => client.update(c.id, { description: text }))) setEditing(false); }}>
      <textarea aria-label="Description" value={text} onChange={(e) => setText(e.target.value)} rows={4} className="input w-full" />
      <div className="flex gap-2">
        <button disabled={busy} className="btn-primary">Save</button>
        <button type="button" onClick={() => setEditing(false)} className="btn-ghost">Cancel</button>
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
                className={`rounded-full border px-2 py-0.5 text-xs font-medium transition-all active:scale-95 ${on ? 'border-blue bg-blue-pale text-blue' : 'border-line text-muted hover:border-blue/40 hover:text-ink'}`}>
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
          <li key={d.id} className="flex items-center gap-3 px-4 py-3">
            <span aria-hidden className={`grid size-9 shrink-0 place-items-center rounded-xl ${d.status === 'failed' ? 'bg-error/10 text-error' : 'bg-blue-pale text-blue'}`}><FileText size={16} /></span>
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
                className={`rounded-lg p-1.5 transition-colors ${d.aiEnabled ? 'bg-ai/10 text-ai' : 'text-muted/50'} hover:bg-bg-subtle`}
              >
                <Bot size={15} />
              </button>
            )}
            <button aria-label={`Download ${d.title}`} onClick={() => run(() => docs.download(d))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg-subtle hover:text-ink"><Download size={15} /></button>
            {canEdit && <button aria-label={`Delete ${d.title}`} onClick={() => confirm(`Delete ${d.title}? The AI Tutor's old answers keep their quotes but lose the link.`) && run(() => docs.remove(d.id))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error"><Trash2 size={15} /></button>}
          </li>
        ))}
        {list && !list.length && <li className="px-4 py-3 text-sm text-muted">{canEdit ? 'No materials yet. Upload lecture notes or slides as PDF.' : 'No materials yet.'}</li>}
        {!list && <li className="space-y-2 px-4 py-3" role="status"><span className="sr-only">Loading materials…</span><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></li>}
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
          <input aria-label="File to upload" type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="min-w-0 flex-1 text-sm text-muted file:mr-2 file:cursor-pointer file:rounded-lg file:border-0 file:bg-blue-pale file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-blue" />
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
      <legend className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Bot size={15} className="text-ai" aria-hidden />AI Tutor for this course</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {TUTOR_SETTINGS.map((t) => (
          <label key={t.id} title={t.about} className={`cursor-pointer rounded-xl border px-3 py-1.5 text-sm font-medium transition-all has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue/40 ${c.tutorMode === t.id ? 'tone-violet border-transparent text-white shadow-sm' : 'border-line text-ink hover:bg-bg-subtle'}`}>
            <input type="radio" name={`tutor-${c.id}`} aria-label={t.label} value={t.id} className="sr-only" checked={c.tutorMode === t.id} disabled={busy} onChange={() => run(() => client.update(c.id, { tutorMode: t.id }))} />
            {t.label}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-muted">{TUTOR_SETTINGS.find((t) => t.id === c.tutorMode)?.about}</p>
    </fieldset>
  );
}

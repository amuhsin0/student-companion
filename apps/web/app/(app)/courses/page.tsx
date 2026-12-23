'use client';

import {
  ArrowLeft, ArrowRight, BookOpen, Bot, CalendarClock, CalendarDays, Check, Clock, Download, FileText, GraduationCap, Images, ListChecks, Megaphone,
  Mic, PencilLine, Plus, Trash2, Upload, Users, X, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { CodeBadge, Cover, useCover } from '@/components/course-cover';
import { CourseFolders, MoveToFolder } from '@/components/folders';
import { useI18n } from '@/components/i18n-provider';
import { EmptyState, ErrorNote, LoadingBlock, PageHeader, PanelHead, Skeleton, StatRow, StatTile, cssVars, type Tone } from '@/components/ui';
import { TUTOR_ON } from '@/lib/features';
import { getMe } from '@/lib/me';
import { startRecording, useRecorder } from '@/lib/recorder';
import {
  colorOf, coursesApi, freeColor, freeFolderColor,
  type CourseDetail, type CoursesApi, type CourseSummary, type EnrollResult, type Folder,
} from '@/lib/courses';
import { documentsApi, fileSize, type CourseDocument, type DocumentsApi } from '@/lib/tutor';
import { CourseForm } from './course-form';
import { studyUnits, Topics } from './topics';

const TYPES = ['final', 'midterm', 'quiz', 'lab', 'assignment', 'project', 'report'];
const KINDS = ['lecture', 'lab', 'tutorial', 'seminar'];

/** Whole days from today to a date (negative when it has passed). */
const daysUntil = (iso: string) => Math.round((Date.parse(iso + 'T00:00:00') - new Date(new Date().toDateString()).getTime()) / 86_400_000);

interface Me { memberships: { role: string; university: { id: string; kind?: string } }[] }

export default function CoursesPage() {
  const { t } = useI18n();
  const co = t.courses;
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

  if (me === undefined) return <><PageHeader icon={GraduationCap} tone="emerald" title={t.nav.items.courses.label} subtitle={co.subtitle} /><CoursesLoading /></>;
  if (me === null) return <><PageHeader icon={GraduationCap} tone="emerald" title={t.nav.items.courses.label} subtitle={co.subtitle} /><EmptyState title={co.noCoursesTitle} body={co.noUniBody} /></>;
  return <Courses uni={me.uni} admin={me.admin} personal={me.personal} />;
}

function CoursesLoading() {
  const { t } = useI18n();
  return (
    <div role="status" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <span className="sr-only">{t.courses.loading}</span>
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
  const { err } = useI18n();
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
      setTick((n) => n + 1);
      return out;
    } catch (e) {
      setError(err(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, [err]);

  return (
    <>
      {error && <div className="mb-4"><ErrorNote text={error} /></div>}
      {open ? (
        <Detail key={open} id={open} uni={uni} personal={personal} client={client} docs={docs} run={run} busy={busy} tick={tick} onBack={() => { setError(null); setOpen(null); }} />
      ) : (
        <List uni={uni} client={client} admin={admin} personal={personal} run={run} busy={busy} tick={tick} onOpen={(id) => { setError(null); setOpen(id); }} />
      )}
    </>
  );
}

type Run = <T>(fn: () => Promise<T>) => Promise<T | undefined>;

// ---- The list -------------------------------------------------------------------------------

function List({ uni, client, admin, personal, run, busy, tick, onOpen }: { uni: string; client: CoursesApi; admin: boolean; personal: boolean; run: Run; busy: boolean; tick: number; onOpen: (id: string) => void }) {
  const { t } = useI18n();
  const co = t.courses;
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    client.list(archived).then(setCourses).catch(() => setCourses([]));
  }, [client, archived, tick]);

  const intro = personal ? co.introPersonal : admin ? co.introAdmin : co.introStudent;
  const newCourse = <button onClick={() => setCreating(true)} className="btn-primary"><Plus size={15} aria-hidden />{co.newCourse}</button>;

  return (
    <>
      <PageHeader icon={GraduationCap} tone="emerald" title={t.nav.items.courses.label} subtitle={intro}>
        {admin && (
          <button onClick={() => { setCourses(null); setArchived(!archived); }} aria-pressed={archived} className="btn-ghost">
            {archived ? co.showCurrent : co.showArchived}
          </button>
        )}
        {admin && !creating && courses !== null && newCourse}
      </PageHeader>

      {creating && (
        <CourseForm
          uni={uni} client={client} personal={personal} busy={busy}
          start={{ color: freeColor(courses ?? []), term: courses?.find((c) => c.myRole === 'admin')?.term ?? '' }}
          onCancel={() => setCreating(false)}
          onSave={async (f, cover) => {
            const c = await run(() => client.create(f as Parameters<CoursesApi['create']>[0]));
            if (!c) return;
            onOpen(c.id);
            // The course is there already: if its photo does not arrive, the page says so and the photo can be added again.
            if (cover.kind === 'set') await run(() => client.setCover(c.id, cover.photo));
          }}
        />
      )}

      {courses === null ? (
        <CoursesLoading />
      ) : courses.length === 0 ? (
        <EmptyState
          title={archived ? co.noArchived : co.noCoursesTitle}
          body={personal ? co.emptyPersonal : admin ? co.emptyAdmin : co.emptyStudent}
          action={admin && !creating && !archived ? newCourse : undefined}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {courses.map((c, i) => (
            <CourseCard key={c.id} uni={uni} c={c} personal={personal} delay={Math.min(i, 9) * 55} onOpen={() => onOpen(c.id)} />
          ))}
        </div>
      )}
    </>
  );
}

function CourseCard({ uni, c, personal, delay, onOpen }: { uni: string; c: CourseSummary; personal: boolean; delay: number; onOpen: () => void }) {
  const { t, plural, parts } = useI18n();
  const photo = useCover(uni, c);
  return (
    <button onClick={onOpen} className="card msg-in group flex flex-col overflow-hidden text-start" style={{ animationDelay: `${delay}ms` }}>
      <Cover color={colorOf(c)} photo={photo} className={`w-full px-5 pt-4 ${photo ? 'h-32' : 'h-24'}`}>
        <div className="relative flex items-start justify-between gap-2">
          <span><CodeBadge code={c.code} /></span>
          {!personal && <span className="rounded-full bg-black/25 px-2 py-0.5 text-2xs font-semibold">{t.courses.roles[c.myRole]}</span>}
        </div>
      </Cover>
      <div className="flex w-full flex-1 flex-col p-5 pt-4">
        <p className="text-lg font-semibold leading-snug text-ink"><bdi>{c.title}</bdi></p>
        <p className="mt-0.5 text-sm text-muted">{parts([c.term, c.department])}</p>
        {c.description && <p dir="auto" className="mt-2 line-clamp-2 text-sm text-muted">{c.description}</p>}
        <div className="mt-auto flex items-center gap-4 pt-4 text-xs text-muted">
          <span className="inline-flex items-center gap-1"><ListChecks size={13} aria-hidden />{plural(t.setup.topics, c.topics)}</span>
          {c.myRole !== 'student' && !personal && <span className="inline-flex items-center gap-1"><Users size={13} aria-hidden />{plural(t.courses.students, c.students)}</span>}
          <ArrowRight size={15} aria-hidden className="arrow-nudge ms-auto text-blue opacity-60 transition-opacity group-hover:opacity-100 rtl:-scale-x-100" />
        </div>
      </div>
    </button>
  );
}

// ---- One course -----------------------------------------------------------------------------

function Detail({ id, uni, personal, client, docs, run, busy, tick, onBack }: { id: string; uni: string; personal: boolean; client: CoursesApi; docs: DocumentsApi; run: Run; busy: boolean; tick: number; onBack: () => void }) {
  const { t, fill, plural, day, date, list, names, parts } = useI18n();
  const co = t.courses;
  const [c, setC] = useState<CourseDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [editing, setEditing] = useState(false);
  const photo = useCover(uni, c);
  const recorder = useRecorder();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folder, setFolder] = useState<string | null>(null);
  // Read the photos and recordings again after a folder is deleted: the files in it are out of any folder now.
  const [cleared, setCleared] = useState(0);
  const loadFolders = useCallback(() => client.folders(id).then(setFolders).catch(() => {}), [client, id]);
  useEffect(() => {
    client.get(id).then(setC).catch(() => setMissing(true));
  }, [client, id, tick]);
  useEffect(() => { void loadFolders(); }, [loadFolders, tick]);

  const back = <button onClick={onBack} className="mb-4 inline-flex items-center gap-1.5 rounded-lg text-sm font-medium text-muted transition-colors hover:text-ink"><ArrowLeft size={15} aria-hidden className="rtl:-scale-x-100" />{co.allCourses}</button>;
  if (missing) return <>{back}<EmptyState title={co.unavailableTitle} body={co.unavailableBody} /></>;
  if (!c) return <>{back}<div role="status" className="space-y-4"><span className="sr-only">{co.loadingCourse}</span><Skeleton className="h-44 rounded-3xl" /><LoadingBlock rows={3} /></div></>;
  const topicName = (tid: string) => c.topics.find((x) => x.id === tid)?.title;
  // A lecture with topics in it counts as those topics.
  const units = studyUnits(c.topics);
  const mastered = units.filter((x) => x.status === 'mastered').length;
  const studied = units.filter((x) => x.status === 'studied').length;
  const student = c.studying;
  const masteredText = plural(co.masteredOf, units.length, { done: mastered });
  const studiedText = fill(co.studiedN, { n: studied });
  const kindName = (k: string) => co.kinds[k] ?? k;
  const studentCount = c.students?.length ?? 0;
  const upcoming = c.assessments.filter((a) => daysUntil(a.date) >= 0).sort((x, y) => x.date.localeCompare(y.date));
  const next = upcoming[0];
  const nextIn = next ? daysUntil(next.date) : 0;

  return (
    <>
      {back}
      {editing && (
        <CourseForm
          uni={uni} course={c} client={client} personal={personal} busy={busy}
          onCancel={() => setEditing(false)}
          onSave={async (f, cover) => {
            const ok = await run(async () => {
              await client.update(c.id, f);
              if (cover.kind === 'set') await client.setCover(c.id, cover.photo);
              if (cover.kind === 'remove') await client.removeCover(c.id);
              return true;
            });
            if (ok) setEditing(false);
          }}
        />
      )}
      {!editing && <Cover color={colorOf(c)} photo={photo} className={`group mb-6 rounded-3xl p-6 shadow-[var(--shadow-md)] sm:p-7 ${photo ? 'flex min-h-56 flex-col justify-end' : ''}`}>
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0 max-w-2xl">
            <CodeBadge code={c.code} />
            <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl"><bdi>{c.title}</bdi></h1>
            <p className="mt-1 text-sm text-white/80">{parts([c.term, c.department?.name, fill(co.difficultyOf, { n: c.difficulty })])}</p>
            {c.lecturers.length > 0 && <p className="mt-1 text-sm text-white/80">{fill(co.taughtBy, { names: list(c.lecturers.map((l) => l.displayName ?? l.email)) })}</p>}
            {student && units.length > 0 && (
              <div className="mt-4 max-w-sm">
                <div className="flex justify-between gap-3 text-xs text-white/85"><span>{masteredText}</span><span>{studiedText}</span></div>
                <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-white/20" role="img" aria-label={fill(co.progressAria, { mastered: masteredText, studied: studiedText })}>
                  <span className="bar-reveal h-full bg-white" style={{ width: `${(mastered / units.length) * 100}%` }} />
                  <span className="bar-reveal h-full bg-white/50" style={cssVars({ width: `${(studied / units.length) * 100}%`, '--d': '150ms' })} />
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {student && <Link href="/planner" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-[#172554] shadow-md transition-transform hover:-translate-y-0.5"><CalendarDays size={15} aria-hidden />{co.openPlanner}</Link>}
            {c.canEdit && (
              <button onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/25 transition-colors hover:bg-white/25">
                <PencilLine size={15} aria-hidden />{co.editCourse}
              </button>
            )}
            {c.myRole === 'admin' && (
              <button disabled={busy} onClick={() => run(() => client.update(c.id, { archived: !c.archived }))} className="rounded-xl bg-white/15 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/25 transition-colors hover:bg-white/25 disabled:opacity-60">
                {c.archived ? co.restore : co.archive}
              </button>
            )}
          </div>
        </div>
      </Cover>}

      {c.archived && <p className="mb-4 rounded-2xl border border-warning/30 bg-gold-soft/60 px-4 py-3 text-sm text-ink">{co.archivedNote}</p>}
      {c.canEdit ? <Description c={c} client={client} run={run} busy={busy} /> : c.description && <p dir="auto" className="mb-6 max-w-3xl whitespace-pre-wrap text-sm leading-relaxed text-ink">{c.description}</p>}

      <StatRow>
        <StatTile icon={ListChecks} tone="emerald" label={co.topicsTitle} value={units.length} hint={units.length ? masteredText : co.noTopics} />
        <StatTile icon={CalendarClock} tone="amber" label={co.examsTitle} value={upcoming.length} hint={next ? (nextIn === 0 ? t.calendar.today : nextIn === 1 ? t.calendar.tomorrow : plural(t.calendar.inDays, nextIn)) : co.nothingScheduled} warn={!!next && nextIn <= 2} />
        <StatTile icon={Clock} tone="indigo" label={co.timetable} value={c.sessions.length} hint={c.sessions.length ? list([...new Set(c.sessions.map((x) => x.weekday))].sort().map((w) => names.daysShort[w])) : co.noClasses} />
        {student
          ? <StatTile icon={Check} tone="navy" label={co.legend.mastered} value={mastered} hint={studiedText} />
          : <StatTile icon={Users} tone="violet" label={co.people} value={studentCount} hint={plural(co.students, studentCount)} />}
      </StatRow>

      <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-2">
        <Section icon={ListChecks} tone="emerald" title={co.topicsTitle} hint={student ? t.study.tickHint : co.topicsHintStaff}>
          <Topics c={c} client={client} run={run} busy={busy} />
        </Section>

        <Section icon={CalendarClock} tone="amber" title={co.examsTitle} hint={student ? co.examsHintStudent : co.examsHintStaff}>
          <ul className="space-y-2 p-4">
            {c.assessments.map((a) => {
              const d = daysUntil(a.date);
              const tone: Tone = d < 0 ? 'slate' : d <= 2 ? 'rose' : d <= 7 ? 'amber' : 'blue';
              const at = new Date(a.date + 'T00:00:00');
              return (
                <li key={a.id} className="list-row">
                  <span aria-hidden className={`tone-${tone} grid w-14 shrink-0 place-items-center rounded-xl px-1 py-1 text-center text-white shadow-sm`}>
                    <span className="text-base font-bold leading-none">{at.getDate()}</span>
                    <span className="text-3xs font-semibold uppercase leading-tight">{t.calendar.monthsShort[at.getMonth()]}</span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink"><bdi>{a.title}</bdi></p>
                    <p className="text-xs text-muted">
                      {parts([t.planner.types[a.type] ?? a.type, a.weightPercent != null ? fill(co.ofGrade, { n: a.weightPercent }) : '', day(a.date), a.time ?? ''])}
                    </p>
                    {a.topicIds.length > 0 && <p className="mt-0.5 text-xs text-muted">{fill(co.covers, { topics: list(a.topicIds.map(topicName).filter((x): x is string => !!x)) })}</p>}
                  </div>
                  {d >= 0 && d <= 7 && <span className={`chip shrink-0 ${d <= 2 ? 'bg-error/10 text-error' : 'bg-gold-soft text-gold-ink'}`}>{d === 0 ? t.calendar.today : d === 1 ? t.calendar.tomorrow : plural(t.calendar.inDays, d)}</span>}
                  {c.canEdit && <button aria-label={fill(t.setup.deleteAria, { title: a.title })} onClick={() => confirm(fill(co.deleteExamConfirm, { title: a.title })) && run(() => client.removeAssessment(c.id, a.id))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error"><Trash2 size={14} /></button>}
                </li>
              );
            })}
            {!c.assessments.length && <li className="px-1 text-sm text-muted">{co.nothingScheduled}</li>}
          </ul>
          {c.canEdit && <AddAssessment c={c} client={client} run={run} busy={busy} />}
        </Section>

        <section className="card overflow-hidden lg:col-span-2">
          <CourseFolders
            folders={folders} open={folder} onOpen={setFolder} busy={busy}
            onAdd={(name) => run(() => client.addFolder(c.id, name, freeFolderColor(folders)))}
            onUpdate={async (f, change) => {
              // Shown at once. The list is read again after it is saved, or at once if that failed, to show it as it was.
              setFolders((all) => all.map((x) => (x.id === f.id ? { ...x, ...change } : x)));
              const done = await run(() => client.updateFolder(f.id, change));
              if (!done) void loadFolders();
              return done;
            }}
            onRemove={async (f) => {
              const done = await run(async () => { await client.removeFolder(f.id); return true; });
              if (done) setCleared((n) => n + 1);
              return done;
            }}
          />
        </section>

        <Section icon={Images} tone="violet" title={t.files.title} hint={personal ? t.files.courseHint : t.files.courseHintPrivate}>
          <Attachments key={cleared} uni={uni} place={{ courseId: c.id }} name={c.title} folder={folder} folders={folders} onFoldersChanged={() => void loadFolders()} />
        </Section>

        <Section icon={FileText} tone="blue" title={co.materials} hint={c.canEdit ? co.materialsHintStaff : co.materialsHintStudent}>
          <Materials courseId={c.id} canEdit={c.canEdit} docs={docs} client={client} run={run} busy={busy} tick={tick} folder={folder} folders={folders} onFoldersChanged={() => void loadFolders()} />
          {TUTOR_ON && <TutorSetting c={c} client={client} run={run} busy={busy} />}
        </Section>

        <Section icon={Clock} tone="indigo" title={co.timetable} hint={co.timetableHint}>
          <ul className="space-y-2 p-4">
            {c.sessions.map((s) => (
              <li key={s.id} className="list-row text-sm">
                <b className="min-w-11 shrink-0 rounded-lg bg-bg-subtle px-1.5 py-1 text-center text-xs font-semibold text-ink ring-1 ring-line">{names.daysShort[s.weekday]}</b>
                <span className="font-mono text-xs text-muted">{s.start}–{s.end}</span>
                <span className="flex-1 text-ink">{kindName(s.kind)}{s.location ? <span className="text-muted">{t.common.dot}{s.location}</span> : null}</span>
                <button
                  type="button"
                  disabled={recorder.phase !== 'idle' && recorder.phase !== 'refused'}
                  aria-label={fill(co.recordClass, { kind: kindName(s.kind), day: names.days[s.weekday] })}
                  title={t.files.record}
                  onClick={() => void startRecording({ uni, courseId: c.id, title: `${c.title.slice(0, 100)} · ${kindName(s.kind)} · ${date(new Date(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`, place: parts([c.title, kindName(s.kind)]) })}
                  className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error disabled:opacity-40"
                >
                  <Mic size={15} aria-hidden />
                </button>
                {c.canEdit && <button aria-label={fill(co.deleteSessionAria, { kind: kindName(s.kind), day: names.days[s.weekday] })} onClick={() => confirm(fill(co.deleteSessionConfirm, { kind: kindName(s.kind), day: names.days[s.weekday], time: s.start })) && run(() => client.removeSession(c.id, s.id))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error"><Trash2 size={14} /></button>}
              </li>
            ))}
            {!c.sessions.length && <li className="px-1 text-sm text-muted">{co.noClasses}</li>}
          </ul>
          {c.canEdit && <AddSession onAdd={(s) => run(() => client.addSession(c.id, s))} busy={busy} />}
        </Section>

        {c.students && !personal && (
          <Section icon={Users} tone="violet" title={`${co.people}${t.common.dot}${plural(co.students, c.students.length)}`} hint={c.canEnroll ? co.peopleHintAdmin : co.peopleHintOther}>
            <ul className="max-h-80 space-y-2 overflow-y-auto p-4">
              {[...c.lecturers.map((p) => ({ ...p, role: 'lecturer' as const })), ...c.students.map((p) => ({ ...p, role: 'student' as const }))].map((p) => (
                <li key={p.id} className="list-row text-sm">
                  <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${p.role === 'lecturer' ? 'tone-amber' : 'tone-navy'}`}>{(p.displayName ?? p.email).slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0 flex-1 truncate text-ink"><bdi>{p.displayName ?? p.email}</bdi><span className="text-muted">{t.common.dot}<bdi>{p.email}</bdi></span></span>
                  <span className={`chip ${p.role === 'lecturer' ? 'bg-gold-soft text-gold-ink' : 'bg-bg-subtle text-muted'}`}>{co.roleNames[p.role]}</span>
                  {c.canEnroll && <button aria-label={fill(co.unenrolAria, { email: p.email })} onClick={() => confirm(fill(co.unenrolConfirm, { email: p.email })) && run(() => client.unenroll(c.id, p.id))} className="rounded-lg p-1 text-muted transition-colors hover:bg-error/10 hover:text-error"><X size={14} /></button>}
                </li>
              ))}
            </ul>
            {c.canEnroll && <Enroll c={c} client={client} run={run} busy={busy} />}
          </Section>
        )}

        {c.canEdit && !personal && (
          <Section icon={Megaphone} tone="rose" title={co.announcement} hint={plural(co.announceHint, studentCount)}>
            <Announce c={c} client={client} run={run} busy={busy} />
          </Section>
        )}
      </div>
    </>
  );
}

function Announce({ c, client, run, busy }: { c: CourseDetail; client: CoursesApi; run: Run; busy: boolean }) {
  const { t, plural } = useI18n();
  const co = t.courses;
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
      <input aria-label={co.announceTitleAria} placeholder={co.announceTitlePlaceholder} value={title} maxLength={160} onChange={(e) => { setTitle(e.target.value); setSent(null); }} className="input w-full" />
      <textarea aria-label={co.announceBodyAria} placeholder={co.announceBodyPlaceholder} value={body} maxLength={4000} rows={3} onChange={(e) => { setBody(e.target.value); setSent(null); }} className="input w-full" />
      <div className="flex items-center gap-3">
        <button disabled={busy || !title.trim() || !body.trim()} className="btn-primary"><Megaphone size={15} aria-hidden />{co.send}</button>
        {sent !== null && <p className="fade-in inline-flex items-center gap-1.5 text-xs font-medium text-success" role="status"><Check size={14} aria-hidden />{plural(co.sentTo, sent)}</p>}
      </div>
    </form>
  );
}

function Section({ icon, title, hint, children }: { icon: LucideIcon; tone?: Tone; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <PanelHead icon={icon} title={title} hint={hint} className="px-5 pt-5" />
      <div className="mt-1">{children}</div>
    </section>
  );
}

function Description({ c, client, run, busy }: { c: CourseDetail; client: CoursesApi; run: Run; busy: boolean }) {
  const { t } = useI18n();
  const co = t.courses;
  const [text, setText] = useState(c.description);
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <div className="mb-6 max-w-3xl">
        {c.description ? <p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{c.description}</p> : <p className="text-sm text-muted">{co.noDescription}</p>}
        <button onClick={() => { setText(c.description); setEditing(true); }} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-blue hover:underline"><PencilLine size={12} aria-hidden />{co.editDescription}</button>
      </div>
    );
  }
  return (
    <form className="mb-6 max-w-3xl space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => client.update(c.id, { description: text }))) setEditing(false); }}>
      <textarea aria-label={co.description} value={text} onChange={(e) => setText(e.target.value)} rows={4} className="input w-full" />
      <div className="flex gap-2">
        <button disabled={busy} className="btn-primary">{t.common.save}</button>
        <button type="button" onClick={() => setEditing(false)} className="btn-ghost">{t.common.cancel}</button>
      </div>
    </form>
  );
}

function AddAssessment({ c, client, run, busy }: { c: CourseDetail; client: CoursesApi; run: Run; busy: boolean }) {
  const { t } = useI18n();
  const blank = { title: '', type: 'midterm', date: '', time: '', weight: '', topicIds: [] as string[] };
  const [f, setF] = useState(blank);
  // A lecture's chip covers all its topics (the server expands it); its topics can also be picked one by one.
  const chip = (tp: CourseDetail['topics'][number], lecture = false) => {
    const on = f.topicIds.includes(tp.id);
    return (
      <button type="button" key={tp.id} aria-pressed={on} onClick={() => setF({ ...f, topicIds: on ? f.topicIds.filter((x) => x !== tp.id) : [...f.topicIds, tp.id] })}
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-all active:scale-95 ${on ? 'border-blue bg-blue-pale text-blue' : 'border-line text-muted hover:border-blue/40 hover:text-ink'}`}>
        {lecture && <BookOpen size={12} aria-hidden />}
        <bdi>{tp.title}</bdi>
      </button>
    );
  };
  return (
    <form
      className="space-y-2 border-t border-line p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(() => client.addAssessment(c.id, { title: f.title.trim(), type: f.type, date: f.date, time: f.time || null, weightPercent: f.weight === '' ? null : Number(f.weight), topicIds: f.topicIds }));
        if (ok) setF(blank);
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <input aria-label={t.setup.titleLabel} placeholder={t.courses.examTitlePlaceholder} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className="input col-span-2" />
        <select aria-label={t.setup.type} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className="input">
          {TYPES.map((ty) => <option key={ty} value={ty}>{t.planner.types[ty] ?? ty}</option>)}
        </select>
        <input aria-label={t.setup.weightAria} type="number" min={0} max={100} placeholder={t.setup.weightPlaceholder} value={f.weight} onChange={(e) => setF({ ...f, weight: e.target.value })} className="input" />
        <input aria-label={t.setup.date} type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className="input col-span-1" />
        <input aria-label={t.courses.timeLabel} type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} className="input col-span-1" />
      </div>
      {c.topics.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted">{t.courses.coversLabel}</span>
          {c.topics.filter((tp) => !tp.parentId).map((tp) => {
            const parts = c.topics.filter((p) => p.parentId === tp.id);
            if (tp.kind !== 'lecture') return chip(tp);
            if (!parts.length) return chip(tp, true);
            return (
              <span key={tp.id} className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-dashed border-line p-0.5">
                {chip(tp, true)}
                {parts.map((p) => chip(p))}
              </span>
            );
          })}
        </div>
      )}
      <button disabled={busy || !f.title.trim() || !f.date} className="btn-primary"><Plus size={15} aria-hidden />{t.common.add}</button>
    </form>
  );
}

function AddSession({ onAdd, busy }: { onAdd: (s: { kind: string; weekday: number; start: string; end: string; location: string | null }) => Promise<unknown>; busy: boolean }) {
  const { t, names } = useI18n();
  const co = t.courses;
  const [f, setF] = useState({ kind: 'lecture', weekday: 1, start: '09:00', end: '10:30', location: '' });
  return (
    <form className="grid grid-cols-2 gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); void onAdd({ ...f, location: f.location.trim() || null }); }}>
      <select aria-label={co.kind} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} className="input">
        {KINDS.map((k) => <option key={k} value={k}>{co.kinds[k] ?? k}</option>)}
      </select>
      <select aria-label={t.setup.day} value={f.weekday} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })} className="input">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{names.days[d]}</option>)}
      </select>
      <input aria-label={t.planner.start} type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} className="input" />
      <input aria-label={co.end} type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} className="input" />
      <input aria-label={co.room} placeholder={co.room} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} className="input" />
      <button disabled={busy || f.start >= f.end} className="btn-primary"><Plus size={15} aria-hidden />{t.common.add}</button>
    </form>
  );
}

function Enroll({ c, client, run, busy }: { c: CourseDetail; client: CoursesApi; run: Run; busy: boolean }) {
  const { t, fill, list } = useI18n();
  const co = t.courses;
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
      <textarea aria-label={co.enrolEmailsAria} placeholder={co.enrolEmailsPlaceholder} value={text} onChange={(e) => setText(e.target.value)} rows={3} className="input w-full text-sm" />
      <div className="flex items-center gap-2">
        <select aria-label={co.enrolAs} value={role} onChange={(e) => setRole(e.target.value as 'STUDENT' | 'LECTURER')} className="input">
          <option value="STUDENT">{co.asStudents}</option>
          <option value="LECTURER">{co.asLecturers}</option>
        </select>
        <button disabled={busy || !emails.length} className="btn-primary">{emails.length ? fill(co.enrolN, { n: emails.length }) : co.enrol}</button>
      </div>
      {result && (
        <p className="text-xs text-muted" role="status">
          {[
            result.added.length ? fill(co.enrolled, { n: result.added.length }) : '',
            result.already.length ? fill(co.already, { n: result.already.length }) : '',
            result.notMembers.length ? fill(co.notMembers, { emails: list(result.notMembers) }) : '',
          ].filter(Boolean).join(' ') || co.nothingToDo}
        </p>
      )}
    </form>
  );
}

function Materials({ courseId, canEdit, docs, client, run, busy, tick, folder, folders, onFoldersChanged }: {
  courseId: string; canEdit: boolean; docs: DocumentsApi; client: CoursesApi; run: Run; busy: boolean; tick: number;
  /** The person's open folder: only its materials show, and new ones go into it. */
  folder: string | null; folders: Folder[]; onFoldersChanged: () => void;
}) {
  const { t, fill, plural, parts } = useI18n();
  const co = t.courses;
  const [list, setList] = useState<CourseDocument[] | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [formKey, setFormKey] = useState(0);
  const [share, setShare] = useState<number | null>(null);
  useEffect(() => {
    docs.list(courseId).then(setList).catch(() => setList([]));
  }, [docs, courseId, tick]);
  const shown = list?.filter((d) => (d.folderId ?? null) === folder) ?? null;
  const move = async (d: CourseDocument, folderId: string | null) => {
    setList((all) => all?.map((x) => (x.id === d.id ? { ...x, folderId } : x)) ?? null);
    try {
      await client.placeDocument(d.id, folderId);
      onFoldersChanged();
    } catch {
      setList((all) => all?.map((x) => (x.id === d.id ? d : x)) ?? null);
    }
  };

  return (
    <>
      <ul className="max-h-80 space-y-2 overflow-y-auto p-4">
        {shown?.map((d) => (
          <li key={d.id} className="list-row">
            <span aria-hidden className={`grid size-9 shrink-0 place-items-center rounded-xl ${d.status === 'failed' ? 'bg-error/10 text-error' : 'bg-blue-pale text-blue'}`}><FileText size={16} /></span>
            <div className="min-w-0 flex-1">
              <p dir="auto" className="truncate text-sm font-medium text-ink">{d.title}</p>
              <p className="text-xs text-muted">
                {d.status === 'failed' ? <span className="text-error">{(d.error && t.errors.server[d.error]) || d.error}</span> : parts([plural(co.pages, d.pageCount), fileSize(d.size), TUTOR_ON && canEdit && !d.aiEnabled ? co.hiddenFromTutor : ''])}
              </p>
            </div>
            {TUTOR_ON && canEdit && d.status === 'ready' && (
              <button
                disabled={busy}
                onClick={() => run(() => docs.update(d.id, { aiEnabled: !d.aiEnabled }))}
                aria-pressed={d.aiEnabled}
                aria-label={fill(co.tutorMayUse, { title: d.title })}
                title={d.aiEnabled ? co.tutorUsesTitle : co.tutorHiddenTitle}
                className={`rounded-lg p-1.5 transition-colors ${d.aiEnabled ? 'bg-ai/10 text-ai' : 'text-muted/50'} hover:bg-bg-subtle`}
              >
                <Bot size={15} />
              </button>
            )}
            <MoveToFolder folders={folders} value={d.folderId ?? null} title={d.title} onMove={(to) => void move(d, to)} />
            <button aria-label={fill(co.downloadAria, { title: d.title })} onClick={() => run(() => docs.download(d))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg-subtle hover:text-ink"><Download size={15} /></button>
            {canEdit && <button aria-label={fill(t.setup.deleteAria, { title: d.title })} onClick={() => confirm(fill(co.deleteDocConfirm, { title: d.title })) && run(() => docs.remove(d.id))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error"><Trash2 size={15} /></button>}
          </li>
        ))}
        {shown && !shown.length && <li className="px-1 text-sm text-muted">{folder ? t.study.folderEmpty : list?.some((d) => d.folderId) ? t.study.allInFolders : canEdit ? co.noMaterialsStaff : co.noMaterials}</li>}
        {!list && <li className="space-y-2 px-4 py-3" role="status"><span className="sr-only">{co.loadingMaterials}</span><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></li>}
      </ul>
      {canEdit && (
        <form
          key={formKey}
          className="flex flex-wrap items-center gap-2 border-t border-line p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!file) return;
            const r = await run(async () => {
              const d = await docs.upload(courseId, file, title.trim() || undefined, setShare);
              // Into the open folder.
              if (folder) await client.placeDocument(d.id, folder);
              return d;
            });
            if (r && folder) onFoldersChanged();
            setShare(null);
            if (r) { setFile(null); setTitle(''); setFormKey((k) => k + 1); }
          }}
        >
          <input aria-label={co.fileAria} type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="min-w-0 basis-full text-sm text-muted file:me-2 file:cursor-pointer file:rounded-lg file:border-0 file:bg-blue-pale file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-blue" />
          <input aria-label={co.titleOptional} placeholder={co.titleOptional} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className="input w-40 flex-1" />
          <button disabled={busy || !file} className="btn-primary"><Upload size={15} aria-hidden />{share !== null && share < 1 ? `${Math.round(share * 100)}%` : busy && file ? co.reading : co.upload}</button>
        </form>
      )}
    </>
  );
}

const TUTOR_SETTINGS = ['open', 'hints', 'off'] as const;

/** How the AI Tutor treats this course. Its staff choose; students see the setting when it is not the default. */
function TutorSetting({ c, client, run, busy }: { c: { id: string; tutorMode: 'open' | 'hints' | 'off'; canEdit: boolean }; client: { update: (id: string, b: { tutorMode: 'open' | 'hints' | 'off' }) => Promise<unknown> }; run: Run; busy: boolean }) {
  const { t } = useI18n();
  const co = t.courses;
  if (!c.canEdit) {
    if (c.tutorMode === 'open') return null;
    return <p className="border-t border-line px-4 py-2.5 text-xs text-muted">{c.tutorMode === 'hints' ? co.tutorHintsNote : co.tutorOffNote}</p>;
  }
  return (
    <fieldset className="border-t border-line px-4 py-3">
      <legend className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Bot size={15} className="text-ai" aria-hidden />{co.tutorLegend}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {TUTOR_SETTINGS.map((m) => (
          <label key={m} title={co.tutorModes[m].about} className={`cursor-pointer rounded-xl border px-3 py-1.5 text-sm font-medium transition-all has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue/40 ${c.tutorMode === m ? 'tone-violet border-transparent text-white shadow-sm' : 'border-line text-ink hover:bg-bg-subtle'}`}>
            <input type="radio" name={`tutor-${c.id}`} aria-label={co.tutorModes[m].label} value={m} className="sr-only" checked={c.tutorMode === m} disabled={busy} onChange={() => run(() => client.update(c.id, { tutorMode: m }))} />
            {co.tutorModes[m].label}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-muted">{co.tutorModes[c.tutorMode].about}</p>
    </fieldset>
  );
}

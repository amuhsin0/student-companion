import { createHash } from 'node:crypto';
import type { Tx } from '@sc/db';
import type { Lang, PlanInput } from '@sc/planner';

// The official courses a student is enrolled on, as My Planner and the Study Library see them.
// They sit beside the courses the student typed in: read-only, except for the student's own
// progress on each topic (course_topic_progress).

export interface Who {
  userId: string;
  universityId: string;
}
type Status = 'new' | 'studied' | 'mastered';

const toYmd = (d: Date) => d.toISOString().slice(0, 10);
/** A course's name in plans, reminders and lists: its title. Its code (EE321) is optional and only shown on the course itself. */
export const courseLabel = (c: { title: string }) => c.title;
/** An exam or deadline by name, with its course: "Electronic Circuits Final exam". */
export const assessmentLabel = (c: { title: string }, a: { title: string }) => `${courseLabel(c)} ${a.title}`;
/** The kinds of class, in the words the website uses for them. */
const CLASS_KINDS: Record<Lang, Record<string, string>> = {
  en: { lecture: 'lecture', lab: 'lab', tutorial: 'tutorial', seminar: 'seminar' },
  ar: { lecture: 'محاضرة', lab: 'مختبر', tutorial: 'درس تطبيقي', seminar: 'حلقة نقاش' },
  ckb: { lecture: 'وانە', lab: 'تاقیگە', tutorial: 'وانەی ڕاهێنان', seminar: 'سیمینار' },
  kmr: { lecture: 'وانە', lab: 'تاقیگەه', tutorial: 'وانەیا ڕاهێنانێ', seminar: 'سیمینار' },
};
/** A class in the timetable: "Electronic Circuits lecture · Room 2.14". Other languages put a dot before the kind, as it does not follow a name there. */
export const sessionLabel = (c: { title: string }, s: { kind: string; location: string | null }, lang: Lang) =>
  `${courseLabel(c)}${lang === 'en' ? ' ' : ' · '}${CLASS_KINDS[lang][s.kind] ?? s.kind}${s.location ? ` · ${s.location}` : ''}`;

/** The student's enrolled, live courses with their topics, assessments, timetable and progress. */
export async function enrolledCourses(tx: Tx, who: Who) {
  const rows = await tx.enrollment.findMany({
    where: { userId: who.userId, role: 'STUDENT', course: { archived: false } },
    select: {
      course: {
        include: {
          topics: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
          assessments: { orderBy: [{ date: 'asc' }, { time: 'asc' }] },
          sessions: { orderBy: [{ weekday: 'asc' }, { start: 'asc' }] },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  const courses = rows.map((r) => r.course);
  const topicIds = courses.flatMap((c) => c.topics.map((t) => t.id));
  const progress = topicIds.length ? await tx.courseTopicProgress.findMany({ where: { topicId: { in: topicIds } } }) : [];
  const status = new Map(progress.map((p) => [p.topicId, p.status as Status]));
  const finished = new Map(courses.some((c) => c.assessments.length) ? (await tx.courseAssessmentDone.findMany({ select: { assessmentId: true, ...RESULT } })).map(({ assessmentId, ...how }) => [assessmentId, how]) : []);
  return courses.map((c) => {
    const { units, partsOf } = studyUnits(c.topics);
    return {
      ...c,
      topics: units.map((t) => ({ ...t, status: status.get(t.id) ?? ('new' as Status) })),
      // An exam that covers a lecture covers the topics in it.
      assessments: c.assessments.map((a) => ({ ...a, done: finished.has(a.id), ...(finished.get(a.id) ?? NO_RESULT), topicIds: [...new Set(a.topicIds.flatMap((id) => partsOf.get(id) ?? [id]))] })),
    };
  });
}

type TopicLike = { id: string; title: string; kind: string; parentId: string | null };
/**
 * What a student studies on a course: its topics, and lectures with nothing inside them. A lecture's topics stand in for
 * it, in their order, named after it ("Lecture 3 · Fourier series"). partsOf gives each such lecture's topics.
 */
export function studyUnits<T extends TopicLike>(topics: T[]): { units: T[]; partsOf: Map<string, string[]> } {
  const inside = new Map<string, T[]>();
  for (const t of topics) if (t.parentId) inside.set(t.parentId, [...(inside.get(t.parentId) ?? []), t]);
  const units: T[] = [];
  for (const t of topics) {
    if (t.parentId) continue;
    const parts = inside.get(t.id);
    if (parts?.length) units.push(...parts.map((p) => ({ ...p, title: `${t.title} · ${p.title}` })));
    else units.push(t);
  }
  // A topic whose lecture is gone (never left by the database) would still be studied.
  const known = new Set(topics.map((t) => t.id));
  for (const t of topics) if (t.parentId && !known.has(t.parentId)) units.push(t);
  return { units, partsOf: new Map([...inside].map(([id, parts]) => [id, parts.map((p) => p.id)])) };
}
export type EnrolledCourse = Awaited<ReturnType<typeof enrolledCourses>>[number];

/** The engine's view of the enrolled courses. */
export function officialInputs(courses: EnrolledCourse[], today: string, lang: Lang): Pick<PlanInput, 'courses' | 'topics' | 'assessments' | 'fixed'> {
  return {
    courses: courses.map((c) => ({ id: c.id, title: courseLabel(c), difficulty: c.difficulty })),
    topics: courses.flatMap((c) => c.topics.map((t) => ({ id: t.id, courseId: c.id, title: t.title, status: t.status }))),
    assessments: courses.flatMap((c) =>
      c.assessments
        .filter((a) => toYmd(a.date) >= today)
        .map((a) => ({
          id: a.id,
          courseId: c.id,
          title: assessmentLabel(c, a),
          type: a.type as PlanInput['assessments'][number]['type'],
          date: toYmd(a.date),
          ...(a.time ? { time: a.time } : {}),
          topicIds: a.topicIds,
          ...(a.done ? { done: true } : {}),
          ...(a.weightPercent != null ? { weightPercent: a.weightPercent } : {}),
        })),
    ),
    fixed: courses.flatMap((c) =>
      c.sessions.map((s) => ({ id: s.id, title: sessionLabel(c, s, lang), kind: 'class' as const, weekday: s.weekday, start: s.start, end: s.end })),
    ),
  };
}

/** How a finished exam or assignment went: a rating from 1 (bad) to 5 (excellent), and the mark. */
export const RESULT = { rating: true, mark: true, markOf: true } as const;
export const NO_RESULT = { rating: null, mark: null, markOf: null };
export type Result = { rating?: number | null; mark?: number | null; markOf?: number | null };
/** Only what was said of it. */
export const given = ({ rating, mark, markOf }: Result) => ({ ...(rating !== undefined ? { rating } : {}), ...(mark !== undefined ? { mark, markOf: markOf ?? null } : {}) });

/** Marks an exam or assignment on an enrolled course as finished by this student or not (or leaves that), and says how it went. Null when it is not on one of their courses. */
export async function setOfficialDone(tx: Tx, who: Who, id: string, done: boolean | undefined, how: Result = {}) {
  const a = await tx.courseAssessment.findFirst({ where: { id } });
  if (!a || !(await tx.enrollment.findFirst({ where: { userId: who.userId, courseId: a.courseId, role: 'STUDENT' }, select: { id: true } }))) return null;
  const at = { userId_assessmentId: { userId: who.userId, assessmentId: id } };
  if (done !== false) {
    if (done) await tx.courseAssessmentDone.createMany({ data: [{ ...who, assessmentId: id }], skipDuplicates: true });
    if (Object.keys(given(how)).length) await tx.courseAssessmentDone.updateMany({ where: { userId: who.userId, assessmentId: id }, data: given(how) });
  } else await tx.courseAssessmentDone.deleteMany({ where: { assessmentId: id } });
  const now = await tx.courseAssessmentDone.findUnique({ where: at, select: RESULT });
  return { id: a.id, courseId: a.courseId, title: a.title, type: a.type, date: toYmd(a.date), time: a.time, topicIds: a.topicIds, done: !!now, ...(now ?? NO_RESULT), weightPercent: a.weightPercent, official: true };
}

/** Is this one of the student's courses, their own or an enrolled official one? */
export async function ownsCourse(tx: Tx, who: Who, courseId: string) {
  if (await tx.studyCourse.findFirst({ where: { id: courseId }, select: { id: true } })) return true;
  return !!(await tx.enrollment.findFirst({ where: { userId: who.userId, courseId, role: 'STUDENT' }, select: { id: true } }));
}

/** The course a topic belongs to, if the topic is one of the student's (own or enrolled official). */
export async function topicCourse(tx: Tx, who: Who, topicId: string): Promise<string | null> {
  const own = await tx.studyTopic.findFirst({ where: { id: topicId }, select: { courseId: true } });
  if (own) return own.courseId;
  const t = await tx.courseTopic.findFirst({ where: { id: topicId }, select: { courseId: true } });
  if (!t) return null;
  return (await ownsCourse(tx, who, t.courseId)) ? t.courseId : null;
}

/**
 * Sets the student's status on a topic, own or official. With `from`, only a topic currently
 * in that status changes. Returns false when the topic is not one of the student's.
 */
export async function setTopicStatus(tx: Tx, who: Who, topicId: string, status: Status, from?: Status): Promise<boolean> {
  const own = await tx.studyTopic.findFirst({ where: { id: topicId }, select: { status: true } });
  if (own) {
    if (!from || own.status === from) await tx.studyTopic.update({ where: { id: topicId }, data: { status } });
    return true;
  }
  if (!(await topicCourse(tx, who, topicId))) return false;
  const cur = await tx.courseTopicProgress.findFirst({ where: { topicId }, select: { id: true, status: true } });
  if (from && (cur?.status ?? 'new') !== from) return true;
  await putStatus(tx, who, topicId, status);
  const t = await tx.courseTopic.findFirst({ where: { id: topicId }, select: { kind: true, parentId: true } });
  if (t?.kind === 'lecture') {
    // Ticking a lecture ticks what is in it: studied leaves mastered topics as they are, new and mastered set them all.
    const parts = await tx.courseTopic.findMany({ where: { parentId: topicId }, select: { id: true } });
    const had = new Map((await tx.courseTopicProgress.findMany({ where: { topicId: { in: parts.map((x) => x.id) } } })).map((x) => [x.topicId, x.status as Status]));
    for (const x of parts) {
      const was = had.get(x.id) ?? 'new';
      if (status === 'studied' && was === 'mastered') continue;
      if (was !== status) await putStatus(tx, who, x.id, status);
    }
    if (parts.length) await settleLecture(tx, who, topicId);
  } else if (t?.parentId) {
    await settleLecture(tx, who, t.parentId);
  }
  return true;
}

const RANK: Record<Status, number> = { new: 0, studied: 1, mastered: 2 };

async function putStatus(tx: Tx, who: Who, topicId: string, status: Status) {
  const cur = await tx.courseTopicProgress.findFirst({ where: { topicId }, select: { id: true, status: true } });
  if (cur?.status === status) return;
  if (cur) await tx.courseTopicProgress.update({ where: { id: cur.id }, data: { status } });
  else await tx.courseTopicProgress.create({ data: { ...who, topicId, status } });
}

/** A lecture with topics in it is as far along as the least-studied of them. */
async function settleLecture(tx: Tx, who: Who, lectureId: string) {
  const parts = await tx.courseTopic.findMany({ where: { parentId: lectureId }, select: { id: true } });
  if (!parts.length) return;
  const had = new Map((await tx.courseTopicProgress.findMany({ where: { topicId: { in: parts.map((x) => x.id) } } })).map((x) => [x.topicId, x.status as Status]));
  const least = parts.map((x) => had.get(x.id) ?? 'new').reduce<Status>((a, b) => (RANK[b] < RANK[a] ? b : a), 'mastered');
  await putStatus(tx, who, lectureId, least);
}

/** How plans name courses. Plans saved with an older fingerprint are rebuilt, and their kept sessions renamed ("EE321 Final" → "Electronic Circuits Final"). */
export const NAMING = 'title:';

/**
 * A fingerprint of the student's enrolments and the version of each course. Saved with the plan;
 * when it differs (enrolled, unenrolled, or a course edited), the plan is rebuilt. Built from
 * database times only, so it does not depend on the API's clock.
 */
export async function officialStamp(tx: Tx, who: Who): Promise<string> {
  const rows = await tx.enrollment.findMany({
    where: { userId: who.userId, role: 'STUDENT' },
    select: { courseId: true, createdAt: true, course: { select: { contentUpdatedAt: true, archived: true } } },
    orderBy: { courseId: 'asc' },
  });
  if (!rows.length) return '';
  const text = rows.map((r) => `${r.courseId}:${r.createdAt.getTime()}:${r.course.contentUpdatedAt.getTime()}:${r.course.archived}`).join('|');
  return NAMING + createHash('sha256').update(text).digest('hex').slice(0, 32);
}

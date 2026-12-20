import { createHash } from 'node:crypto';
import type { Tx } from '@sc/db';
import type { PlanInput } from '@sc/planner';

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
/** A class in the timetable: "Electronic Circuits lecture · Room 2.14". */
export const sessionLabel = (c: { title: string }, s: { kind: string; location: string | null }) => `${courseLabel(c)} ${s.kind}${s.location ? ` · ${s.location}` : ''}`;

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
  return courses.map((c) => ({ ...c, topics: c.topics.map((t) => ({ ...t, status: status.get(t.id) ?? ('new' as Status) })) }));
}
export type EnrolledCourse = Awaited<ReturnType<typeof enrolledCourses>>[number];

/** The engine's view of the enrolled courses. */
export function officialInputs(courses: EnrolledCourse[], today: string): Pick<PlanInput, 'courses' | 'topics' | 'assessments' | 'fixed'> {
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
          ...(a.weightPercent != null ? { weightPercent: a.weightPercent } : {}),
        })),
    ),
    fixed: courses.flatMap((c) =>
      c.sessions.map((s) => ({ id: s.id, title: sessionLabel(c, s), kind: 'class' as const, weekday: s.weekday, start: s.start, end: s.end })),
    ),
  };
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
  if (cur) await tx.courseTopicProgress.update({ where: { id: cur.id }, data: { status } });
  else await tx.courseTopicProgress.create({ data: { ...who, topicId, status } });
  return true;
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

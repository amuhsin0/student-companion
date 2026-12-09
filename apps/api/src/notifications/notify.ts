import type { Tx } from '@sc/db';
import { addDays, type Ymd } from '@sc/planner';
import type { NotificationKind } from '@sc/schemas';
import { courseLabel, enrolledCourses, type Who } from '../planner/official.js';
import type { PlanReport } from '../planner/planner.store.js';

// Writing notifications. Course staff write to the people enrolled on their course (row-level
// security allows nothing else); reminders are written under the student's own identity.

export interface Message {
  kind: NotificationKind;
  title: string;
  body?: string | null;
  link?: string | null;
}

export const courseLink = (courseId: string) => `/courses?course=${courseId}`;

/** To these people on a course; the caller must be able to edit the course. */
export async function notifyEnrolled(tx: Tx, universityId: string, courseId: string, userIds: string[], m: Message) {
  if (!userIds.length) return 0;
  const r = await tx.notification.createMany({
    data: userIds.map((userId) => ({ universityId, userId, courseId, kind: m.kind, title: m.title, body: m.body ?? null, link: m.link ?? courseLink(courseId) })),
  });
  return r.count;
}

/** To every student enrolled on a course. */
export async function notifyStudents(tx: Tx, universityId: string, courseId: string, m: Message) {
  const rows = await tx.enrollment.findMany({ where: { courseId, role: 'STUDENT' }, select: { userId: true } });
  return notifyEnrolled(tx, universityId, courseId, rows.map((r) => r.userId), m);
}

export async function mutedKinds(tx: Tx): Promise<Set<string>> {
  const p = await tx.notificationPreference.findFirst({ select: { muted: true } });
  return new Set(p?.muted ?? []);
}

const daysBetween = (a: Ymd, b: Ymd) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const toYmd = (d: Date): Ymd => d.toISOString().slice(0, 10);

/** Which reminder an assessment this many days away gets: one three days out, one the day before, one on the day. */
function bucket(n: number): { key: string; when: string } | null {
  if (n === 0) return { key: 'today', when: 'today' };
  if (n === 1) return { key: '1d', when: 'tomorrow' };
  if (n === 2 || n === 3) return { key: '3d', when: `in ${n} days` };
  return null;
}

/**
 * Writes the student's due reminders: exams and deadlines coming up (own and official), and
 * assessments the planner found no study time for. Each is written once, however often this runs.
 */
export async function remind(tx: Tx, who: Who, today: Ymd, report: PlanReport | null) {
  const muted = await mutedKinds(tx);
  const data: { universityId: string; userId: string; kind: string; title: string; body: string | null; link: string; courseId: string | null; dedupeKey: string }[] = [];
  const add = (kind: NotificationKind, dedupeKey: string, title: string, body: string | null, link: string, courseId: string | null = null) => {
    if (!muted.has(kind)) data.push({ ...who, kind, title, body, link, courseId, dedupeKey });
  };

  if (!muted.has('deadline')) {
    const until = addDays(today, 3);
    const [own, official] = await Promise.all([
      tx.assessment.findMany({
        where: { done: false, date: { gte: new Date(`${today}T00:00:00Z`), lte: new Date(`${until}T00:00:00Z`) } },
        include: { course: { select: { title: true } } },
      }),
      enrolledCourses(tx, who),
    ]);
    const due = [
      ...own.map((a) => ({ id: a.id, title: a.title, type: a.type, date: toYmd(a.date), time: a.time, course: a.course.title, courseId: null as string | null })),
      ...official.flatMap((c) =>
        c.assessments.map((a) => ({ id: a.id, title: `${c.code} ${a.title}`, type: a.type, date: toYmd(a.date), time: a.time, course: courseLabel(c), courseId: c.id as string | null })),
      ),
    ];
    for (const a of due) {
      const b = bucket(daysBetween(today, a.date));
      if (!b) continue;
      add('deadline', `deadline:${a.id}:${a.date}:${b.key}`, `${a.title} is ${b.when}`, `${a.course}${a.time ? ` · ${a.time}` : ''}`, a.courseId ? courseLink(a.courseId) : '/planner', a.courseId);
    }
  }

  for (const r of report?.atRisk ?? []) {
    add('at_risk', `at_risk:${r.assessmentId}:${r.date}`, `${r.title} is at risk`, r.reason, '/planner');
  }

  if (!data.length) return 0;
  return (await tx.notification.createMany({ data, skipDuplicates: true })).count;
}

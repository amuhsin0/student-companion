import type { Tx } from '@sc/db';
import { addDays, type Lang, type Ymd } from '@sc/planner';
import type { NotificationKind } from '@sc/schemas';
import { langOf, langsOf } from '../common/lang.js';
import { assessmentLabel, courseLabel, enrolledCourses, type Who } from '../planner/official.js';
import type { PlanReport } from '../planner/planner.store.js';
import { notices } from './phrases.js';

// Writing notifications. Course staff write to the people enrolled on their course (row-level
// security allows nothing else); reminders are written under the student's own identity.

export interface Message {
  kind: NotificationKind;
  title: string;
  body?: string | null;
  link?: string | null;
}

/** A message as it is, or one written in each reader's language. */
export type Localized = Message | ((lang: Lang) => Message);

export const courseLink = (courseId: string) => `/courses?course=${courseId}`;

/** To these people on a course; the caller must be able to edit the course. */
export async function notifyEnrolled(tx: Tx, universityId: string, courseId: string, userIds: string[], m: Localized) {
  if (!userIds.length) return 0;
  const langs = typeof m === 'function' ? await langsOf(tx, userIds) : null;
  const made = new Map<Lang, Message>();
  const write = (userId: string): Message => {
    if (typeof m !== 'function') return m;
    const lang = langs?.get(userId) ?? 'en';
    if (!made.has(lang)) made.set(lang, m(lang));
    return made.get(lang)!;
  };
  const r = await tx.notification.createMany({
    data: userIds.map((userId) => {
      const x = write(userId);
      return { universityId, userId, courseId, kind: x.kind, title: x.title, body: x.body ?? null, link: x.link ?? courseLink(courseId) };
    }),
  });
  return r.count;
}

/** To every student enrolled on a course. */
export async function notifyStudents(tx: Tx, universityId: string, courseId: string, m: Localized) {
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
function bucket(n: number): string | null {
  if (n === 0) return 'today';
  if (n === 1) return '1d';
  if (n === 2 || n === 3) return '3d';
  return null;
}

/**
 * Writes the student's due reminders: exams and deadlines coming up (own and official), and
 * assessments the planner found no study time for. Each is written once, however often this runs.
 */
export async function remind(tx: Tx, who: Who, today: Ymd, report: PlanReport | null) {
  const muted = await mutedKinds(tx);
  const say = notices(await langOf(tx, who.userId));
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
        c.assessments.map((a) => ({ id: a.id, title: assessmentLabel(c, a), type: a.type, date: toYmd(a.date), time: a.time, course: courseLabel(c), courseId: c.id as string | null })),
      ),
    ];
    for (const a of due) {
      const days = daysBetween(today, a.date);
      const b = bucket(days);
      if (!b) continue;
      add('deadline', `deadline:${a.id}:${a.date}:${b}`, say.reminder(a.title, days), `${a.course}${a.time ? ` · ${a.time}` : ''}`, a.courseId ? courseLink(a.courseId) : '/planner', a.courseId);
    }
  }

  for (const r of report?.atRisk ?? []) {
    add('at_risk', `at_risk:${r.assessmentId}:${r.date}`, say.atRisk(r.title), r.reason, '/planner');
  }

  if (!data.length) return 0;
  return (await tx.notification.createMany({ data, skipDuplicates: true })).count;
}

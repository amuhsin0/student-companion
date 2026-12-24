import type { Tx } from '@sc/db';
import type { Lang } from '@sc/planner';
import { langsOf } from '../common/lang.js';
import { ctx } from '../common/request-context.js';

// Course updates: course staff write to the students enrolled on their course (row-level security allows nothing else).
// Only for what a student has to know: an announcement, an exam or deadline that is new or has moved, and new material
// once a day per course. The other kinds are reminders, which each student's own plan gives (see reminders.ts).

export interface Message {
  title: string;
  body?: string | null;
}

/** A message as it is, or one written in each reader's language. */
export type Localized = Message | ((lang: Lang) => Message);

export const courseLink = (courseId: string) => `/courses?course=${courseId}`;

/** Several updates made within this time go to people's phones as one. */
const TOGETHER_MS = 5 * 60_000;

interface Extra {
  /** About something today or in the next two days: sent straight away, and does not count towards the day's two pushes. */
  urgent?: boolean;
  /** Written only once per person with the same key. */
  once?: string;
}

/** To every student enrolled on a course, but not whoever made the change. The caller must be able to edit the course. */
export async function notifyStudents(tx: Tx, universityId: string, courseId: string, m: Localized, { urgent = false, once }: Extra = {}) {
  const me = ctx().userId;
  const rows = await tx.enrollment.findMany({ where: { courseId, role: 'STUDENT', ...(me ? { userId: { not: me } } : {}) }, select: { userId: true } });
  if (!rows.length) return 0;
  const langs = typeof m === 'function' ? await langsOf(tx, rows.map((r) => r.userId)) : null;
  const made = new Map<Lang, Message>();
  const write = (userId: string): Message => {
    if (typeof m !== 'function') return m;
    const lang = langs?.get(userId) ?? 'en';
    if (!made.has(lang)) made.set(lang, m(lang));
    return made.get(lang)!;
  };
  const now = new Date();
  const r = await tx.notification.createMany({
    data: rows.map(({ userId }) => {
      const x = write(userId);
      return {
        universityId, userId, courseId, kind: 'course', title: x.title, body: x.body ?? null, link: courseLink(courseId),
        urgent, pushAfter: urgent ? null : new Date(now.getTime() + TOGETHER_MS), dedupeKey: once ?? null, createdAt: now,
      };
    }),
    skipDuplicates: !!once,
  });
  return r.count;
}

/** True for a date that is today or in the next two days, by the server's clock. */
export const isClose = (date: Date, now = new Date()) => {
  const days = (date.getTime() - now.getTime()) / 86_400_000;
  return days > -1.5 && days <= 2;
};

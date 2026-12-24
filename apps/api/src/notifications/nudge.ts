// Study reminders, in the spirit of a language-learning app: one nudge a day at the time the person usually studies,
// a "your streak ends at midnight" nudge in the evening when a streak is at stake, and a cheer when a streak reaches
// 3, 7, 14, 30... days. They say something useful (today's plan, the next exam, the next topic), never come at night,
// and stop by themselves when they go unanswered.
import type { Tx } from '@sc/db';
import { addDays, type Ymd } from '@sc/planner';
import { langOf } from '../common/lang.js';
import { courseLink } from './notify.js';
import { enrolledCourses, type Who } from '../planner/official.js';
import { fromYmd, localNow, toYmd } from '../planner/planner.store.js';
import { nudges } from './nudge-phrases.js';

/** Streak lengths worth a cheer. */
export const MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365];
/** Nothing before 08:00 or after 21:30 where the person is. */
export const EARLIEST = 8 * 60;
export const LATEST = 21 * 60 + 30;
/** Before anything is known about when someone studies. */
export const DEFAULT_TIME = 18 * 60;
/** The daily nudge goes in the 3 hours from the study time; the streak saver from 20:00 (or 2 hours after it). */
const DAY_WINDOW = 180;
const SAVER_FROM = 20 * 60;
/** After this many daily nudges in a row with no study, one last note says they are paused, then nothing. */
export const GIVE_UP_AFTER = 3;

export interface Facts {
  /** Minutes since midnight where the person is. */
  now: number;
  /** When the daily nudge is due, in minutes since midnight. */
  studyAt: number;
  /** Studied today: a session ticked done, a quiz taken, a topic marked or flashcards reviewed. */
  activeToday: boolean;
  /** Days in a row studied, ending yesterday. */
  streak: number;
  /** Daily nudges written since they last studied. */
  ignored: number;
  /** Which nudges today already has. */
  sentToday: Set<Slot>;
}
export type Slot = 'day' | 'saver' | 'streak';
export type Decision = { slot: 'day'; pause: boolean } | { slot: 'saver' } | { slot: 'streak'; days: number } | null;

/** Which nudge, if any, is due now. Pure, so the rules can be tested on their own. */
export function decide(f: Facts): Decision {
  if (f.now < EARLIEST || f.now >= LATEST) return null;
  if (f.activeToday) {
    const days = f.streak + 1;
    return MILESTONES.includes(days) && !f.sentToday.has('streak') ? { slot: 'streak', days } : null;
  }
  if (f.ignored > GIVE_UP_AFTER) return null;
  const at = Math.min(Math.max(f.studyAt, EARLIEST), LATEST - 60);
  if (!f.sentToday.has('day') && f.now >= at && f.now < at + DAY_WINDOW) return { slot: 'day', pause: f.ignored === GIVE_UP_AFTER };
  if (f.streak >= 2 && f.ignored < GIVE_UP_AFTER && !f.sentToday.has('saver') && f.now >= Math.max(SAVER_FROM, at + 120)) return { slot: 'saver' };
  return null;
}

/** The middle of the times someone studied lately, on the quarter hour, or null with too little to go on. */
export function usualTime(minutes: number[]): number | null {
  if (minutes.length < 3) return null;
  const sorted = [...minutes].sort((a, b) => a - b);
  const mid = sorted[Math.floor(sorted.length / 2)]!;
  return Math.round(mid / 15) * 15;
}

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Writes the study nudge that is due for this person now, if any, under their own identity. Returns how many it wrote.
 * Called for each person by the background tick, which runs every few minutes.
 */
export async function nudge(tx: Tx, who: Who, timezone: string, now: Date): Promise<number> {
  const pref = await tx.notificationPreference.findFirst({ select: { muted: true, studyTime: true } });
  if (pref?.muted.includes('study')) return 0;
  const { today, nowMinutes } = localNow(timezone, now);
  if (nowMinutes < EARLIEST || nowMinutes >= LATEST) return 0;
  const dayOf = (d: Date) => localNow(timezone, d).today;
  const since = new Date(now.getTime() - 40 * 86_400_000);

  const [doneDays, studyDays, quizzes, marked, doneTimes, sentRows] = await Promise.all([
    tx.plannerItem.findMany({ where: { done: true, date: { gte: fromYmd(addDays(today, -400)), lte: fromYmd(today) } }, select: { date: true }, distinct: ['date'] }),
    tx.studyDay.findMany({ where: { day: { gte: fromYmd(addDays(today, -400)), lte: fromYmd(today) } }, select: { day: true } }),
    tx.quizAttempt.findMany({ where: { createdAt: { gte: new Date(now.getTime() - 400 * 86_400_000) } }, select: { createdAt: true } }),
    tx.courseTopicProgress.findMany({ where: { updatedAt: { gte: since }, status: { not: 'new' } }, select: { updatedAt: true } }),
    tx.plannerItem.findMany({ where: { done: true, updatedAt: { gte: since } }, select: { updatedAt: true } }),
    tx.studyNudge.findMany({ where: { day: { gte: fromYmd(addDays(today, -60)) } }, select: { day: true, slot: true } }),
  ]);

  // The streak counts as My Progress does: a day with a session ticked done, a quiz taken, a topic marked studied or flashcards reviewed.
  const active = new Set<Ymd>([...doneDays.map((d) => toYmd(d.date)), ...studyDays.map((d) => toYmd(d.day)), ...quizzes.map((q) => dayOf(q.createdAt))]);
  let streak = 0;
  for (let d = addDays(today, -1); active.has(d) && streak < 400; d = addDays(d, -1)) streak++;
  const activeToday = active.has(today);

  let lastActive: Ymd | null = null;
  for (const d of active) if (d < today && (!lastActive || d > lastActive)) lastActive = d;
  const sentToday = new Set(sentRows.filter((r) => toYmd(r.day) === today).map((r) => r.slot as Slot));
  const ignored = sentRows.filter((r) => r.slot === 'day' && toYmd(r.day) < today && (!lastActive || toYmd(r.day) > lastActive)).length;

  const times = [...quizzes.filter((q) => q.createdAt >= since).map((q) => q.createdAt), ...marked.map((m) => m.updatedAt), ...doneTimes.map((d) => d.updatedAt)]
    .map((d) => localNow(timezone, d).nowMinutes);
  const studyAt = pref?.studyTime ? minutesOf(pref.studyTime) : (usualTime(times) ?? DEFAULT_TIME);

  const decision = decide({ now: nowMinutes, studyAt, activeToday, streak, ignored, sentToday });
  if (!decision) return 0;

  const say = nudges(await langOf(tx, who.userId));
  let message: { title: string; body: string; link: string } | null = null;
  if (decision.slot === 'streak') {
    message = { title: say.milestoneTitle(decision.days), body: say.milestoneBody, link: '/progress' };
  } else if (decision.slot === 'saver') {
    message = { title: say.saverTitle(streak), body: say.saverBody, link: '/dashboard' };
  } else if (decision.pause) {
    message = { title: say.pauseTitle, body: say.pauseBody, link: '/settings' };
  } else {
    message = await dailyMessage(tx, who, today, { streak, away: lastActive ? daysBetween(lastActive, today) : null, say });
    if (!message) return 0;
  }

  // The log first: if another tick got here at the same moment, its row wins and this one writes nothing.
  const logged = await tx.studyNudge.createMany({ data: [{ ...who, day: fromYmd(today), slot: decision.slot }], skipDuplicates: true });
  if (!logged.count) return 0;
  await tx.notification.create({
    data: { ...who, kind: 'study', title: message.title, body: message.body, link: message.link, dedupeKey: `study:${decision.slot}:${today}` },
  });
  return 1;
}

const daysBetween = (a: Ymd, b: Ymd) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** The daily nudge says the most useful thing there is: a comeback, an exam this week, today's plan, a streak, the next topic. */
async function dailyMessage(tx: Tx, who: Who, today: Ymd, c: { streak: number; away: number | null; say: ReturnType<typeof nudges> }) {
  const { say } = c;
  const [items, own, ownTopics, official] = await Promise.all([
    tx.plannerItem.findMany({ where: { date: fromYmd(today), done: false }, orderBy: { start: 'asc' }, select: { title: true, minutes: true } }),
    tx.assessment.findMany({ where: { done: false, date: { gte: fromYmd(addDays(today, 4)), lte: fromYmd(addDays(today, 7)) } }, orderBy: { date: 'asc' }, select: { title: true, date: true } }),
    tx.studyTopic.findMany({ where: { status: 'new' }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], take: 1, select: { title: true, course: { select: { title: true } } } }),
    enrolledCourses(tx, who),
  ]);
  if (!items.length && !official.length && !ownTopics.length && !(await tx.studyCourse.count())) return null; // Nothing set up to study yet.

  // Exams 4 to 7 days away: the reminders for exams nearer than that already go out on their own.
  const exams = [
    ...own.map((a) => ({ title: a.title, date: toYmd(a.date) })),
    ...official.flatMap((o) => o.assessments.map((a) => ({ title: `${o.title} ${a.title}`, date: toYmd(a.date) }))),
  ].filter((a) => a.date >= addDays(today, 4) && a.date <= addDays(today, 7)).sort((a, b) => a.date.localeCompare(b.date));
  const nextOfficial = official.flatMap((o) => o.topics.filter((t) => t.status === 'new').map((t) => ({ topic: t.title, course: o.title, link: courseLink(o.id) })))[0];
  const next = nextOfficial ?? (ownTopics[0] ? { topic: ownTopics[0].title, course: ownTopics[0].course.title, link: '/planner' } : null);

  if (c.away !== null && c.away >= 3) return { title: say.backTitle, body: next ? say.topicTitle(next.topic) : say.backBody, link: next?.link ?? '/dashboard' };
  if (exams[0]) return { title: say.examTitle(exams[0].title, daysBetween(today, exams[0].date)), body: say.examBody, link: '/planner' };
  if (items[0]) return { title: say.planTitle(items.length), body: say.planBody(items[0].title, items[0].minutes), link: '/dashboard' };
  if (c.streak >= 1) return { title: say.streakTitle(c.streak), body: say.streakBody, link: '/dashboard' };
  if (next) return { title: say.topicTitle(next.topic), body: say.topicBody(next.course), link: next.link };
  const g = say.generic[Number(today.slice(8, 10)) % say.generic.length]!;
  return { title: g.title, body: g.body, link: '/dashboard' };
}

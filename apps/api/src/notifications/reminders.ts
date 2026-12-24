// A person's study, exam and assignment reminders, written under their own identity from the plan and dates as they are now.
// So work that is done, moved or deleted takes its reminder with it, and a new date gets a new one.
import type { Tx } from '@sc/db';
import { addDays, type Lang, type Ymd } from '@sc/planner';
import { DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from '@sc/schemas';
import { langOf } from '../common/lang.js';
import { assessmentLabel, enrolledCourses, type Who } from '../planner/official.js';
import { fromYmd, needsReplan, replan, settingsFor, toYmd } from '../planner/planner.store.js';
import { courseLink } from './notify.js';
import { dayText, notices } from './phrases.js';
import { dueKind, localTime, outlook, type DueItem, type Reminder, type Session } from './rules.js';

type PrefsRow = { enabled: boolean; studyLead: number | null; exams: boolean; assignments: boolean; quietFrom: string | null; quietTo: string | null };
/** What someone chose, from their row; the defaults until they choose. */
export function prefsFrom(p: PrefsRow | null): NotificationPrefs {
  if (!p) return DEFAULT_NOTIFICATION_PREFS;
  return {
    enabled: p.enabled, studyLead: p.studyLead as NotificationPrefs['studyLead'], exams: p.exams, assignments: p.assignments,
    quiet: p.quietFrom && p.quietTo ? { from: p.quietFrom, to: p.quietTo } : null,
  };
}

interface Due extends DueItem {
  /** With its course: "Electronic Circuits Final exam". */
  name: string;
  time: string | null;
  link: string;
  courseId: string | null;
}
interface Planned extends Session {
  title: string;
}

/** An exam or assignment the student typed in, named with its course unless the name has it already. */
const ownLabel = (course: string, title: string) => (title.toLowerCase().includes(course.toLowerCase()) ? title : `${course} ${title}`);

/** On how many days before today they had a study reminder and have not studied, or saved their settings, since. */
export async function ignoredDays(tx: Tx, timezone: string, now: Date): Promise<number> {
  const since = new Date(now.getTime() - 14 * 86_400_000);
  const notes = await tx.notification.findMany({ where: { kind: 'study', dedupeKey: { startsWith: 'study:' }, createdAt: { gte: since, lte: now } }, select: { createdAt: true } });
  if (!notes.length) return 0;
  const [session, quiz, studied, saved] = await Promise.all([
    tx.plannerItem.findFirst({ where: { done: true, updatedAt: { gte: since } }, orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
    tx.quizAttempt.findFirst({ where: { createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    // Topics ticked and flashcards reviewed. It is their own date already.
    tx.studyDay.findFirst({ orderBy: { day: 'desc' }, select: { day: true } }),
    tx.notificationPreference.findFirst({ select: { updatedAt: true } }),
  ]);
  const day = (d: Date) => localTime(timezone, d).day;
  const today = day(now);
  const lastDay = [session?.updatedAt, quiz?.createdAt, saved?.updatedAt].map((d) => (d ? day(d) : '')).concat(studied ? toYmd(studied.day) : '').sort().at(-1)!;
  return new Set(notes.map((n) => day(n.createdAt)).filter((d) => d < today && d > lastDay)).size;
}

/** The plan is brought up to today first, if a day has passed or a course has changed. Then writes, corrects and takes back reminders, and notes when to look again. */
export async function refreshReminders(tx: Tx, who: Who, now: Date): Promise<{ replanned: boolean; written: number }> {
  // The lock replan() takes, so a change to the plan cannot slip in between reading it and noting the next time.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${who.universityId + ':' + who.userId}, 0))`;
  let s = await settingsFor(tx, who);
  const replanned = await needsReplan(tx, who, s, now);
  if (replanned) {
    await replan(tx, who, now);
    s = await settingsFor(tx, who);
  }
  const prefs = prefsFrom(await tx.notificationPreference.findFirst());
  const { day: today } = localTime(s.timezone, now);
  const tomorrow = addDays(today, 1);

  const [own, official, items] = await Promise.all([
    tx.assessment.findMany({ where: { done: false, date: { gt: fromYmd(today) } }, include: { course: { select: { title: true } } } }),
    enrolledCourses(tx, who),
    tx.plannerItem.findMany({ where: { date: { gte: fromYmd(today), lte: fromYmd(tomorrow) } }, select: { title: true, date: true, start: true, minutes: true, done: true, source: true, locked: true, updatedAt: true } }),
  ]);
  const due: Due[] = [
    ...own.map((a) => ({ id: a.id, kind: dueKind(a.type), date: toYmd(a.date), changedAt: a.updatedAt, name: ownLabel(a.course.title, a.title), time: a.time, link: '/planner', courseId: null })),
    ...official.flatMap((c) =>
      c.assessments
        .filter((a) => !a.done && toYmd(a.date) > today)
        .map((a) => ({ id: a.id, kind: dueKind(a.type), date: toYmd(a.date), changedAt: a.updatedAt, name: assessmentLabel(c, a), time: a.time, link: courseLink(c.id), courseId: c.id })),
    ),
  ];
  const sessions: Planned[] = items.map((x) => ({ title: x.title, date: toYmd(x.date), start: x.start, minutes: x.minutes, done: x.done, movedAt: x.source === 'student' || x.locked ? x.updatedAt : null }));
  const lastStudy = await tx.notification.findFirst({ where: { kind: 'study', createdAt: { lte: now } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  const o = outlook({ now, timezone: s.timezone, prefs, due, sessions, lastStudy: lastStudy?.createdAt ?? null, ignored: prefs.studyLead === null ? 0 : await ignoredDays(tx, s.timezone, now) });

  const written = await save(tx, who, o.reminders, await langOf(tx, who.userId), now);
  // Not through Prisma, which would move updated_at: the daily email takes the time zone someone set last. (As text, since
  // Prisma gives raw SQL a Date without its zone.)
  await tx.$executeRaw`UPDATE planner_settings SET next_reminder_at = ${o.next.toISOString()}::timestamptz, next_deadline_at = ${o.nextDeadline?.toISOString() ?? null}::timestamptz WHERE id = ${s.id}::uuid`;
  return { replanned, written };
}

async function save(tx: Tx, who: Who, reminders: Reminder<Due, Planned>[], lang: Lang, now: Date): Promise<number> {
  const right = new Map(reminders.map((r) => [r.key, { r, text: wording(r, lang) }]));
  const there = await tx.notification.findMany({
    where: { kind: { in: ['study', 'exam', 'assignment'] }, dismissedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    select: { id: true, dedupeKey: true, title: true, body: true },
  });
  // No longer true: done, moved, deleted, or a later reminder has taken its place.
  const gone = there.filter((n) => !right.has(n.dedupeKey ?? '')).map((n) => n.id);
  if (gone.length) await tx.notification.updateMany({ where: { id: { in: gone } }, data: { dismissedAt: now, pushDue: false } });
  // Still true, but renamed, at another time of day, or in another language now. It is not pushed again.
  for (const n of there) {
    const text = right.get(n.dedupeKey ?? '')?.text;
    if (text && right.get(n.dedupeKey!)!.r.kind !== 'study' && (text.title !== n.title || text.body !== n.body)) await tx.notification.update({ where: { id: n.id }, data: text });
  }
  // True again (marked done by mistake, or moved back) and not removed by the person: it is shown again, but not pushed.
  await tx.notification.updateMany({ where: { dedupeKey: { in: [...right.values()].filter((x) => x.r.kind !== 'study').map((x) => x.r.key) }, dismissedAt: { not: null }, readAt: null }, data: { dismissedAt: null } });
  const fresh = [...right.values()].filter((x) => x.r.fresh);
  if (!fresh.length) return 0;
  const made = await tx.notification.createMany({
    data: fresh.map(({ r, text }) => ({
      ...who, ...text, kind: r.kind, dedupeKey: r.key, expiresAt: r.expiresAt, createdAt: now,
      ...(r.kind === 'study' ? { link: '/planner' } : { link: r.item.link, courseId: r.item.courseId, urgent: r.days === 1 }),
    })),
    skipDuplicates: true, // Written already, and perhaps removed since.
  });
  return made.count;
}

function wording(r: Reminder<Due, Planned>, lang: Lang): { title: string; body: string } {
  const say = notices(lang);
  if (r.kind === 'study') return { title: say.study, body: r.last ? say.studyLastBody : say.studyBody(r.first.title, r.first.start) };
  const { name, date, time } = r.item;
  const when = dayText(lang, fromYmd(date as Ymd), time);
  if (r.kind === 'exam') return r.days === 1 ? { title: say.examTomorrow(name), body: say.examTomorrowBody(time) } : { title: say.examSoon(name), body: say.examSoonBody(when) };
  return r.days === 1 ? { title: say.workTomorrow(name), body: say.workTomorrowBody(time) } : { title: say.workSoon(name), body: say.workSoonBody(when) };
}

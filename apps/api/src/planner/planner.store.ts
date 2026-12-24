// Turns a student's planner rows into the engine's input, runs the engine, and saves the result.
// Everything here takes a transaction that already carries the student's identity, so
// row-level security limits every read and write to that student's own plan.
import type { Tx } from '@sc/db';
import { addDays, describeSession, plan, type Lang, type PlanInput, type PlannerItem, type PlanResult, type Ymd } from '@sc/planner';
import { langOf } from '../common/lang.js';
import { enrolledCourses, officialInputs, officialStamp } from './official.js';

export interface Who {
  userId: string;
  universityId: string;
}

/** Unfinished planner sessions from up to this many days ago are still moved forward. */
export const CARRY_DAYS = 14;

export const toYmd = (d: Date): Ymd => d.toISOString().slice(0, 10);
export const fromYmd = (s: Ymd): Date => new Date(`${s}T00:00:00Z`);

/** Today's date and the minutes since midnight in the student's time zone. */
export function localNow(timezone: string, now: Date): { today: Ymd; nowMinutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { today: `${parts.year}-${parts.month}-${parts.day}`, nowMinutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Remembers that the student studied today, for things that leave no day behind: marking a topic, or going through flashcards. */
export async function studiedOn(tx: Tx, who: Who, today: Ymd) {
  await tx.studyDay.createMany({ data: [{ userId: who.userId, universityId: who.universityId, day: fromYmd(today) }], skipDuplicates: true });
}

export interface ReportEntry {
  id: string;
  title: string;
  date: Ymd;
}
export interface PlanReport {
  unplaced: ReportEntry[];
  atRisk: PlanResult['atRisk'];
  /** The language the plan was written in. Missing on plans written before languages: English. */
  lang?: Lang;
}

type ItemRow = Awaited<ReturnType<Tx['plannerItem']['findMany']>>[number];

export function itemDto(r: ItemRow): PlannerItem {
  return {
    id: r.id,
    date: toYmd(r.date),
    start: r.start,
    minutes: r.minutes,
    title: r.title,
    kind: r.kind as PlannerItem['kind'],
    source: r.source as PlannerItem['source'],
    ...(r.locked ? { locked: true } : {}),
    ...(r.done ? { done: true } : {}),
    ...(r.courseId ? { courseId: r.courseId } : {}),
    ...(r.assessmentId ? { assessmentId: r.assessmentId } : {}),
    ...(r.topicId ? { topicId: r.topicId } : {}),
    ...(r.why ? { why: r.why } : {}),
    ...(r.rescheduledFrom ? { rescheduledFrom: toYmd(r.rescheduledFrom) } : {}),
  };
}

/**
 * The student's settings, made with the defaults the first time. A new student's first page load asks for them from several
 * requests at once, so the row is made with INSERT ... ON CONFLICT DO NOTHING (Prisma's upsert does a plain insert here, which the second request would fail).
 */
export async function settingsFor(tx: Tx, who: Who) {
  const found = await tx.plannerSettings.findFirst();
  if (found) return found;
  await tx.$executeRaw`
    INSERT INTO planner_settings (id, university_id, user_id, updated_at)
    VALUES (uuidv7(), ${who.universityId}::uuid, ${who.userId}::uuid, now())
    ON CONFLICT (university_id, user_id) DO NOTHING`;
  return tx.plannerSettings.findFirstOrThrow();
}

/**
 * Rebuilds the student's plan from now on. Sessions they added, done sessions and locked
 * sessions stay; every other planner session from the carry window on is replaced.
 */
export async function replan(tx: Tx, who: Who, now: Date): Promise<PlanReport> {
  // One replan at a time per student, so two quick changes cannot both insert a plan.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${who.universityId + ':' + who.userId}, 0))`;

  const s = await settingsFor(tx, who);
  const lang = await langOf(tx, who.userId);
  const { today, nowMinutes } = localNow(s.timezone, now);
  const from = addDays(today, -CARRY_DAYS);
  const until = addDays(today, s.horizonDays);

  const [courses, topics, assessments, fixed, items] = await Promise.all([
    tx.studyCourse.findMany({ orderBy: { createdAt: 'asc' } }),
    tx.studyTopic.findMany({ orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
    tx.assessment.findMany({ where: { date: { gte: fromYmd(today) } }, orderBy: { date: 'asc' } }),
    tx.fixedEvent.findMany({ where: { OR: [{ date: null }, { date: { gte: fromYmd(today), lt: fromYmd(until) } }] } }),
    tx.plannerItem.findMany({ where: { date: { gte: fromYmd(from) } }, orderBy: [{ date: 'asc' }, { start: 'asc' }] }),
  ]);
  // Official courses the student is enrolled on, beside the ones they typed in.
  const seen = await officialStamp(tx, who);
  const enrolled = await enrolledCourses(tx, who);
  const official = officialInputs(enrolled, today, lang);

  const input: PlanInput = {
    today,
    nowMinutes,
    settings: {
      startTime: s.startTime,
      endTime: s.endTime,
      dailyMinutes: s.dailyMinutes,
      sessionMinutes: s.sessionMinutes,
      breakMinutes: s.breakMinutes,
      daysOff: s.daysOff,
      horizonDays: s.horizonDays,
      freeEvenings: s.freeEvenings,
      eveningStart: s.eveningStart,
    },
    courses: [...courses.map((c) => ({ id: c.id, title: c.title, difficulty: c.difficulty })), ...official.courses],
    topics: [...topics.map((t) => ({ id: t.id, courseId: t.courseId, title: t.title, status: t.status as 'new' | 'studied' | 'mastered' })), ...official.topics],
    assessments: [...official.assessments, ...assessments.map((a) => ({
      id: a.id,
      courseId: a.courseId,
      title: a.title,
      type: a.type as PlanInput['assessments'][number]['type'],
      date: toYmd(a.date),
      ...(a.time ? { time: a.time } : {}),
      topicIds: a.topicIds,
      ...(a.done ? { done: true } : {}),
      ...(a.weightPercent != null ? { weightPercent: a.weightPercent } : {}),
    }))],
    fixed: [...official.fixed, ...fixed.map((f) => ({
      id: f.id,
      title: f.title,
      kind: f.kind as 'class' | 'university' | 'personal',
      ...(f.weekday != null ? { weekday: f.weekday } : {}),
      ...(f.date ? { date: toYmd(f.date) } : {}),
      ...(f.start && f.end ? { start: f.start, end: f.end } : {}),
      ...(f.travelMinutes ? { travelMinutes: f.travelMinutes } : {}),
    }))],
    // Planner sessions for a course that no longer exists are dropped, not carried forward.
    items: items.map(itemDto).filter((x) => x.source !== 'auto' || x.done || x.locked || !x.courseId || courses.some((c) => c.id === x.courseId) || official.courses.some((c) => c.id === x.courseId)),
    // From the Study Library: cards due today or overdue, and mistakes not yet put right.
    flashcardsDue: await tx.flashcard.count({ where: { dueDate: { lte: fromYmd(today) } } }),
    openMistakes: await tx.mistake.count({ where: { resolved: false } }),
    lang,
  };

  const result = plan(input);

  // A session that comes out exactly as it was keeps its row and id, so a screen holding it
  // can still mark it done; the rest of the planner's open sessions are replaced.
  const sig = (x: PlannerItem) => [x.date, x.start, x.minutes, x.kind, x.title, x.courseId ?? '', x.assessmentId ?? '', x.topicId ?? '', x.why ?? '', x.rescheduledFrom ?? ''].join('|');
  const open = new Map<string, string[]>();
  for (const it of input.items) {
    if (it.source !== 'auto' || it.done || it.locked || it.date < today) continue;
    open.set(sig(it), [...(open.get(sig(it)) ?? []), it.id]);
  }
  const keep = new Set(result.unplaced.map((u) => u.id));
  const fresh: PlannerItem[] = [];
  for (const x of result.items) {
    if (x.source !== 'auto' || x.done || x.locked) continue;
    const same = open.get(sig(x))?.shift();
    if (same) keep.add(same);
    else fresh.push(x);
  }

  // Done sessions and the ones the student moved stay as they are. But after a change of language they are named again in it,
  // and after a change to their courses those for an exam or deadline are, as their names have the course's title in them.
  const newLanguage = ((s.lastReport as PlanReport | null)?.lang ?? 'en') !== lang;
  if (newLanguage || seen !== (s.officialSeen ?? '')) {
    // The enrolled courses' past exams too: a done session may have been for one.
    const assessments = new Map([...officialInputs(enrolled, '', lang).assessments, ...input.assessments].map((a) => [a.id, a]));
    const topics = new Map(input.topics.map((t) => [t.id, t]));
    const lookup = { assessment: (id: string) => assessments.get(id), topic: (id: string) => topics.get(id) };
    for (const it of input.items) {
      if (it.source !== 'auto' || (!it.done && !it.locked)) continue;
      if (!newLanguage && !(it.assessmentId && assessments.has(it.assessmentId))) continue;
      const d = describeSession(it, lookup, lang);
      if (d.title !== it.title || d.why !== (it.why ?? null)) await tx.plannerItem.update({ where: { id: it.id }, data: { title: d.title, why: d.why } });
    }
  }

  await tx.plannerItem.deleteMany({
    where: { source: 'auto', done: false, locked: false, date: { gte: fromYmd(from) }, id: { notIn: [...keep] } },
  });
  if (fresh.length) {
    await tx.plannerItem.createMany({
      data: fresh.map((x) => ({
        universityId: who.universityId,
        userId: who.userId,
        date: fromYmd(x.date),
        start: x.start,
        minutes: x.minutes,
        title: x.title,
        kind: x.kind,
        source: 'auto',
        courseId: x.courseId ?? null,
        assessmentId: x.assessmentId ?? null,
        topicId: x.topicId ?? null,
        why: x.why ?? null,
        rescheduledFrom: x.rescheduledFrom ? fromYmd(x.rescheduledFrom) : null,
      })),
    });
  }

  const report: PlanReport = {
    unplaced: result.unplaced.map((u) => ({ id: u.id, title: u.title, date: u.rescheduledFrom ?? u.date })),
    atRisk: result.atRisk,
    lang,
  };
  await tx.plannerSettings.update({ where: { id: s.id }, data: { plannedAt: now, lastReport: report as object, officialSeen: seen, nextReminderAt: null } }); // Reminders follow the new plan.
  return report;
}

/**
 * True when the plan needs rebuilding: a new day has started, an enrolled course changed since, or the student chose
 * another language (the plan is written in theirs).
 */
export async function needsReplan(tx: Tx, who: Who, s: { plannedAt: Date | null; timezone: string; officialSeen: string | null; lastReport: unknown }, now: Date) {
  if (isStale(s.plannedAt, s.timezone, now) || (await officialStamp(tx, who)) !== (s.officialSeen ?? '')) return true;
  return ((s.lastReport as PlanReport | null)?.lang ?? 'en') !== (await langOf(tx, who.userId));
}

export function isStale(plannedAt: Date | null, timezone: string, now: Date): boolean {
  if (!plannedAt) return true;
  return localNow(timezone, plannedAt).today < localNow(timezone, now).today;
}

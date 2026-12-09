import { addDays, daysBetween, fromMinutes, shortDate, toMinutes, weekday } from './time.js';
import type {
  Assessment,
  AssessmentType,
  AtRisk,
  FixedEvent,
  ItemKind,
  PlanInput,
  PlannerItem,
  PlanResult,
  Topic,
  Ymd,
} from './types.js';

/** Name, how much an assessment of this type pulls on study time, and whether it is submitted work. */
export const ASSESSMENT_TYPES: Record<AssessmentType, { name: string; weight: number; work: boolean }> = {
  final: { name: 'Final exam', weight: 4, work: false },
  midterm: { name: 'Midterm', weight: 3, work: false },
  quiz: { name: 'Quiz', weight: 2, work: false },
  lab: { name: 'Lab exam', weight: 1.6, work: false },
  assignment: { name: 'Assignment', weight: 2, work: true },
  project: { name: 'Project', weight: 2, work: true },
  report: { name: 'Report', weight: 1.5, work: true },
};

/** Only assessments this many days away or closer get study sessions. */
const LOOKAHEAD_DAYS = 21;
/** Exam-day reviews may start this early, before the student's usual start time. */
const EARLIEST_REVIEW = 6 * 60;
const REVIEW_MINUTES = 30;
const SHORT_REVIEW_MINUTES = 20;
/** At most this many deadline-driven sessions in one day. */
const MAX_SESSIONS_A_DAY = 8;
/** When a free evening begins, unless the settings say otherwise. */
const DEFAULT_EVENING = '18:00';

/**
 * How much an assessment's share of the grade scales its type's weight: 20% counts as 1,
 * 10% as 0.75, 40% as 1.5, 60% as 2. With no share given, the type's weight stands.
 */
export function gradeFactor(weightPercent?: number): number {
  return weightPercent === undefined ? 1 : 0.5 + Math.min(100, Math.max(0, weightPercent)) / 40;
}

interface Interval {
  start: number;
  end: number;
}

const rank = (t: Topic | undefined) => (!t ? 0 : t.status === 'new' ? 0 : t.status === 'studied' ? 1 : 2);

function checkInput(input: PlanInput): void {
  const s = input.settings;
  const problems: string[] = [];
  if (!(s.sessionMinutes > 0)) problems.push('sessionMinutes must be more than 0');
  if (!(s.dailyMinutes >= 0)) problems.push('dailyMinutes must be 0 or more');
  if (!(s.breakMinutes >= 0)) problems.push('breakMinutes must be 0 or more');
  if (!(s.horizonDays >= 1 && s.horizonDays <= 60)) problems.push('horizonDays must be between 1 and 60');
  if (toMinutes(s.startTime) >= toMinutes(s.endTime)) problems.push('startTime must be before endTime');
  if (s.freeEvenings?.some((d) => !(d >= 0 && d <= 6))) problems.push('freeEvenings must be weekdays 0–6');
  for (const a of input.assessments) {
    if (a.weightPercent !== undefined && !(a.weightPercent >= 0 && a.weightPercent <= 100)) problems.push(`assessment ${a.id} weightPercent must be 0–100`);
  }
  for (const f of input.fixed) {
    if ((f.start === undefined) !== (f.end === undefined)) problems.push(`fixed event ${f.id} needs both start and end, or neither`);
    else if (f.start && f.end && toMinutes(f.start) >= toMinutes(f.end)) problems.push(`fixed event ${f.id} ends before it starts`);
    if ((f.weekday === undefined) === (f.date === undefined)) problems.push(`fixed event ${f.id} needs either weekday or date`);
    if (f.travelMinutes !== undefined && !(f.travelMinutes >= 0)) problems.push(`fixed event ${f.id} travelMinutes must be 0 or more`);
  }
  if (problems.length) throw new Error(`Invalid planner input: ${problems.join('; ')}`);
}

/**
 * Builds the student's study plan from today to the end of the horizon.
 *
 * Rules (ported from the original app's planner and extended):
 * - Classes, university calendar items and the student's own events are never overlapped, and a
 *   break is kept around each one. An all-day calendar item means no study that day.
 * - Sessions the student added, done sessions and locked sessions are kept exactly where they are.
 *   All other future auto sessions are rebuilt.
 * - An unfinished auto session from an earlier day, or from earlier today, moves to the next free slot.
 * - The day of an exam gets a short final review before it starts; the day work is due gets a final
 *   check before the deadline. These may sit before the usual start time, never over a fixed event.
 * - The day before an exam is a timed mock test, then a review of its mistakes.
 * - Other time goes to the assessments that matter most: weight of the assessment type × course
 *   difficulty × share of topics not yet mastered ÷ days left. Weakest topics come first.
 * - With no deadline in the next three weeks, time goes to the courses with the most unmastered work.
 * - Flashcard or mistake review fills a short gap at the end of the day.
 * - A day never holds more than the daily study limit, and nothing runs past the end time.
 * - Days off get no sessions, except the review on the day of an assessment.
 * - On a free evening nothing is planned after the evening starts, except a review before an
 *   assessment that evening.
 * - Travel time to and from a fixed event is kept free as well as the break.
 * - An assessment's share of the grade scales its type's weight (see gradeFactor).
 */
export function plan(input: PlanInput): PlanResult {
  checkInput(input);
  const { today, settings: s } = input;
  const dayStart = toMinutes(s.startTime);
  const studyEnd = toMinutes(s.endTime);
  const eveningStart = toMinutes(s.eveningStart ?? DEFAULT_EVENING);
  const gap = s.breakMinutes;
  const topicById = new Map(input.topics.map((t) => [t.id, t]));
  const courseById = new Map(input.courses.map((c) => [c.id, c]));
  const typeName = (a: Assessment) => ASSESSMENT_TYPES[a.type].name;

  // 1. Keep what the planner must not touch; collect unfinished auto sessions to move.
  const out: PlannerItem[] = [];
  const carry: PlannerItem[] = [];
  for (const it of input.items) {
    const auto = it.source === 'auto' && !it.done && !it.locked;
    if (it.date < today) {
      if (auto) carry.push(it);
      continue;
    }
    if (!auto) {
      out.push(it);
      continue;
    }
    // A session already moved once keeps its place in the queue (and its "Moved from" note)
    // until it is done, so replanning never quietly drops it.
    if (it.rescheduledFrom || (it.date === today && toMinutes(it.start) + it.minutes <= input.nowMinutes)) carry.push(it);
    // Other future auto sessions are dropped and planned again below.
  }
  carry.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));

  const fixedOn = (d: Ymd, wd: number) =>
    input.fixed.filter((f: FixedEvent) => (f.date !== undefined ? f.date === d : f.weekday === wd));
  const busyOn = (d: Ymd, wd: number): Interval[] => [
    ...fixedOn(d, wd)
      .filter((f) => f.start && f.end)
      .map((f) => ({ start: toMinutes(f.start!) - (f.travelMinutes ?? 0), end: toMinutes(f.end!) + (f.travelMinutes ?? 0) })),
    ...out.filter((x) => x.date === d).map((x) => ({ start: toMinutes(x.start), end: toMinutes(x.start) + x.minutes })),
  ];

  const upcoming = input.assessments
    .filter((a) => !a.done && a.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const studied = new Map<string, number>(); // assessment id → study sessions placed before it
  const pointer = new Map<string, number>(); // assessment id → next topic in its rotation
  let courseTurn = 0;

  for (let i = 0; i < s.horizonDays; i++) {
    const d = addDays(today, i);
    const wd = weekday(d);
    const allDayBlocked = fixedOn(d, wd).some((f) => !f.start);
    if (allDayBlocked) continue;
    const dayOff = s.daysOff.includes(wd);
    const dayEnd = s.freeEvenings?.includes(wd) ? Math.min(studyEnd, eveningStart) : studyEnd;

    let cap = s.dailyMinutes - out.filter((x) => x.date === d).reduce((sum, x) => sum + x.minutes, 0);
    const earliest = i === 0 ? Math.ceil((input.nowMinutes + 5) / 15) * 15 : 0;
    let clock = Math.max(dayStart, earliest);

    const conflicts = (st: number, len: number) =>
      busyOn(d, wd).find((b) => st < b.end + gap && st + len + gap > b.start);
    // First free start at or after the running clock, within the study hours.
    const slot = (len: number): number | null => {
      for (;;) {
        if (clock + len > dayEnd) return null;
        const hit = conflicts(clock, len);
        if (!hit) break;
        clock = hit.end + gap;
      }
      const st = clock;
      clock = st + len + gap;
      return st;
    };
    // Latest free start at or before `latest`, for exam-day reviews.
    const slotBefore = (latest: number, len: number): number | null => {
      const first = Math.floor(Math.min(latest, studyEnd - len) / 5) * 5;
      for (let st = first; st >= Math.max(EARLIEST_REVIEW, earliest); st -= 5) {
        if (!conflicts(st, len)) return st;
      }
      return null;
    };
    const add = (st: number, len: number, o: Partial<PlannerItem> & Pick<PlannerItem, 'title' | 'kind'>) => {
      out.push({ id: `auto:${d}:${fromMinutes(st)}`, date: d, start: fromMinutes(st), minutes: len, source: 'auto', ...o });
      cap -= len;
    };
    // Topics already on today's plan, done or not: the planner moves on to another topic
    // rather than putting the same one twice in a day.
    const onToday = (topicId: string) => out.some((x) => x.date === d && x.topicId === topicId);
    const put = (len: number, o: Partial<PlannerItem> & Pick<PlannerItem, 'title' | 'kind'>) => {
      const st = slot(len);
      if (st === null) return false;
      add(st, len, o);
      return true;
    };

    // 2. Reviews on the day of an assessment.
    for (const a of upcoming.filter((x) => x.date === d)) {
      const work = ASSESSMENT_TYPES[a.type].work;
      const at = a.time ? ` at ${a.time}` : '';
      const o = {
        title: work ? `Final check and submit: ${a.title}` : `Final review: ${a.title}`,
        kind: (work ? 'final-check' : 'final-review') as ItemKind,
        courseId: a.courseId,
        assessmentId: a.id,
        why: `${typeName(a)} today${at} · ${work ? 'check the requirements, then submit' : 'key formulas and your mistake notebook, no new material'}`,
      };
      if (a.time) {
        const st = slotBefore(toMinutes(a.time) - (work ? 60 : 20) - REVIEW_MINUTES, REVIEW_MINUTES);
        if (st !== null) add(st, REVIEW_MINUTES, o);
      } else {
        put(REVIEW_MINUTES, o);
      }
    }
    if (dayOff) continue;

    // 3. Unfinished sessions from earlier.
    while (carry.length && cap >= 30) {
      const c = carry[0]!;
      const len = Math.min(c.minutes, cap);
      const from = c.rescheduledFrom ?? c.date;
      const { id: _old, date: _d, start: _s, minutes: _m, ...rest } = c;
      if (!put(len, { ...rest, rescheduledFrom: from, why: `Moved from ${shortDate(from)} (unfinished)` })) break;
      carry.shift();
    }

    // 4. Sessions for upcoming assessments, most urgent first.
    const scored = upcoming
      .filter((a) => a.date > d && daysBetween(d, a.date) <= LOOKAHEAD_DAYS)
      .map((a) => {
        const left = daysBetween(d, a.date);
        const open = a.topicIds.length ? a.topicIds.filter((id) => rank(topicById.get(id)) < 2).length / a.topicIds.length : 1;
        const difficulty = courseById.get(a.courseId)?.difficulty ?? 3;
        return { a, left, score: (ASSESSMENT_TYPES[a.type].weight * gradeFactor(a.weightPercent) * difficulty * (0.4 + open)) / left };
      });
    const eve = new Map<string, number>(); // assessment id → mock sessions placed today
    for (let n = 0; cap >= 40 && scored.length && n < MAX_SESSIONS_A_DAY; n++) {
      scored.sort((x, y) => y.score - x.score);
      const it = scored[0]!;
      const a = it.a;
      const len = Math.min(s.sessionMinutes, cap);
      let why = `${typeName(a)} ${it.left === 1 ? 'tomorrow' : `in ${it.left} days`}`;
      let o: Partial<PlannerItem> & Pick<PlannerItem, 'title' | 'kind'>;
      if (ASSESSMENT_TYPES[a.type].work) {
        const names = a.topicIds.map((id) => topicById.get(id)?.title).filter(Boolean);
        if (names.length) why += ` · uses ${names.join(', ')}`;
        o = { title: `Work on: ${a.title}`, kind: 'work' };
      } else if (it.left === 1 && (eve.get(a.id) ?? 0) < 2) {
        const again = eve.get(a.id) === 1;
        o = again
          ? { title: `Review mock-test mistakes: ${a.title}`, kind: 'mock-review' }
          : { title: `Timed mock test: ${a.title}`, kind: 'mock-test' };
        why += again ? ' · fix what went wrong' : ' · rehearse under exam conditions';
        eve.set(a.id, (eve.get(a.id) ?? 0) + 1);
      } else {
        const order = [...a.topicIds].sort((x, y) => rank(topicById.get(x)) - rank(topicById.get(y)));
        let p = pointer.get(a.id) ?? 0;
        // Skip topics already on today's plan, unless every one of them is.
        for (let k = 0; k < order.length && onToday(order[p % order.length]!); k++) p++;
        pointer.set(a.id, p + 1);
        const t = order.length ? topicById.get(order[p % order.length]!) : undefined;
        if (!t) o = { title: `Study for ${a.title}`, kind: 'study' };
        else {
          const kind: ItemKind = t.status === 'new' ? 'learn' : t.status === 'studied' ? 'practice' : 'revise';
          o = { title: `${kind === 'learn' ? 'Learn' : kind === 'practice' ? 'Practice' : 'Revise'}: ${t.title}`, kind, topicId: t.id };
          why += t.status === 'new' ? ' · not studied yet' : t.status === 'studied' ? ' · studied, not yet proven in a quiz' : ' · mastered, keep it fresh';
        }
      }
      if (!put(len, { ...o, courseId: a.courseId, assessmentId: a.id, why })) break;
      studied.set(a.id, (studied.get(a.id) ?? 0) + 1);
      it.score *= 0.55;
    }

    // 5. No deadline coming: keep pace in the courses with the most work left.
    if (cap >= 40 && !scored.length && input.courses.length) {
      const left = (cid: string) => input.topics.filter((t) => t.courseId === cid && t.status !== 'mastered').length;
      const ranked = [...input.courses].sort((x, y) => left(y.id) * y.difficulty - left(x.id) * x.difficulty).filter((c) => left(c.id) > 0);
      if (ranked.length) {
        const c = ranked[courseTurn++ % Math.min(ranked.length, 3)]!;
        const pick = (status: string) => input.topics.find((x) => x.courseId === c.id && x.status === status && !onToday(x.id));
        const t = pick('new') ?? pick('studied');
        if (t) {
          const isNew = t.status === 'new';
          put(Math.min(s.sessionMinutes, cap), {
            title: `${isNew ? 'Learn' : 'Practice'}: ${t.title}`,
            kind: 'keep-pace',
            courseId: c.id,
            topicId: t.id,
            why: 'Keeping pace in a course with no deadline in the next three weeks',
          });
        }
      }
    }

    // 6. A short review to end the day.
    if (cap >= SHORT_REVIEW_MINUTES && (input.flashcardsDue > 0 || input.openMistakes > 0)) {
      const cards = input.flashcardsDue > 0;
      put(SHORT_REVIEW_MINUTES, {
        title: cards ? 'Flashcard review' : 'Mistake notebook review',
        kind: cards ? 'flashcards' : 'mistakes',
        why: cards
          ? i === 0 ? `${input.flashcardsDue} card${input.flashcardsDue > 1 ? 's' : ''} due · spaced repetition` : 'Spaced repetition'
          : `${input.openMistakes} open mistake${input.openMistakes > 1 ? 's' : ''} to revisit`,
      });
    }
  }

  // 7. Assessments in the horizon with no study time before them.
  const end = addDays(today, s.horizonDays);
  const atRisk: AtRisk[] = [];
  for (const a of upcoming) {
    if (a.date <= today || a.date >= end) continue;
    const needsWork = ASSESSMENT_TYPES[a.type].work || a.topicIds.length === 0 || a.topicIds.some((id) => rank(topicById.get(id)) < 2);
    const planned = studied.get(a.id) ?? 0;
    const own = out.some((x) => x.assessmentId === a.id && x.date < a.date && x.kind !== 'final-review' && x.kind !== 'final-check');
    if (needsWork && planned === 0 && !own) {
      atRisk.push({
        assessmentId: a.id,
        title: a.title,
        date: a.date,
        reason: ASSESSMENT_TYPES[a.type].work
          ? 'No free time found to work on this before it is due.'
          : 'No free study time found before this exam.',
      });
    }
  }

  out.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  return { items: out, unplaced: carry, atRisk };
}

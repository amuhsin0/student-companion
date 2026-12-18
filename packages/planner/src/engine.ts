import { dayAndMonth, nameInTitle, phrasesFor, type Lang, type TitlePhrase } from './phrases.js';
import { addDays, daysBetween, fromMinutes, toMinutes, weekday } from './time.js';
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

export interface SessionLookup {
  assessment: (id: string) => Assessment | undefined;
  topic: (id: string) => Topic | undefined;
}

/**
 * A planner session's title, and the line saying why it is there, written again in a language from what the session is
 * for: used when a session moves forward and when the student switches language. `why` is null when there is no line to
 * write (the old one is dropped rather than left in another language). Sessions the planner did not write keep their words.
 */
export function describeSession(it: PlannerItem, find: SessionLookup, lang?: Lang): { title: string; why: string | null } {
  const same = { title: it.title, why: it.why ?? null };
  if (it.source !== 'auto') return same;
  const P = phrasesFor(lang);
  const a = it.assessmentId ? find.assessment(it.assessmentId) : undefined;
  const t = it.topicId ? find.topic(it.topicId) : undefined;
  const left = a ? daysBetween(it.date, a.date) : 0;
  const due = a && left > 0 ? P.dueIn(P.types[a.type], left) : null;
  const and = (...parts: (string | null)[]) => (parts[0] === null ? null : parts.filter(Boolean).join(P.sep));
  const moved = it.rescheduledFrom ? P.moved(dayAndMonth(lang ?? 'en', it.rescheduledFrom)) : null;
  const out = (title: string, why: string | null) => ({ title, why: moved ?? why });
  // The test or topic may be gone from the plan (a test already past, say): the name is then taken from the old title,
  // in whichever language it was written, and the reason, which needs the test, is dropped.
  const again = (...phrases: TitlePhrase[]) => {
    const found = nameInTitle(it.title, phrases);
    return found ? out(found.phrase(P)(found.name), null) : same;
  };
  const topicPhrase = (kind: 'learn' | 'practice' | 'revise'): TitlePhrase => (Q) => (name) => Q.topic(kind, name);
  switch (it.kind) {
    case 'final-review':
      return a ? out(P.finalReview(a.title), P.dueToday(P.types[a.type], a.time) + P.sep + P.dueTodayExam) : again((Q) => Q.finalReview);
    case 'final-check':
      return a ? out(P.finalCheck(a.title), P.dueToday(P.types[a.type], a.time) + P.sep + P.dueTodayWork) : again((Q) => Q.finalCheck);
    case 'work': {
      if (!a) return again((Q) => Q.workOn);
      const names = a.topicIds.map((id) => find.topic(id)?.title).filter((x): x is string => !!x);
      return out(P.workOn(a.title), and(due, names.length ? P.uses(names) : null));
    }
    case 'mock-test':
      return a ? out(P.mockTest(a.title), and(due, P.rehearse)) : again((Q) => Q.mockTest);
    case 'mock-review':
      return a ? out(P.mockReview(a.title), and(due, P.fixWrong)) : again((Q) => Q.mockReview);
    case 'study':
      return a ? out(P.studyFor(a.title), due) : again((Q) => Q.studyFor);
    case 'learn':
    case 'practice':
    case 'revise':
      return t ? out(P.topic(it.kind, t.title), and(due, it.kind === 'learn' ? P.notStudied : it.kind === 'practice' ? P.notProven : P.keepFresh)) : again(topicPhrase(it.kind));
    case 'keep-pace':
      return t ? out(P.topic(t.status === 'new' ? 'learn' : 'practice', t.title), P.keepPace) : again(topicPhrase('learn'), topicPhrase('practice'));
    case 'flashcards':
      return out(P.flashcards, P.spaced);
    case 'mistakes':
      return out(P.mistakes, null);
    default:
      return same;
  }
}

/**
 * Builds the student's study plan from today to the end of the horizon.
 *
 * Rules (ported from the original app's planner and extended):
 * - Classes, university calendar items and the student's own events are never overlapped, and a
 *   break is kept around each one. An all-day calendar item means no study that day.
 * - Sessions the student added, done sessions and locked sessions are kept exactly where they are.
 *   All other future auto sessions are rebuilt.
 * - An unfinished auto session from an earlier day, or from earlier today, moves to the next free slot. One for a test
 *   moves only to a time before that test, and is dropped once the test is over or no time is left before it. A missed
 *   final review or final check is not moved: the review on the day of the test is planned again.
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
  // Titles and reasons are written in the student's language.
  const lang = input.lang ?? 'en';
  const P = phrasesFor(lang);
  const typeName = (a: Assessment) => P.types[a.type];
  const assessmentById = new Map(input.assessments.map((a) => [a.id, a]));
  const lookup: SessionLookup = { assessment: (id) => assessmentById.get(id), topic: (id) => topicById.get(id) };
  // A session moved forward is named again, so it reads in the student's current language.
  const retitle = (it: PlannerItem) => describeSession(it, lookup, lang).title;
  // The latest a moved session may end on day d and still come before its test: no limit when it is not for a test, or
  // its test is on a later day or has no time; -1 once the test is over (or gone from the plan, or done).
  const latestEnd = (it: PlannerItem, d: Ymd): number => {
    if (!it.assessmentId) return Infinity;
    const a = assessmentById.get(it.assessmentId);
    if (!a || a.done || a.date < d) return -1;
    return a.date === d && a.time ? toMinutes(a.time) : Infinity;
  };
  const worthMoving = (it: PlannerItem) => it.kind !== 'final-review' && it.kind !== 'final-check' && latestEnd(it, today) >= 0;

  // 1. Keep what the planner must not touch; collect unfinished auto sessions to move.
  const out: PlannerItem[] = [];
  const carry: PlannerItem[] = [];
  for (const it of input.items) {
    const auto = it.source === 'auto' && !it.done && !it.locked;
    if (it.date < today) {
      if (auto && worthMoving(it)) carry.push({ ...it, title: retitle(it) });
      continue;
    }
    if (!auto) {
      out.push(it);
      continue;
    }
    // A session already moved once keeps its place in the queue (and its "Moved from" note) until it is done, so
    // replanning never quietly drops it, unless its test is over.
    if ((it.rescheduledFrom || (it.date === today && toMinutes(it.start) + it.minutes <= input.nowMinutes)) && worthMoving(it)) carry.push({ ...it, title: retitle(it) });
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
      const o = {
        title: work ? P.finalCheck(a.title) : P.finalReview(a.title),
        kind: (work ? 'final-check' : 'final-review') as ItemKind,
        courseId: a.courseId,
        assessmentId: a.id,
        why: P.dueToday(typeName(a), a.time) + P.sep + (work ? P.dueTodayWork : P.dueTodayExam),
      };
      if (a.time) {
        const st = slotBefore(toMinutes(a.time) - (work ? 60 : 20) - REVIEW_MINUTES, REVIEW_MINUTES);
        if (st !== null) add(st, REVIEW_MINUTES, o);
      } else {
        put(REVIEW_MINUTES, o);
      }
    }
    if (dayOff) continue;

    // 3. Unfinished sessions from earlier, in the order they were missed. One that does not fit today waits for the next
    //    day; one for a test that would not end before the test starts is dropped.
    while (carry.length && cap >= 30) {
      const c = carry[0]!;
      const by = latestEnd(c, d);
      const len = Math.min(c.minutes, cap);
      const was = clock;
      const st = by < 0 ? null : slot(len);
      if (st !== null && st + len <= by) {
        const from = c.rescheduledFrom ?? c.date;
        const { id: _old, date: _d, start: _s, minutes: _m, ...rest } = c;
        add(st, len, { ...rest, rescheduledFrom: from, why: P.moved(dayAndMonth(lang, from)) });
        carry.shift();
        continue;
      }
      clock = was; // the slot found, if any, stays free for what comes next
      if (by === Infinity) break;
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
      let why = P.dueIn(typeName(a), it.left);
      let o: Partial<PlannerItem> & Pick<PlannerItem, 'title' | 'kind'>;
      if (ASSESSMENT_TYPES[a.type].work) {
        const names = a.topicIds.map((id) => topicById.get(id)?.title).filter(Boolean);
        if (names.length) why += P.sep + P.uses(names as string[]);
        o = { title: P.workOn(a.title), kind: 'work' };
      } else if (it.left === 1 && (eve.get(a.id) ?? 0) < 2) {
        const again = eve.get(a.id) === 1;
        o = again
          ? { title: P.mockReview(a.title), kind: 'mock-review' }
          : { title: P.mockTest(a.title), kind: 'mock-test' };
        why += P.sep + (again ? P.fixWrong : P.rehearse);
        eve.set(a.id, (eve.get(a.id) ?? 0) + 1);
      } else {
        const order = [...a.topicIds].sort((x, y) => rank(topicById.get(x)) - rank(topicById.get(y)));
        let p = pointer.get(a.id) ?? 0;
        // Skip topics already on today's plan, unless every one of them is.
        for (let k = 0; k < order.length && onToday(order[p % order.length]!); k++) p++;
        pointer.set(a.id, p + 1);
        const t = order.length ? topicById.get(order[p % order.length]!) : undefined;
        if (!t) o = { title: P.studyFor(a.title), kind: 'study' };
        else {
          const kind = t.status === 'new' ? 'learn' : t.status === 'studied' ? 'practice' : 'revise';
          o = { title: P.topic(kind, t.title), kind, topicId: t.id };
          why += P.sep + (t.status === 'new' ? P.notStudied : t.status === 'studied' ? P.notProven : P.keepFresh);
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
            title: P.topic(isNew ? 'learn' : 'practice', t.title),
            kind: 'keep-pace',
            courseId: c.id,
            topicId: t.id,
            why: P.keepPace,
          });
        }
      }
    }

    // 6. A short review to end the day.
    if (cap >= SHORT_REVIEW_MINUTES && (input.flashcardsDue > 0 || input.openMistakes > 0)) {
      const cards = input.flashcardsDue > 0;
      put(SHORT_REVIEW_MINUTES, {
        title: cards ? P.flashcards : P.mistakes,
        kind: cards ? 'flashcards' : 'mistakes',
        why: cards ? (i === 0 ? P.cardsDue(input.flashcardsDue) : P.spaced) : P.openMistakes(input.openMistakes),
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
        reason: ASSESSMENT_TYPES[a.type].work ? P.riskWork : P.riskExam,
      });
    }
  }

  out.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  // A session left over whose test comes within the plan had no time before it: dropped, not reported.
  return { items: out, unplaced: carry.filter((c) => latestEnd(c, end) >= 0), atRisk };
}

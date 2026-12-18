import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, describeSession, plan, toMinutes, weekday } from '../src/index.js';
import type { PlanInput, PlannerItem, PlanResult } from '../src/index.js';

// Tuesday 8 December 2026, 13:00. Fridays are the day off.
const TODAY = '2026-12-08';

function base(over: Partial<PlanInput> = {}): PlanInput {
  return {
    today: TODAY,
    nowMinutes: 13 * 60,
    settings: { startTime: '16:00', endTime: '23:00', dailyMinutes: 180, sessionMinutes: 50, breakMinutes: 10, daysOff: [5], horizonDays: 14 },
    courses: [
      { id: 'ec', title: 'Electronic Circuits', difficulty: 4 },
      { id: 'dsp', title: 'Digital Signal Processing', difficulty: 3 },
    ],
    topics: [
      { id: 'diode', courseId: 'ec', title: 'Diode circuits', status: 'mastered' },
      { id: 'bjt', courseId: 'ec', title: 'BJT biasing', status: 'studied' },
      { id: 'mos', courseId: 'ec', title: 'MOSFET amplifiers', status: 'new' },
      { id: 'z', courseId: 'dsp', title: 'Z-transform', status: 'studied' },
    ],
    assessments: [],
    fixed: [],
    items: [],
    flashcardsDue: 0,
    openMistakes: 0,
    ...over,
  };
}

const end = (x: { start: string; minutes: number }) => toMinutes(x.start) + x.minutes;
const isReview = (x: PlannerItem) => x.kind === 'final-review' || x.kind === 'final-check';

/** Rules every plan must keep, whatever the input. */
function checkInvariants(input: PlanInput, r: PlanResult) {
  const s = input.settings;
  const kept = input.items.filter((x) => x.date >= input.today && (x.source === 'student' || x.done || x.locked));
  for (const k of kept) expect(r.items).toContainEqual(k);

  const byDay = new Map<string, PlannerItem[]>();
  for (const x of r.items) byDay.set(x.date, [...(byDay.get(x.date) ?? []), x]);
  for (const [d, items] of byDay) {
    expect(d >= input.today).toBe(true);
    expect(daysBetween(input.today, d)).toBeLessThan(s.horizonDays);
    const wd = weekday(d);
    const fixed = input.fixed.filter((f) => (f.date ? f.date === d : f.weekday === wd));
    const sorted = [...items].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
    for (let i = 1; i < sorted.length; i++) expect(toMinutes(sorted[i]!.start)).toBeGreaterThanOrEqual(end(sorted[i - 1]!));

    for (const x of items.filter((y) => y.source === 'auto' && !kept.includes(y))) {
      expect(fixed.some((f) => !f.start)).toBe(false);
      for (const f of fixed.filter((g) => g.start && g.end)) {
        const travel = f.travelMinutes ?? 0;
        const clear = end(x) + s.breakMinutes + travel <= toMinutes(f.start!) || toMinutes(x.start) >= toMinutes(f.end!) + s.breakMinutes + travel;
        expect(clear, `${x.title} on ${d} overlaps ${f.title}`).toBe(true);
      }
      expect(end(x)).toBeLessThanOrEqual(toMinutes(s.endTime));
      if (!isReview(x) && s.freeEvenings?.includes(wd)) expect(end(x), `${x.title} runs into a free evening`).toBeLessThanOrEqual(toMinutes(s.eveningStart ?? '18:00'));
      if (isReview(x)) expect(toMinutes(x.start)).toBeGreaterThanOrEqual(6 * 60);
      else {
        expect(toMinutes(x.start)).toBeGreaterThanOrEqual(toMinutes(s.startTime));
        expect(s.daysOff.includes(wd), `${x.title} planned on a day off`).toBe(false);
      }
      if (d === input.today) expect(toMinutes(x.start)).toBeGreaterThanOrEqual(input.nowMinutes + 5);
    }
    const total = items.reduce((t, x) => t + x.minutes, 0);
    const floor = items.filter((x) => kept.includes(x) || isReview(x)).reduce((t, x) => t + x.minutes, 0);
    expect(total).toBeLessThanOrEqual(Math.max(s.dailyMinutes, floor));
  }
}

function run(input: PlanInput) {
  const r = plan(input);
  checkInvariants(input, r);
  return r;
}

describe('plan', () => {
  it('plans nothing for a student with no courses', () => {
    const r = run(base({ courses: [], topics: [] }));
    expect(r).toEqual({ items: [], unplaced: [], atRisk: [] });
  });

  it('keeps pace in the courses with the most work left when nothing is due', () => {
    const r = run(base());
    const today = r.items.filter((x) => x.date === TODAY);
    expect(today).toHaveLength(1);
    expect(today[0]).toMatchObject({ kind: 'keep-pace', title: 'Learn: MOSFET amplifiers', start: '16:00', minutes: 50 });
  });

  it('never overlaps a class and keeps a break after it', () => {
    const r = run(
      base({
        fixed: [{ id: 'lab', title: 'DSP lab', kind: 'class', weekday: 2, start: '16:00', end: '19:00' }],
        assessments: [{ id: 'mid', courseId: 'ec', title: 'Circuits midterm', type: 'midterm', date: '2026-12-15', time: '10:00', topicIds: ['bjt', 'mos'] }],
      }),
    );
    const today = r.items.filter((x) => x.date === TODAY);
    expect(today.length).toBeGreaterThan(0);
    expect(today[0]!.start).toBe('19:10');
  });

  it('keeps sessions the student added, done sessions and locked sessions exactly as they are', () => {
    const own: PlannerItem = { id: 'mine', date: TODAY, start: '17:00', minutes: 60, title: 'Group study', kind: 'student', source: 'student' };
    const locked: PlannerItem = { id: 'lk', date: '2026-12-09', start: '16:00', minutes: 50, title: 'Learn: Z-transform', kind: 'learn', source: 'auto', locked: true };
    const done: PlannerItem = { id: 'dn', date: TODAY, start: '13:30', minutes: 30, title: 'Practice: BJT biasing', kind: 'practice', source: 'auto', done: true };
    const stale: PlannerItem = { id: 'old', date: '2026-12-10', start: '16:00', minutes: 50, title: 'Old plan', kind: 'study', source: 'auto' };
    const r = run(base({ items: [own, locked, done, stale] }));
    expect(r.items).toContainEqual(own);
    expect(r.items).toContainEqual(locked);
    expect(r.items).toContainEqual(done);
    expect(r.items.find((x) => x.id === 'old')).toBeUndefined();
  });

  it('counts sessions the student added toward the daily limit', () => {
    const own: PlannerItem = { id: 'mine', date: TODAY, start: '16:00', minutes: 150, title: 'Group study', kind: 'student', source: 'student' };
    const r = run(base({ items: [own] }));
    expect(r.items.filter((x) => x.date === TODAY)).toEqual([own]);
  });

  it('moves an unfinished session from an earlier day to the next free slot', () => {
    const missed: PlannerItem = { id: 'm1', date: '2026-12-07', start: '17:00', minutes: 50, title: 'Practice: BJT biasing', kind: 'practice', source: 'auto', courseId: 'ec', topicId: 'bjt' };
    const r = run(base({ items: [missed] }));
    const moved = r.items.find((x) => x.rescheduledFrom === '2026-12-07');
    expect(moved).toMatchObject({ date: TODAY, start: '16:00', title: 'Practice: BJT biasing', topicId: 'bjt', why: 'Moved from Mon 7 Dec (unfinished)' });
    expect(moved!.id).not.toBe('m1');
    expect(r.unplaced).toEqual([]);
  });

  it('moves a session missed earlier today, and keeps the date it was first planned for', () => {
    const missed: PlannerItem = { id: 'm2', date: TODAY, start: '11:00', minutes: 50, title: 'Learn: Z-transform', kind: 'learn', source: 'auto', rescheduledFrom: '2026-12-04' };
    const r = run(base({ items: [missed] }));
    expect(r.items.find((x) => x.title === 'Learn: Z-transform')).toMatchObject({ date: TODAY, rescheduledFrom: '2026-12-04', why: 'Moved from Fri 4 Dec (unfinished)' });
  });

  it('keeps a moved session, and its note, when the plan is rebuilt later', () => {
    const missed: PlannerItem = { id: 'm1', date: '2026-12-07', start: '17:00', minutes: 50, title: 'Practice: BJT biasing', kind: 'practice', source: 'auto', courseId: 'ec', topicId: 'bjt' };
    const first = run(base({ items: [missed] }));
    const moved = first.items.find((x) => x.rescheduledFrom)!;
    // A later replan sees the moved copy as a future auto session, not the original.
    const again = run(base({ items: first.items, nowMinutes: 14 * 60 }));
    const still = again.items.filter((x) => x.rescheduledFrom === '2026-12-07');
    expect(still).toHaveLength(1);
    expect(still[0]).toMatchObject({ title: moved.title, why: 'Moved from Mon 7 Dec (unfinished)' });
  });

  it('reports unfinished sessions that do not fit anywhere', () => {
    const missed = Array.from({ length: 4 }, (_, i): PlannerItem => ({ id: `m${i}`, date: '2026-12-07', start: '16:00', minutes: 50, title: `Missed ${i}`, kind: 'study', source: 'auto' }));
    const r = run(base({ items: missed, settings: { ...base().settings, horizonDays: 1, dailyMinutes: 120 } }));
    expect(r.items.filter((x) => x.kind !== 'student').map((x) => x.title)).toEqual(['Missed 0', 'Missed 1']);
    expect(r.unplaced.map((x) => x.id)).toEqual(['m2', 'm3']);
  });

  it('puts a 30-minute final review just before an exam, even before the usual start time', () => {
    const r = run(base({ assessments: [{ id: 'q4', courseId: 'dsp', title: 'Signals quiz 4', type: 'quiz', date: '2026-12-09', time: '09:00', topicIds: ['z'] }] }));
    expect(r.items.find((x) => x.kind === 'final-review')).toMatchObject({ date: '2026-12-09', start: '08:10', minutes: 30, assessmentId: 'q4', title: 'Final review: Signals quiz 4' });
  });

  it('moves the final review earlier when a class is in the way', () => {
    const r = run(
      base({
        fixed: [{ id: 'cs', title: 'Control lecture', kind: 'class', weekday: 3, start: '08:00', end: '08:45' }],
        assessments: [{ id: 'q4', courseId: 'dsp', title: 'Signals quiz 4', type: 'quiz', date: '2026-12-09', time: '09:00', topicIds: ['z'] }],
      }),
    );
    const review = r.items.find((x) => x.kind === 'final-review')!;
    expect(end(review) + 10).toBeLessThanOrEqual(8 * 60);
  });

  it('puts a final check an hour before work is due', () => {
    const r = run(base({ assessments: [{ id: 'rep', courseId: 'dsp', title: 'DSP lab report 2', type: 'report', date: '2026-12-14', time: '23:59', topicIds: [] }] }));
    const check = r.items.find((x) => x.kind === 'final-check')!;
    expect(check).toMatchObject({ date: '2026-12-14', minutes: 30 });
    expect(end(check)).toBeLessThanOrEqual(toMinutes('23:59') - 60);
  });

  it('plans a timed mock test and then its review the day before an exam', () => {
    const r = run(base({ assessments: [{ id: 'mid', courseId: 'ec', title: 'Circuits midterm', type: 'midterm', date: '2026-12-11', time: '10:00', topicIds: ['bjt', 'mos'] }] }));
    const eve = r.items.filter((x) => x.date === '2026-12-10' && x.assessmentId === 'mid').map((x) => x.kind);
    expect(eve.slice(0, 2)).toEqual(['mock-test', 'mock-review']);
  });

  it('studies the weakest topics first: new, then studied, then mastered', () => {
    const r = run(base({ assessments: [{ id: 'fin', courseId: 'ec', title: 'Circuits final', type: 'final', date: '2026-12-20', topicIds: ['diode', 'bjt', 'mos'] }] }));
    const titles = r.items.filter((x) => x.assessmentId === 'fin' && x.topicId).map((x) => x.title);
    expect(titles.slice(0, 3)).toEqual(['Learn: MOSFET amplifiers', 'Practice: BJT biasing', 'Revise: Diode circuits']);
  });

  it('gives more time to the more urgent assessment', () => {
    const r = run(
      base({
        assessments: [
          { id: 'soon', courseId: 'ec', title: 'Circuits midterm', type: 'midterm', date: '2026-12-12', topicIds: ['bjt', 'mos'] },
          { id: 'later', courseId: 'dsp', title: 'DSP quiz', type: 'quiz', date: '2026-12-21', topicIds: ['z'] },
        ],
      }),
    );
    const firstDays = r.items.filter((x) => x.date <= '2026-12-10');
    const soon = firstDays.filter((x) => x.assessmentId === 'soon').length;
    const later = firstDays.filter((x) => x.assessmentId === 'later').length;
    expect(soon).toBeGreaterThan(later);
  });

  it('respects the daily limit and the end time', () => {
    const r = run(
      base({
        settings: { ...base().settings, dailyMinutes: 600, endTime: '19:00' },
        assessments: [{ id: 'fin', courseId: 'ec', title: 'Circuits final', type: 'final', date: '2026-12-20', topicIds: ['bjt', 'mos'] }],
      }),
    );
    const tomorrow = r.items.filter((x) => x.date === '2026-12-09');
    expect(tomorrow.map((x) => x.start)).toEqual(['16:00', '17:00', '18:00']);
  });

  it('plans nothing on a day off except the review for an assessment that day', () => {
    const r = run(base({ assessments: [{ id: 'mid', courseId: 'ec', title: 'Circuits midterm', type: 'midterm', date: '2026-12-11', time: '10:00', topicIds: ['bjt'] }] }));
    expect(r.items.filter((x) => x.date === '2026-12-11').map((x) => x.kind)).toEqual(['final-review']);
    expect(r.items.filter((x) => x.date === '2026-12-18')).toEqual([]);
  });

  it('plans nothing on an all-day university calendar item', () => {
    const r = run(base({ fixed: [{ id: 'hol', title: 'Public holiday', kind: 'university', date: '2026-12-09' }] }));
    expect(r.items.filter((x) => x.date === '2026-12-09')).toEqual([]);
  });

  it('ends the day with a short flashcard review when cards are due', () => {
    const r = run(base({ flashcardsDue: 18 }));
    const review = r.items.find((x) => x.date === TODAY && x.kind === 'flashcards');
    expect(review).toMatchObject({ minutes: 20, why: '18 cards due · spaced repetition' });
  });

  it('falls back to the mistake notebook when no cards are due', () => {
    const r = run(base({ openMistakes: 3 }));
    expect(r.items.find((x) => x.date === TODAY && x.kind === 'mistakes')).toMatchObject({ why: '3 open mistakes to revisit' });
  });

  it('starts today no earlier than 5 minutes from now, on a quarter hour', () => {
    const r = run(base({ nowMinutes: toMinutes('17:02') }));
    expect(r.items.filter((x) => x.date === TODAY)[0]!.start).toBe('17:15');
  });

  it('warns about an assessment with no study time before it', () => {
    const r = run(
      base({
        fixed: [{ id: 'busy', title: 'Evening class', kind: 'class', weekday: 2, start: '16:00', end: '23:00' }],
        assessments: [{ id: 'q4', courseId: 'dsp', title: 'Signals quiz 4', type: 'quiz', date: '2026-12-09', time: '09:00', topicIds: ['z'] }],
      }),
    );
    expect(r.atRisk).toEqual([{ assessmentId: 'q4', title: 'Signals quiz 4', date: '2026-12-09', reason: 'No free study time found before this exam.' }]);
  });

  it('does not warn when everything is already mastered', () => {
    const r = run(
      base({
        fixed: [{ id: 'busy', title: 'Evening class', kind: 'class', weekday: 2, start: '16:00', end: '23:00' }],
        assessments: [{ id: 'q', courseId: 'ec', title: 'Diode quiz', type: 'quiz', date: '2026-12-09', topicIds: ['diode'] }],
      }),
    );
    expect(r.atRisk).toEqual([]);
  });

  it('skips done assessments', () => {
    const r = run(base({ assessments: [{ id: 'q', courseId: 'ec', title: 'Old quiz', type: 'quiz', date: '2026-12-10', topicIds: ['bjt'], done: true }] }));
    expect(r.items.some((x) => x.assessmentId === 'q')).toBe(false);
  });

  it('gives the same plan for the same input', () => {
    const input = base({
      flashcardsDue: 5,
      assessments: [
        { id: 'mid', courseId: 'ec', title: 'Circuits midterm', type: 'midterm', date: '2026-12-11', time: '10:00', topicIds: ['bjt', 'mos'] },
        { id: 'rep', courseId: 'dsp', title: 'DSP lab report 2', type: 'report', date: '2026-12-14', time: '23:59', topicIds: ['z'] },
      ],
    });
    expect(plan(input)).toEqual(plan(JSON.parse(JSON.stringify(input)) as PlanInput));
  });

  it('keeps every rule in a busy, realistic fortnight', () => {
    run(
      base({
        flashcardsDue: 18,
        openMistakes: 7,
        fixed: [
          { id: 'ec-lec', title: 'Electronic Circuits', kind: 'class', weekday: 1, start: '09:00', end: '10:30' },
          { id: 'cs-lec', title: 'Control Systems', kind: 'class', weekday: 2, start: '10:00', end: '11:30' },
          { id: 'lab', title: 'DSP lab', kind: 'class', weekday: 2, start: '18:00', end: '19:30' },
          { id: 'ec-lec2', title: 'Electronic Circuits', kind: 'class', weekday: 4, start: '16:00', end: '17:30' },
          { id: 'end', title: 'Last day of classes', kind: 'university', date: '2026-12-18', start: '17:00', end: '20:00' },
          { id: 'hol', title: 'Winter break starts', kind: 'university', date: '2026-12-21' },
        ],
        items: [
          { id: 'done', date: TODAY, start: '13:20', minutes: 40, title: 'Learn: MOSFET amplifiers', kind: 'learn', source: 'auto', done: true },
          { id: 'miss', date: '2026-12-07', start: '17:00', minutes: 50, title: 'Practice: BJT biasing', kind: 'practice', source: 'auto' },
          { id: 'own', date: '2026-12-12', start: '15:00', minutes: 90, title: 'Study group', kind: 'student', source: 'student' },
        ],
        assessments: [
          { id: 'q4', courseId: 'dsp', title: 'Signals quiz 4', type: 'quiz', date: '2026-12-09', time: '09:00', topicIds: ['z'] },
          { id: 'mid', courseId: 'ec', title: 'Circuits midterm', type: 'midterm', date: '2026-12-11', time: '10:00', topicIds: ['diode', 'bjt', 'mos'] },
          { id: 'rep', courseId: 'dsp', title: 'DSP lab report 2', type: 'report', date: '2026-12-14', time: '23:59', topicIds: ['z'] },
          { id: 'proj', courseId: 'ec', title: 'Control project', type: 'project', date: '2026-12-22', topicIds: [] },
        ],
      }),
    );
  });

  it('rejects settings that cannot work', () => {
    expect(() => plan(base({ settings: { ...base().settings, startTime: '20:00', endTime: '19:00' } }))).toThrow(/startTime must be before endTime/);
    expect(() => plan(base({ settings: { ...base().settings, sessionMinutes: 0 } }))).toThrow(/sessionMinutes/);
    expect(() => plan(base({ fixed: [{ id: 'x', title: 'Bad', kind: 'class', start: '10:00', end: '11:00' }] }))).toThrow(/weekday or date/);
  });
});

describe('plan, extras', () => {
  const mid = { id: 'mid', courseId: 'ec', title: 'Circuits midterm', type: 'midterm' as const, date: '2026-12-15', time: '10:00', topicIds: ['bjt', 'mos'] };

  it('does not put a topic finished today back on the same day', () => {
    // The 16:00 Practice on BJT biasing is done; the rest of the day goes to other topics.
    const done: PlannerItem = { id: 'd1', date: TODAY, start: '16:00', minutes: 50, title: 'Practice: BJT biasing', kind: 'practice', source: 'auto', done: true, courseId: 'ec', assessmentId: 'mid', topicId: 'bjt' };
    const r = run(base({ assessments: [{ ...mid, topicIds: ['bjt', 'mos', 'diode'] }], items: [done] }));
    const today = r.items.filter((x) => x.date === TODAY && x.topicId);
    expect(today.filter((x) => x.topicId === 'bjt')).toHaveLength(1);
    expect(today.some((x) => x.topicId === 'mos')).toBe(true);
  });

  it('repeats a topic in a day only when every topic is already on it', () => {
    const one = { ...mid, topicIds: ['bjt'] };
    const r = run(base({ assessments: [one] }));
    expect(r.items.filter((x) => x.date === TODAY && x.topicId === 'bjt').length).toBeGreaterThan(1);
  });

  it('keeps travel time free around a fixed event', () => {
    const lab = { id: 'lab', title: 'Lab on the other campus', kind: 'class' as const, weekday: 2, start: '16:00', end: '18:00', travelMinutes: 40 };
    const r = run(base({ fixed: [lab], assessments: [mid] }));
    // 18:00 + 40 min travel + 10 min break.
    expect(r.items.filter((x) => x.date === TODAY)[0]!.start).toBe('18:50');
  });

  it('plans nothing after the evening starts on a free evening', () => {
    const settings = { ...base().settings, freeEvenings: [3], eveningStart: '18:00' };
    const r = run(base({ settings, assessments: [mid] }));
    const wed = r.items.filter((x) => x.date === '2026-12-09');
    expect(wed.length).toBeGreaterThan(0);
    for (const x of wed) expect(end(x)).toBeLessThanOrEqual(18 * 60);
    // Thursday is a normal evening.
    expect(r.items.some((x) => x.date === '2026-12-10' && end(x) > 18 * 60)).toBe(true);
  });

  it('still reviews before an exam on a free evening', () => {
    const settings = { ...base().settings, freeEvenings: [2] };
    const evening = { ...mid, id: 'eve', date: TODAY, time: '20:00' };
    const r = run(base({ settings, assessments: [evening] }));
    expect(r.items.find((x) => x.kind === 'final-review')).toMatchObject({ date: TODAY, start: '19:10' });
  });

  it('gives more time to the assessment worth more of the grade', () => {
    const quizA = { id: 'qa', courseId: 'ec', title: 'Quiz A', type: 'quiz' as const, date: '2026-12-14', topicIds: ['mos'], weightPercent: 5 };
    const quizB = { id: 'qb', courseId: 'ec', title: 'Quiz B', type: 'quiz' as const, date: '2026-12-14', topicIds: ['bjt'], weightPercent: 40 };
    const r = run(base({ assessments: [quizA, quizB] }));
    const count = (id: string) => r.items.filter((x) => x.assessmentId === id && x.kind !== 'final-review').length;
    expect(count('qb')).toBeGreaterThan(count('qa'));
  });

  it('rejects a share of the grade outside 0–100', () => {
    expect(() => plan(base({ assessments: [{ ...mid, weightPercent: 120 }] }))).toThrow(/weightPercent/);
  });
});

describe('dates', () => {
  it('adds days across months, years and daylight-saving changes', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(daysBetween('2026-12-08', '2027-01-08')).toBe(31);
  });

  it('knows the day of the week', () => {
    expect(weekday('2026-12-08')).toBe(2);
    expect(weekday('2027-01-03')).toBe(0);
  });
});

describe('plan, exam eve and deadlines', () => {
  it('plans the mock test and its review once, then revises topics', () => {
    const r = run(base({ settings: { ...base().settings, dailyMinutes: 240 }, assessments: [{ id: 'mid', courseId: 'ec', title: 'Circuits midterm', type: 'midterm', date: '2026-12-11', time: '10:00', topicIds: ['bjt', 'mos'] }] }));
    const eve = r.items.filter((x) => x.date === '2026-12-10' && x.assessmentId === 'mid').map((x) => x.kind);
    expect(eve.slice(0, 4)).toEqual(['mock-test', 'mock-review', 'learn', 'practice']);
  });

  it('starts exam-day reviews on a 5-minute mark', () => {
    const r = run(base({ assessments: [{ id: 'rep', courseId: 'dsp', title: 'Report', type: 'report', date: '2026-12-14', time: '23:59', topicIds: [] }] }));
    expect(r.items.find((x) => x.kind === 'final-check')!.start).toBe('22:25');
  });
});

describe('plan, missed sessions and their tests', () => {
  const quiz = (date: string, time?: string) => ({ id: 'q4', courseId: 'dsp', title: 'Signals quiz 4', type: 'quiz' as const, date, ...(time ? { time } : {}), topicIds: ['z'] });
  const missed: PlannerItem = { id: 'm1', date: '2026-12-07', start: '17:00', minutes: 50, title: 'Practice: Z-transform', kind: 'practice', source: 'auto', courseId: 'dsp', assessmentId: 'q4', topicId: 'z' };
  const moved = (r: PlanResult) => r.items.filter((x) => x.rescheduledFrom);

  it('drops a missed session once its test is over', () => {
    const mock: PlannerItem = { ...missed, title: 'Timed mock test: Signals quiz 4', kind: 'mock-test', topicId: undefined, date: '2026-12-06' };
    // The quiz gone from the plan (only tests from today on are passed in), still listed but past, or marked done.
    for (const assessments of [[], [quiz('2026-12-07', '10:00')], [{ ...quiz('2026-12-20'), done: true }]]) {
      const r = run(base({ assessments, items: [mock] }));
      expect(moved(r)).toEqual([]);
      expect(r.unplaced).toEqual([]);
    }
    // A session an older plan had already moved past its test goes at the next replan.
    expect(moved(run(base({ items: [{ ...mock, date: '2026-12-09', rescheduledFrom: '2026-12-06' }] })))).toEqual([]);
  });

  it('moves a missed session only to a time before its test', () => {
    // Quiz at 19:00 today: the hour from 16:00 comes before it (the final review sits at 18:10).
    expect(moved(run(base({ assessments: [quiz(TODAY, '19:00')], items: [missed] })))).toEqual([
      expect.objectContaining({ date: TODAY, start: '16:00', title: 'Practice: Z-transform', rescheduledFrom: '2026-12-07' }),
    ]);
    // Quiz at 17:00 today: the first free hour is after it.
    const r = run(base({ assessments: [quiz(TODAY, '17:00')], items: [missed] }));
    expect(moved(r)).toEqual([]);
    expect(r.unplaced).toEqual([]);
  });

  it('drops a missed session with no time left before its test, and warns about the test instead', () => {
    const r = run(
      base({
        fixed: [
          { id: 'trip1', title: 'Field trip', kind: 'university', date: TODAY },
          { id: 'trip2', title: 'Field trip', kind: 'university', date: '2026-12-09' },
        ],
        assessments: [quiz('2026-12-10', '09:00')],
        items: [missed],
      }),
    );
    expect(moved(r)).toEqual([]);
    expect(r.unplaced).toEqual([]);
    expect(r.atRisk.map((a) => a.assessmentId)).toEqual(['q4']);
  });

  it('plans a missed final review again rather than moving it, so the test day has one', () => {
    const review: PlannerItem = { id: 'r1', date: TODAY, start: '16:00', minutes: 30, title: 'Final review: Signals quiz 4', kind: 'final-review', source: 'auto', courseId: 'dsp', assessmentId: 'q4' };
    const r = run(base({ nowMinutes: 17 * 60, assessments: [quiz(TODAY)], items: [review] }));
    expect(r.items.filter((x) => x.kind === 'final-review').map((x) => [x.start, x.rescheduledFrom])).toEqual([['17:15', undefined]]);
  });
});

describe('plan, in other languages', () => {
  const midterm = { id: 'mid', courseId: 'ec', title: 'Circuits midterm', type: 'midterm' as const, date: '2026-12-11', time: '10:00', topicIds: ['bjt', 'mos'] };

  it('writes titles and reasons in Arabic', () => {
    const r = run(base({ lang: 'ar', assessments: [midterm] }));
    expect(r.items.find((x) => x.date === TODAY && x.topicId === 'mos')).toMatchObject({ title: 'تعلّم: MOSFET amplifiers', why: 'امتحان نصف الفصل بعد 3 أيام · لم يُدرس بعد' });
    expect(r.items.find((x) => x.kind === 'final-review')).toMatchObject({
      title: 'مراجعة نهائية: Circuits midterm',
      why: 'امتحان نصف الفصل اليوم الساعة 10:00 · القوانين الأساسية ودفتر أخطائك، بلا مادة جديدة',
    });
  });

  it('counts the way Arabic does', () => {
    expect(run(base({ lang: 'ar', flashcardsDue: 2 })).items.find((x) => x.kind === 'flashcards')?.why).toBe('بطاقتان مستحقتان · تكرار متباعد');
    expect(run(base({ lang: 'ar', flashcardsDue: 5 })).items.find((x) => x.kind === 'flashcards')?.why).toBe('5 بطاقات مستحقة · تكرار متباعد');
  });

  it('writes a session moved from an earlier day in the language chosen now', () => {
    const missed: PlannerItem = { id: 'm1', date: '2026-12-07', start: '17:00', minutes: 50, title: 'Practice: BJT biasing', kind: 'practice', source: 'auto', courseId: 'ec', topicId: 'bjt' };
    const r = run(base({ lang: 'kmr', items: [missed] }));
    expect(r.items.find((x) => x.rescheduledFrom === '2026-12-07')).toMatchObject({ title: 'ڕاهێنان: BJT biasing', why: 'ژ دووشەمب 7 کانوونا ئێکێ هاتە گوهاستن (ب دوماهی نەهاتبوو)' });
  });

  it('renames a done session whose test has already passed, from the name in its old title', () => {
    // The quiz was last week, so it is no longer among the assessments the planner knows.
    const done: PlannerItem = { id: 'm2', date: '2026-12-01', start: '18:00', minutes: 50, title: 'Timed mock test: EE305 Quiz 2', kind: 'mock-test', source: 'auto', assessmentId: 'gone', done: true };
    const none = { assessment: () => undefined, topic: () => undefined };
    expect(describeSession(done, none, 'ar')).toEqual({ title: 'امتحان تجريبي بوقت محدد: EE305 Quiz 2', why: null });
  });

  it('reads a title written in any language, and leaves words the planner did not write', () => {
    const none = { assessment: () => undefined, topic: () => undefined };
    const item = (kind: PlannerItem['kind'], title: string): PlannerItem => ({ id: 'x', date: TODAY, start: '17:00', minutes: 50, title, kind, source: 'auto', locked: true });
    expect(describeSession(item('final-review', 'مراجعة نهائية: lec 1 to lec 8'), none, 'en')).toEqual({ title: 'Final review: lec 1 to lec 8', why: null });
    expect(describeSession(item('work', 'Work on: DSP lab report'), none, 'ckb').title).toBe('کارکردن لەسەر: DSP lab report');
    expect(describeSession(item('keep-pace', 'ڕاهێنان: Op-amp basics'), none, 'ar').title).toBe('تمرين: Op-amp basics');
    // The same language gives the same title back.
    expect(describeSession(item('mock-review', 'Review mock-test mistakes: EE305 Quiz 2'), none, 'en').title).toBe('Review mock-test mistakes: EE305 Quiz 2');
    // A title the student wrote over the planner's is theirs.
    expect(describeSession(item('mock-test', 'Practice paper with Sara'), none, 'kmr')).toEqual({ title: 'Practice paper with Sara', why: null });
  });

  it('says why an assessment is at risk in Sorani', () => {
    const r = run(
      base({
        lang: 'ckb',
        fixed: [{ id: 'busy', title: 'Evening class', kind: 'class', weekday: 2, start: '16:00', end: '23:00' }],
        assessments: [{ id: 'q4', courseId: 'dsp', title: 'Signals quiz 4', type: 'quiz', date: '2026-12-09', time: '09:00', topicIds: ['z'] }],
      }),
    );
    expect(r.atRisk[0]?.reason).toBe('هیچ کاتێکی بەتاڵی خوێندن نەدۆزرایەوە پێش ئەم ئیمتیحانە.');
  });
});

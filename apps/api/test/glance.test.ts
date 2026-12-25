// What the widget on the phone's Home screen will say, worked out two weeks ahead (apps/web/lib/glance.ts).
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The page's code belongs to another package, with settings of its own: it is only run here, and what is used of it is described.
interface More { skins: Record<string, string>; exams: number[][]; week: number[][]; weekName: number; none: string; focus: { quiet: boolean; lengths: [number, string][] }; buttons: string[] }
interface Glance { until: number; texts: string[]; frames: number[][]; more?: More }
interface Session { id: string; date: string; start: string; minutes: number; title: string; kind: string; source: string; done?: boolean }
interface Source { plan: { settings: { timezone: string }; items: Session[] }; courses: object[]; assessments: object[]; fixed: object[] }
interface Words {
  rtl: boolean; open: string; labels: Record<string, string>; none: Record<string, string>; today: string; tomorrow: string;
  type: (a: string) => string; inDays: (n: number) => string; now: (until: string) => string; weekday: (d: string) => string; date: (d: string) => string; heading: (d: string) => string;
  more?: { days: (n: number) => string; dayName: (d: string) => string; week: string; length: (m: number) => string; noStudy: string; focus: object; buttons: string[]; skins: Record<string, string> };
}
const { makeGlance, moment, stillRight } = (await import(/* @vite-ignore */ path.resolve(import.meta.dirname, '../../web/lib/glance.ts').replaceAll('\\', '/'))) as {
  makeGlance: (source: Source, words: Words, now: number) => Glance;
  moment: (day: string, minutes: number, zone: string) => number;
  stillRight: (had: Glance | null, wanted: Glance, now: number) => boolean;
};

const words: Words = {
  rtl: false, open: 'Open', labels: { class: 'Class', study: 'Study', exam: 'Exam' }, none: { class: 'No class', study: 'No study', exam: 'No exam' },
  type: (a) => a, today: 'Today', tomorrow: 'Tomorrow', inDays: (n) => `In ${n} days`, now: (u) => `Now until ${u}`,
  weekday: (d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${d}T00:00:00Z`).getUTCDay()]!, date: (d) => d.slice(5), heading: (d) => d,
};
const ZONE = 'Asia/Baghdad';
const at = (day: string, time: string, zone = ZONE) => moment(day, Number(time.slice(0, 2)) * 60 + Number(time.slice(3)), zone);
// 2026-12-24 is a Thursday.
const source = (over: Partial<Source> = {}): Source => ({
  plan: { settings: { timezone: ZONE }, items: [
    { id: 's1', date: '2026-12-24', start: '16:00', minutes: 45, title: 'Diodes', kind: 'study', source: 'auto' },
    { id: 's2', date: '2026-12-25', start: '17:00', minutes: 60, title: 'Op-amps', kind: 'study', source: 'auto' },
  ] },
  courses: [{ id: 'c1', title: 'Electronic Circuits' }],
  assessments: [
    { id: 'a1', courseId: 'c1', title: 'Homework 3', type: 'assignment', date: '2026-12-25', time: null, topicIds: [], done: false, weightPercent: null },
    { id: 'a2', courseId: 'c1', title: 'Midterm', type: 'midterm', date: '2026-12-27', time: '09:00', topicIds: [], done: false, weightPercent: 30 },
  ],
  fixed: [
    { id: 'f1', title: 'Circuits lecture', kind: 'class', weekday: 4, date: null, start: '10:00', end: '11:30', travelMinutes: 0 },
    { id: 'f2', title: 'Football', kind: 'personal', weekday: 4, date: null, start: '08:30', end: '09:30', travelMinutes: 0 },
  ],
  ...over,
});
/** The rows at a moment, as the app would find them, and the kind that comes first. */
function shows(g: Glance, t: number) {
  const f = g.frames.findLast((x) => x[0]! <= t)!;
  const text = (i: number) => g.texts[f[i]!]!;
  return { day: text(2), first: ['class', 'study', 'exam'][Number(String(f[1]).padStart(3, '0')[0])], class: [text(3), text(4), text(5)], study: [text(6), text(7), text(8)], exam: [text(9), text(10), text(11)] };
}

describe('the Home screen widget', () => {
  const now = at('2026-12-24', '08:00');
  const g = makeGlance(source(), words, now);

  it('shows the next class, session and exam, soonest first', () => {
    expect(shows(g, now)).toEqual({
      day: '2026-12-24', first: 'class', class: ['Class', 'Circuits lecture', 'Today · 10:00–11:30'], study: ['Study', 'Diodes', 'Today · 16:00–16:45'],
      exam: ['midterm', 'Electronic Circuits: Midterm', 'In 3 days · Sun'],
    });
  });

  it('changes by itself as the day goes on', () => {
    expect(shows(g, at('2026-12-24', '10:05')).class[2]).toBe('Now until 11:30');
    const later = shows(g, at('2026-12-24', '11:30'));
    expect(later.first).toBe('study');
    // The next one is a week away.
    expect(later.class).toEqual(['Class', 'Circuits lecture', '12-31 · 10:00–11:30']);
    expect(shows(g, at('2026-12-24', '16:45')).study).toEqual(['Study', 'Op-amps', 'Tomorrow · 17:00–18:00']);
    expect(shows(g, at('2026-12-25', '00:00'))).toMatchObject({ day: '2026-12-25', study: ['Study', 'Op-amps', 'Today · 17:00–18:00'], class: ['Class', 'Circuits lecture', 'Thu · 10:00–11:30'] });
  });

  it('counts down to the exam, then to what is due once no exam is left', () => {
    expect(shows(g, at('2026-12-26', '12:00')).exam[2]).toBe('Tomorrow · 09:00');
    expect(shows(g, at('2026-12-27', '09:30')).exam[2]).toBe('Today · 09:00');
    expect(shows(g, at('2026-12-27', '11:00')).exam).toEqual(['Exam', 'No exam', '']);
    const homework = makeGlance(source({ assessments: source().assessments.slice(0, 1) }), words, now);
    expect(shows(homework, now).exam).toEqual(['assignment', 'Electronic Circuits: Homework 3', 'Tomorrow']);
  });

  it('leaves out what is done, and says so when there is nothing', () => {
    const s = source({ fixed: [], assessments: [] });
    s.plan.items = s.plan.items.map((i) => ({ ...i, done: true }));
    const none = makeGlance(s, words, now);
    expect(shows(none, now)).toMatchObject({ class: ['Class', 'No class', ''], study: ['Study', 'No study', ''], exam: ['Exam', 'No exam', ''] });
    expect(none.frames).toHaveLength(14);
  });

  it('covers two weeks, and keeps clock times right when the clocks change', () => {
    expect(g.until).toBe(at('2027-01-07', '00:00'));
    // Summer time ends in Berlin on 2026-10-25: ten o'clock is an hour later from then on.
    expect(at('2026-10-24', '10:00', 'Europe/Berlin')).toBe(Date.parse('2026-10-24T08:00:00Z'));
    expect(at('2026-10-25', '10:00', 'Europe/Berlin')).toBe(Date.parse('2026-10-25T09:00:00Z'));
  });

  it('is sent again only when it would say something else', () => {
    const t = at('2026-12-24', '18:20');
    const same = makeGlance(source(), words, t);
    expect(stillRight(g, same, t)).toBe(true);
    const s = source();
    s.plan.items = s.plan.items.map((i) => (i.id === 's2' ? { ...i, start: '18:00' } : i));
    expect(stillRight(g, makeGlance(s, words, t), t)).toBe(false);
    expect(stillRight(g, makeGlance(source(), { ...words, rtl: true }, t), t)).toBe(false);
    expect(stillRight(null, same, t)).toBe(false);
    // Few days left: time for the next two weeks.
    const late = at('2026-12-29', '09:00');
    expect(stillRight(g, makeGlance(source(), words, late), late)).toBe(false);
  });

  it('stays small, also with a full timetable', () => {
    const fixed = Array.from({ length: 35 }, (_, i) => ({ id: `f${i}`, title: `محاضرة الدوائر الإلكترونية ${i}`, kind: 'class' as const, weekday: i % 7, date: null, start: `${String(8 + (i % 5) * 2).padStart(2, '0')}:00`, end: `${String(9 + (i % 5) * 2).padStart(2, '0')}:30`, travelMinutes: 0 }));
    const big = makeGlance(source({ fixed }), words, now);
    // Android takes about half a million letters in a link.
    expect(encodeURIComponent(JSON.stringify(big)).length).toBeLessThan(60_000);
  });
});

describe('the other four widgets', () => {
  const now = at('2026-12-24', '08:00');
  const skins = { count: 'rose', focus: 'violet', week: 'emerald', quick: 'sun' };
  const all: Words = {
    ...words,
    more: {
      days: (n) => `${n} days`, dayName: (d) => words.weekday(d), week: 'This week', length: (m) => `${m} min`, noStudy: 'Nothing planned', skins, buttons: ['Search', 'Courses'],
      focus: { title: 'Focus', what: 'Study', until: 'until {time}', stop: 'Stop', up: 'Time is up', body: 'Well done', quiet: true, lengths: [{ minutes: 25, name: '25 min' }, { minutes: 50, name: '50 min' }] },
    },
  };
  const g = makeGlance(source(), all, now);
  /** What the countdown shows at a moment: whether it is close, the large word and the small one, and each exam. */
  const count = (x: Glance, t: number) => {
    const f = x.more!.exams.findLast((e) => e[0]! <= t)!;
    const text = (i: number) => x.texts[f[i]!];
    return { soon: f[1], large: text(2), small: text(3), exams: Array.from({ length: (f.length - 4) / 4 }, (_, i) => [4, 5, 6, 7].map((k) => text(k + i * 4))) };
  };

  it('counts the days until the exam, by itself', () => {
    expect(count(g, now)).toEqual({ soon: 0, large: '3', small: 'days', exams: [['midterm', 'Electronic Circuits: Midterm', 'Sun · 12-27 · 09:00', '3 days']] });
    expect(count(g, at('2026-12-26', '07:00'))).toMatchObject({ soon: 1, large: 'Tomorrow', small: '' });
    expect(count(g, at('2026-12-27', '08:00'))).toMatchObject({ soon: 1, large: 'Today', small: '' });
    // Two hours after it began there is none.
    expect(count(g, at('2026-12-27', '11:30'))).toEqual({ soon: 0, large: '', small: '', exams: [] });
    expect(g.more!.none).toBe('No exam');
  });

  it('keeps a word whole where a language says the days in one', () => {
    const arabic = makeGlance(source(), { ...all, rtl: true, more: { ...all.more!, days: (n) => (n === 2 ? 'يومان' : `\u200f${n} أيام`) } }, now);
    expect(count(arabic, now)).toMatchObject({ large: '3', small: 'أيام' });
    expect(count(arabic, at('2026-12-25', '12:00'))).toMatchObject({ large: 'يومان', small: '' });
    // A name in Latin letters is read from the left, on the right side of the widget.
    expect(count(arabic, now).exams[0]![1]).toBe('\u200f\u2068Electronic Circuits: Midterm\u2069');
  });

  it('knows what each day of the next weeks has, and how much of it is done', () => {
    const s = source();
    s.plan.items.push({ id: 's0', date: '2026-12-24', start: '07:00', minutes: 30, title: 'Signals', kind: 'study', source: 'auto', done: true });
    const w = makeGlance(s, all, now);
    expect(w.more!.week).toHaveLength(20);
    const [today, next, then] = w.more!.week as [number[], number[], number[]];
    expect([today[0], w.texts[today[1]!], ...today.slice(2, 6), w.texts[today[6]!]]).toEqual([at('2026-12-24', '00:00'), 'Thu', 75, 1, 2, 0, '135 min']);
    expect(next.slice(2, 6)).toEqual([60, 0, 1, 0]);
    expect(w.texts[then[6]!]).toBe('Nothing planned');
    expect(w.more!.week[3]![5]).toBe(1);
  });

  it('is sent again for another colour or a quiet phone, and stays small', () => {
    const with_ = (more: object) => makeGlance(source(), { ...all, more: { ...all.more!, ...more } }, now);
    expect(stillRight(g, with_({}), now)).toBe(true);
    expect(stillRight(g, with_({ skins: { ...skins, count: 'night' } }), now)).toBe(false);
    expect(stillRight(g, with_({ focus: { ...all.more!.focus, quiet: false } }), now)).toBe(false);
    // One made by the version before has only the day.
    expect(stillRight(makeGlance(source(), words, now), g, now)).toBe(false);
    const items = Array.from({ length: 90 }, (_, i) => ({ id: `p${i}`, date: `2026-12-${24 + (i % 8)}`, start: `${String(8 + (i % 12)).padStart(2, '0')}:00`, minutes: 45, title: `مراجعة الدوائر الإلكترونية ${i}`, kind: 'study', source: 'auto' }));
    expect(encodeURIComponent(JSON.stringify(makeGlance(source({ plan: { settings: { timezone: ZONE }, items } }), all, now))).length).toBeLessThan(60_000);
  });
});

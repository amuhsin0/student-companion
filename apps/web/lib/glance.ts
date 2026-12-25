// What the widgets on the phone's Home screen show. There are five: the day (the next class, study session and exam), a countdown to
// the next exam, the focus timer, the week, and buttons that open parts of ZANORA.
//
// The widget has no way to ask the server, and nothing runs on the phone while ZANORA is closed. So the page works out in
// advance, for two weeks, all that the widget will say and when: a list of "frames", each of which holds from its time until the
// next one. The app (android/native/Glance.java) shows the one for now, and wakes for the next. The words are ready, in the
// person's language, so the app needs to know nothing of plans or dates.
import { addDays, daysBetween, fromMin, toMin, weekday } from './dates';
import { isolate } from './i18n/format';
import type { Assessment, Course, FixedEvent, Plan } from './planner';

export interface GlanceSource { plan: Pick<Plan, 'items' | 'settings'>; courses: Pick<Course, 'id' | 'title'>[]; assessments: Assessment[]; fixed: FixedEvent[] }

/** The words it needs, put together by the caller from the messages of the person's language. */
export interface GlanceWords {
  rtl: boolean;
  /** Shown when there is nothing newer to show. */
  open: string;
  labels: { class: string; study: string; exam: string };
  none: { class: string; study: string; exam: string };
  type: (assessment: string) => string;
  today: string;
  tomorrow: string;
  inDays: (n: number) => string;
  /** "Now, until 11:30". */
  now: (until: string) => string;
  /** "Thursday", and "24 Dec". */
  weekday: (ymd: string) => string;
  date: (ymd: string) => string;
  /** "Thursday, 24 December", at the top of a tall widget. */
  heading: (ymd: string) => string;
  /** For the widgets an app from before 2.0 does not have; without it, only the day is worked out. */
  more?: MoreWords;
}
export interface MoreWords {
  /** "3 days". */
  days: (n: number) => string;
  /** One or two letters, or a short name. */
  dayName: (ymd: string) => string;
  /** "This week", and "5 h 30 min" of study in it, or that nothing is planned. */
  week: string;
  length: (minutes: number) => string;
  noStudy: string;
  /** The focus timer: its name, what is written while it runs ("Now · until {time}"), and what the phone says when the time is up. */
  focus: { title: string; what: string; until: string; stop: string; up: string; body: string; quiet: boolean; lengths: { minutes: number; name: string }[] };
  /** The buttons, in the order of BUTTONS. */
  buttons: string[];
  skins: Skins;
}

/** The five, by the names the app knows them by. */
export const WIDGETS = ['day', 'count', 'focus', 'week', 'quick'] as const;
export type Widget = (typeof WIDGETS)[number];
/** The colours each can have (the day is of glass, light or dark as the phone is). In the app: res/drawable/skin_*. */
export const SKINS = ['violet', 'rose', 'sun', 'emerald', 'ocean', 'night'] as const;
export type Skin = (typeof SKINS)[number];
export type Skins = Record<Exclude<Widget, 'day'>, Skin>;
export const USUAL_SKINS: Skins = { count: 'rose', focus: 'violet', week: 'emerald', quick: 'sun' };
/** What the buttons open: see OPENS in components/app-start.tsx. */
export const BUTTONS = ['search', 'courses', 'review', 'notes', 'alarm', 'planner'] as const;

export const KINDS = ['class', 'study', 'exam'] as const;
type Kind = (typeof KINDS)[number];

/**
 * A frame is a row of numbers: when it starts, which of KINDS comes first, second and third ("120"), the heading, then label, title
 * and time for each of KINDS. The words are in `texts`, once each, and a frame has their places.
 */
export interface Glance { v: 1; made: number; until: number; rtl: boolean; open: string; texts: string[]; frames: number[][]; more?: More }
/** For the other widgets. A number is a place in `texts`, unless it says otherwise. */
export interface More {
  skins: Skins;
  /** When it starts; whether it is today or tomorrow (1); what is large, and small beside it; then for up to three: what it is, its name, its day, and how long there is left. */
  exams: number[][];
  /** For each of 20 days: when it starts, its name, the minutes planned, sessions done and in all, whether there is an exam (these are numbers), and the length of the seven days from it. */
  week: number[][];
  weekName: number;
  /** Words: under the ring, and in the place of the next exam when there is none. */
  today: string;
  exam: string;
  none: string;
  focus: { title: string; what: string; until: string; stop: string; up: string; body: string; quiet: boolean; lengths: [number, string][] };
  buttons: string[];
}

const DAYS = 14;
const DAY = 86_400_000;
const MINUTE = 60_000;
/** An exam still counts as the next one for a while after it has begun. */
const EXAM_MINUTES = 120;
/** At the start of a text: it reads from the right, also when its first word is in Latin letters. */
const RTL = '\u200F';
const EXAMS = ['final', 'midterm', 'quiz', 'lab'];

const formats = new Map<string, Intl.DateTimeFormat>();
/** What a clock in the time zone shows at that moment, as if it were UTC. */
function wall(at: number, zone: string): number {
  let f = formats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    formats.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
}
/** The day it is there. */
export const dayIn = (at: number, zone: string) => new Date(wall(at, zone)).toISOString().slice(0, 10);
/** The moment a clock there shows this time (minutes from midnight) on this day. */
export function moment(ymd: string, minutes: number, zone: string): number {
  const shows = Date.parse(`${ymd}T00:00:00Z`) + minutes * MINUTE;
  const first = shows - (wall(shows, zone) - shows);
  // Again from there: the clocks may change in between.
  return first - (wall(first, zone) - shows);
}

interface Thing { label: string; title: string; day: string; start: number; end: number; from: string; to: string }

export function makeGlance(s: GlanceSource, w: GlanceWords, now = Date.now()): Glance {
  const zone = s.plan.settings.timezone;
  const today = dayIn(now, zone);
  const thing = (label: string, title: string, day: string, from: number, to: number, times = true): Thing => ({
    label, title: title.trim().slice(0, 80), day, start: moment(day, from, zone), end: moment(day, to, zone), from: times ? fromMin(from) : '', to: times ? fromMin(to % 1440) : '',
  });

  const things: Record<Kind, Thing[]> = { class: [], study: [], exam: [] };
  const classes = s.fixed.filter((f) => f.kind !== 'personal' && f.start && f.end && toMin(f.end) > toMin(f.start));
  // A week more than is shown: on the last days there is a next class too.
  for (let i = 0; i < DAYS + 7; i++) {
    const day = addDays(today, i);
    for (const f of classes) {
      if (f.date ? f.date === day : f.weekday === weekday(day)) things.class.push(thing(w.labels.class, f.title, day, toMin(f.start!), toMin(f.end!)));
    }
  }
  for (const i of s.plan.items) {
    if (!i.done && i.date >= today) things.study.push(thing(w.labels.study, i.title, i.date, toMin(i.start), toMin(i.start) + i.minutes));
  }
  const due = s.assessments.filter((a) => !a.done && a.date >= today);
  // Exams before homework. With no exam ahead, what is due next is still worth knowing.
  const exams = due.filter((a) => EXAMS.includes(a.type));
  for (const a of exams.length ? exams : due) {
    const course = s.courses.find((c) => c.id === a.courseId)?.title;
    const title = course && !a.title.toLowerCase().includes(course.toLowerCase()) ? w.rtl ? RTL + isolate(`${course}: ${a.title}`) : `${course}: ${a.title}` : a.title;
    things.exam.push(a.time ? thing(w.type(a.type), title, a.date, toMin(a.time), toMin(a.time) + EXAM_MINUTES) : thing(w.type(a.type), title, a.date, 0, 1440, false));
  }
  for (const k of KINDS) things[k].sort((a, b) => a.start - b.start || a.end - b.end);

  const until = moment(addDays(today, DAYS), 0, zone);
  const times = new Set([now]);
  for (let i = 1; i < DAYS; i++) times.add(moment(addDays(today, i), 0, zone));
  for (const k of KINDS) for (const t of things[k]) for (const at of [t.start, t.end]) if (at > now && at < until) times.add(at);

  // A time keeps its order between right-to-left words.
  const clock = (s: string) => (w.rtl ? `\u2066${s}\u2069` : s);
  const when = (k: Kind, t: Thing, at: number, day: string): string => {
    const on = at >= t.start;
    if (on && k !== 'exam') return w.now(clock(t.to));
    const time = !t.from ? '' : clock(k === 'exam' ? t.from : `${t.from}–${t.to}`);
    const days = daysBetween(day, t.day);
    const name = days <= 0 ? w.today : days === 1 ? w.tomorrow : `${k === 'exam' ? `${w.inDays(days)} · ` : ''}${days < 7 ? w.weekday(t.day) : w.date(t.day)}`;
    // An exam some days ahead: how long there is left says more than the hour.
    return time && !(k === 'exam' && days > 1) ? `${name} · ${time}` : name;
  };

  const texts: string[] = [];
  const places = new Map<string, number>();
  const place = (text: string) => {
    if (!places.has(text)) places.set(text, texts.push(text) - 1);
    return places.get(text)!;
  };
  const frames: number[][] = [];
  for (const at of [...times].sort((a, b) => a - b)) {
    const day = dayIn(at, zone);
    const next = Object.fromEntries(KINDS.map((k) => [k, things[k].find((t) => t.end > at)])) as Record<Kind, Thing | undefined>;
    const order = [0, 1, 2].sort((a, b) => (next[KINDS[a]!]?.start ?? Infinity) - (next[KINDS[b]!]?.start ?? Infinity) || a - b);
    const frame = [
      at, Number(order.join('')), place(w.heading(day)),
      ...KINDS.flatMap((k) => {
        const t = next[k];
        return t ? [place(t.label), place(t.title), place(when(k, t, at, day))] : [place(w.labels[k]), place(w.none[k]), place('')];
      }),
    ];
    if (frames.at(-1)?.slice(1).join() !== frame.slice(1).join()) frames.push(frame);
  }
  return { v: 1, made: now, until, rtl: w.rtl, open: said(w), texts, frames, ...(w.more ? { more: more(w.more) } : {}) };

  function more(m: MoreWords): More {
    const counts: number[][] = [];
    for (const at of [...times].sort((a, b) => a - b)) {
      const day = dayIn(at, zone);
      const next = things.exam.filter((t) => t.end > at).slice(0, 3);
      const left = (t: Thing) => {
        const n = Math.max(0, daysBetween(day, t.day));
        return n === 0 ? w.today : n === 1 ? w.tomorrow : m.days(n);
      };
      const first = next[0];
      // "3" large and "days" small. Where a language says it in one word (Arabic: two days), or it is today, the word is large.
      const [, number, rest] = /^\D{0,2}?(\d+)\s*(.*)$/.exec(first ? left(first).replace(MARKS, '') : '') ?? [];
      const frame = [
        at, first && daysBetween(day, first.day) <= 1 ? 1 : 0, place(!first ? '' : number ?? left(first)), place(rest ?? ''),
        ...next.flatMap((t) => [place(t.label), place(t.title), place([w.weekday(t.day), w.date(t.day), t.from && clock(t.from)].filter(Boolean).join(' · ')), place(left(t))]),
      ];
      if (counts.at(-1)?.slice(1).join() !== frame.slice(1).join()) counts.push(frame);
    }
    const planned = Array.from({ length: WEEK_DAYS }, (_, i) => {
      const day = addDays(today, i);
      const items = s.plan.items.filter((x) => x.date === day);
      return { day, minutes: items.reduce((sum, x) => sum + x.minutes, 0), done: items.filter((x) => x.done).length, all: items.length, exam: things.exam.some((t) => t.day === day) };
    });
    return {
      skins: m.skins,
      exams: counts,
      week: planned.map((d, i) => {
        const sum = planned.slice(i, i + 7).reduce((n, x) => n + x.minutes, 0);
        return [moment(d.day, 0, zone), place(m.dayName(d.day)), d.minutes, d.done, d.all, d.exam ? 1 : 0, place(sum ? m.length(sum) : m.noStudy)];
      }),
      weekName: place(m.week),
      today: w.today,
      exam: w.labels.exam,
      none: w.none.exam,
      focus: { ...m.focus, lengths: m.focus.lengths.map((x) => [x.minutes, x.name]) },
      buttons: m.buttons,
    };
  }
}
/** Two weeks, and a week from the last of them. */
const WEEK_DAYS = DAYS + 6;
/** What keeps a number in its place between right-to-left words. */
const MARKS = /[\u200e\u200f\u2066-\u2069]/g;

const said = (w: GlanceWords) => (w.rtl ? RTL + w.open : w.open);

/** What it says from now until then, in words. */
function says(g: Glance, now: number, until: number) {
  const current = g.frames.findLastIndex((f) => f[0]! <= now);
  return g.frames.slice(Math.max(0, current)).filter((f) => f[0]! < until).map((f, i) => [i ? f[0] : 0, f[1], ...f.slice(2).map((n) => g.texts[n])]);
}

/** The same for the other widgets. */
function saysMore(g: Glance, now: number, until: number) {
  const m = g.more;
  if (!m) return null;
  const from = (list: number[][]) => list.slice(Math.max(0, list.findLastIndex((f) => f[0]! <= now))).filter((f) => f[0]! < until);
  return [
    m.skins, m.focus, m.buttons, m.today, m.exam, m.none, g.texts[m.weekName],
    from(m.exams).map((f, i) => [i ? f[0] : 0, f[1], ...f.slice(2).map((n) => g.texts[n])]),
    from(m.week).map((d) => [d[0], g.texts[d[1]!], ...d.slice(2, 6), g.texts[d[6]!]]),
  ];
}

/** Whether what the phone has still says the right thing for the next week, with days to spare after it. */
export function stillRight(had: Glance | null, wanted: Glance, now = Date.now()): boolean {
  if (!had || had.rtl !== wanted.rtl || had.open !== wanted.open || had.until < now + 10 * DAY) return false;
  const until = now + 7 * DAY;
  const all = (g: Glance) => JSON.stringify([says(g, now, until), saysMore(g, now, until)]);
  return all(had) === all(wanted);
}

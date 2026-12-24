// When a reminder comes, and what may be pushed. Pure: the time, the plan and the choices go in, the answer comes out, so
// every rule can be tested on its own. reminders.ts and push.service.ts do the reading and writing.
import { addDays, daysBetween, toMinutes, type Ymd } from '@sc/planner';
import type { NotificationPrefs } from '@sc/schemas';

/** How many days before an exam or an assignment its reminders come. The last one is urgent. */
export const STAGES = { exam: [7, 3, 1], assignment: [3, 1] } as const;
export type DueKind = keyof typeof STAGES;
export const dueKind = (type: string): DueKind => (['final', 'midterm', 'quiz'].includes(type) ? 'exam' : 'assignment');

/** Exam and assignment reminders come at 09:00 where the person is, or when their quiet hours end if that is later. */
export const MORNING = 9 * 60;
/** The day starts, for what was held back overnight, at 08:00 or when quiet hours end. */
const DAY_START = 8 * 60;
/** Sessions with no more than this between them are one block, with one reminder. */
const BLOCK_GAP = 30;
/** A study reminder is of no use this long after the session started. */
const STUDY_LATE = 15;
/** Minutes there are at least between two study reminders. */
export const STUDY_GAP = 60;
/** After reminders on this many days in a row with no study, they stop until the person studies or saves their settings. */
export const GIVE_UP_AFTER = 3;
/** Routine pushes a person gets in a day at most, from all their universities. */
export const ROUTINE_A_DAY = 2;

const MIN = 60_000;
const DAY = 24 * 60;

// ---- Time where the person is ---------------------------------------------------------------

/** The date and the minutes since midnight there. A zone this computer does not know counts as UTC. */
export function localTime(timezone: string, at: Date): { day: Ymd; minute: number } {
  let f: Intl.DateTimeFormat;
  const how = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
  try {
    f = new Intl.DateTimeFormat('en-CA', { ...how, timeZone: timezone });
  } catch {
    f = new Intl.DateTimeFormat('en-CA', { ...how, timeZone: 'UTC' });
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}

/** The moment it is this many minutes past midnight on this day there. A time the clocks skip counts as the hour after. */
export function momentAt(timezone: string, day: Ymd, minute: number): Date {
  const wanted = Date.parse(`${day}T00:00:00Z`) + minute * MIN;
  const read = (ms: number) => {
    const l = localTime(timezone, new Date(ms));
    return Date.parse(`${l.day}T00:00:00Z`) + l.minute * MIN;
  };
  // Twice, as the first guess can fall on the other side of a change of the clocks.
  let at = wanted - (read(wanted) - wanted);
  at -= read(at) - wanted;
  return new Date(at);
}

type Quiet = NotificationPrefs['quiet'];
export function isQuiet(minute: number, q: Quiet): boolean {
  if (!q) return false;
  const [from, to, m] = [toMinutes(q.from), toMinutes(q.to), ((minute % DAY) + DAY) % DAY];
  return from < to ? m >= from && m < to : m >= from || m < to;
}
/** This time of day, or when quiet hours end if it falls in them. */
const awake = (minute: number, q: Quiet) => (q && isQuiet(minute, q) ? toMinutes(q.to) : minute);

/** The next time the person's day starts, after now. */
export function nextDayStart(timezone: string, q: Quiet, now: Date): Date {
  const { day } = localTime(timezone, now);
  const start = awake(DAY_START, q);
  const today = momentAt(timezone, day, start);
  return today > now ? today : momentAt(timezone, addDays(day, 1), start);
}

// ---- Which reminders there are --------------------------------------------------------------

/** An exam or assignment that is not done. */
export interface DueItem {
  id: string;
  kind: DueKind;
  date: Ymd;
  /** When it was added or last changed: someone who has just set a date needs no reminder of it straight away. */
  changedAt: Date;
}
/** A session in the plan. */
export interface Session {
  date: Ymd;
  start: string;
  minutes: number;
  done: boolean;
  /** When the person put it at this time themselves. Then they need no reminder of it straight away. */
  movedAt?: Date | null;
}

export interface Facts<D extends DueItem, S extends Session> {
  now: Date;
  timezone: string;
  prefs: NotificationPrefs;
  due: D[];
  /** Today's and tomorrow's, finished ones too. */
  sessions: S[];
  /** When the last study reminder was written. */
  lastStudy: Date | null;
  /** On how many days before today there was a study reminder, since they last studied. */
  ignored: number;
}

interface Common {
  /** The same for the same reminder, so it is written once. The date is in it, so a move makes a new one. */
  key: string;
  expiresAt: Date;
  /** Its time has just come: to be written, if it was not. The others still hold if they are there, and are not written late. */
  fresh: boolean;
}
export type Reminder<D, S> =
  | (Common & { kind: DueKind; days: number; item: D })
  | (Common & { kind: 'study'; first: S; last: boolean });

export interface Outlook<D, S> {
  /** The reminders that are true now. Any other that was written before is out of date. */
  reminders: Reminder<D, S>[];
  /** When to look again. */
  next: Date;
  /** The next routine exam or assignment reminder. */
  nextDeadline: Date | null;
}

export function outlook<D extends DueItem, S extends Session>(f: Facts<D, S>): Outlook<D, S> {
  const { now, timezone: tz, prefs } = f;
  const { day: today } = localTime(tz, now);
  const reminders: Reminder<D, S>[] = [];
  const later: Date[] = [nextDayStart(tz, prefs.quiet, now)];
  const deadlines: Date[] = [];

  for (const item of f.due) {
    if (daysBetween(today, item.date) <= 0) continue;
    const wanted = prefs.enabled && (item.kind === 'exam' ? prefs.exams : prefs.assignments);
    let reached: { days: number; at: Date } | null = null;
    for (const days of STAGES[item.kind]) {
      const at = momentAt(tz, addDays(item.date, -days), awake(MORNING, prefs.quiet));
      if (at <= now) reached = { days, at };
      else if (wanted) {
        later.push(at);
        if (days > 1) deadlines.push(at);
      }
    }
    // Only the latest one: "tomorrow" takes the place of "in three days".
    if (!reached) continue;
    reminders.push({
      kind: item.kind, key: `due:${item.id}:${item.date}:${reached.days}`, days: reached.days, item,
      expiresAt: momentAt(tz, item.date, 0),
      fresh: wanted && localTime(tz, reached.at).day === today && item.changedAt < reached.at,
    });
  }

  if (prefs.enabled && prefs.studyLead !== null) {
    for (const block of blocks(f.sessions)) {
      const first = block[0]!;
      if (block.some((s) => s.done)) continue; // Finished, or started without being asked.
      const minute = toMinutes(first.start) - prefs.studyLead;
      const start = momentAt(tz, first.date, toMinutes(first.start));
      const at = new Date(start.getTime() - prefs.studyLead * MIN);
      const expiresAt = new Date(start.getTime() + STUDY_LATE * MIN);
      if (expiresAt <= now || isQuiet(minute, prefs.quiet)) continue;
      if (at > now) {
        later.push(at);
        continue;
      }
      const known = !!first.movedAt && first.movedAt >= at;
      reminders.push({
        kind: 'study', key: `study:${first.date}:${first.start}`, first, expiresAt,
        last: f.ignored === GIVE_UP_AFTER - 1,
        fresh: !known && f.ignored < GIVE_UP_AFTER && (!f.lastStudy || now.getTime() - f.lastStudy.getTime() >= STUDY_GAP * MIN),
      });
    }
  }

  const soonest = (xs: Date[]) => (xs.length ? new Date(Math.min(...xs.map((d) => d.getTime()))) : null);
  return { reminders, next: soonest(later)!, nextDeadline: soonest(deadlines) };
}

/** Sessions of one day that follow each other, in order. */
function blocks<S extends Session>(sessions: S[]): S[][] {
  const out: S[][] = [];
  let end = 0;
  for (const s of [...sessions].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))) {
    const start = toMinutes(s.start);
    const open = out.at(-1);
    if (open && open[0]!.date === s.date && start - end <= BLOCK_GAP) {
      open.push(s);
      end = Math.max(end, start + s.minutes);
    } else {
      out.push([s]);
      end = start + s.minutes;
    }
  }
  return out;
}

// ---- What is pushed -------------------------------------------------------------------------

/** A notification that waits to be pushed, with what its person chose. */
export interface Waiting {
  id: string;
  kind: string;
  urgent: boolean;
  expiresAt: Date | null;
  timezone: string;
  prefs: NotificationPrefs;
  /** Their next routine exam or assignment reminder. */
  nextDeadline: Date | null;
}
export interface Verdict<W> {
  /** Go now, together in one push, the most important first. */
  send: W[];
  /** Will not be pushed. They stay in the app. */
  drop: W[];
  hold: { row: W; until: Date }[];
}

const ORDER = ['exam', 'assignment', 'course', 'ai_budget', 'study'];
const rank = (w: Waiting) => (w.urgent ? 0 : 10) + ORDER.indexOf(w.kind);

/**
 * What happens to everything that waits for one person. Nothing goes in quiet hours. What is urgent always goes, and takes
 * the rest along. Otherwise at most two pushes go in a day, one of them kept for an exam or assignment reminder still to
 * come that day; what is over that waits for the next morning, except a study reminder, which is only good at its time.
 */
export function sortOut<W extends Waiting>(waiting: W[], recent: { at: Date; routine: boolean }[], now: Date): Verdict<W> {
  const v: Verdict<W> = { send: [], drop: [], hold: [] };
  const ready: W[] = [];
  const hold = (row: W, until: Date) => {
    if (row.kind === 'study' || (row.expiresAt && row.expiresAt <= until)) v.drop.push(row);
    else v.hold.push({ row, until });
  };
  for (const w of waiting) {
    const p = w.prefs;
    const off = !p.enabled || (w.kind === 'study' && p.studyLead === null) || (w.kind === 'exam' && !p.exams) || (w.kind === 'assignment' && !p.assignments);
    if (off) v.drop.push(w);
    else if (isQuiet(localTime(w.timezone, now).minute, p.quiet)) hold(w, quietEnd(w.timezone, p.quiet!, now));
    else ready.push(w);
  }
  if (!ready.length) return v;

  const { timezone, prefs } = ready[0]!;
  const today = localTime(timezone, now).day;
  const isToday = (d: Date) => localTime(timezone, d).day === today;
  const had = recent.filter((r) => r.routine && isToday(r.at)).length;
  const important = ready.some((w) => w.kind === 'exam' || w.kind === 'assignment');
  const keepOne = !important && ready.some((w) => w.nextDeadline && w.nextDeadline > now && isToday(w.nextDeadline));
  if (ready.some((w) => w.urgent) || had < ROUTINE_A_DAY - (keepOne ? 1 : 0)) v.send = ready.sort((a, b) => rank(a) - rank(b));
  else for (const w of ready) hold(w, nextDayStart(timezone, prefs.quiet, now));
  return v;
}

function quietEnd(timezone: string, q: NonNullable<Quiet>, now: Date): Date {
  const { day } = localTime(timezone, now);
  const today = momentAt(timezone, day, toMinutes(q.to));
  return today > now ? today : momentAt(timezone, addDays(day, 1), toMinutes(q.to));
}

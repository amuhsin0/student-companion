import type { Hhmm, Ymd } from './types.js';

const pad = (n: number) => String(n).padStart(2, '0');

export function toMinutes(t: Hhmm): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) throw new Error(`Not a time: ${t}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function fromMinutes(m: number): Hhmm {
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

// Dates are handled as UTC midnights so daylight-saving changes never shift a day.
export function toUtc(d: Ymd): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) throw new Error(`Not a date: ${d}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function fromUtc(ms: number): Ymd {
  const x = new Date(ms);
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
}

export function addDays(d: Ymd, n: number): Ymd {
  return fromUtc(toUtc(d) + n * 86_400_000);
}

/** Whole days from `a` to `b` (positive when `b` is later). */
export function daysBetween(a: Ymd, b: Ymd): number {
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(d: Ymd): number {
  return new Date(toUtc(d)).getUTCDay();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** For example `Tue 8 Dec`. */
export function shortDate(d: Ymd): string {
  const x = new Date(toUtc(d));
  return `${DAYS[x.getUTCDay()]} ${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`;
}

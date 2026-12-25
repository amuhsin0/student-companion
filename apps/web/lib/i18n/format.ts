// Turning messages and dates into text in the reader's language. Used on the server and in the browser alike.
import type { Lang } from './config';

/** A message that changes with a number: a form per plural category of the language, with {n} for the number. */
export type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
export type Vars = Record<string, string | number>;

/** Fills the {name} slots of a message. */
export function fill(text: string, vars?: Vars): string {
  return vars ? text.replace(/\{(\w+)\}/g, (slot, key: string) => (key in vars ? String(vars[key]) : slot)) : text;
}

const rules = new Map<Lang, Intl.PluralRules>();
/**
 * The form of a message for a count, by the language's own plural rules (Arabic has six), with {n} and any other slots filled.
 * A "zero" form, when given, is used for 0 in every language ("Nothing due" rather than "0 due").
 */
export function plural(lang: Lang, forms: Plural, n: number, vars?: Vars): string {
  return fill(pluralForm(lang, forms, n), { n, ...vars });
}

/** Which of a message's forms a count takes, before its slots are filled. */
export function pluralForm(lang: Lang, forms: Plural, n: number): string {
  let r = rules.get(lang);
  if (!r) rules.set(lang, (r = new Intl.PluralRules(lang === 'kmr' ? 'ckb' : lang)));
  return (n === 0 ? forms.zero : undefined) ?? forms[r.select(n)] ?? forms.other;
}

/** Letters written left to right (Latin, Greek, Cyrillic): a value holding any is kept apart from the right-to-left words around it. */
const LTR_LETTER = /[A-Za-z\u00C0-\u02AF\u0370-\u03FF\u0400-\u04FF]/;
/**
 * Wraps a value holding left-to-right letters in Unicode's first-strong isolate, so "Communication Systems", "2026 Fall" or
 * "2 KB" inside Arabic or Kurdish read as written rather than being reordered around the words next to them. Numbers and
 * right-to-left words are left as they are, so "15%" keeps its usual look.
 */
export const isolate = (v: unknown) => {
  const s = String(v);
  return LTR_LETTER.test(s) ? `\u2068${s}\u2069` : s;
};
/** Takes the isolate marks back out, for text that is saved rather than shown. */
export const unisolate = (s: string) => s.replace(/[\u2066-\u2069]/g, '');

export interface CalendarNames {
  /** January first. */
  months: string[];
  /** Sunday first. */
  days: string[];
  /** Sunday first, for small spaces. */
  daysShort: string[];
}

// Month and weekday names. Arabic uses the month names of Iraq and the Levant; Kurdish its own.
const NAMES: Record<Exclude<Lang, 'en'>, CalendarNames> = {
  ar: {
    months: ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'],
    days: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
    daysShort: ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'],
  },
  ckb: {
    months: ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەمووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'],
    days: ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە'],
    daysShort: ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە'],
  },
  kmr: {
    months: ['کانوونا دووێ', 'شوبات', 'ئادار', 'نیسان', 'گولان', 'حزیران', 'تیرمەه', 'تەباخ', 'ئەیلوول', 'چریا ئێکێ', 'چریا دووێ', 'کانوونا ئێکێ'],
    days: ['یەکشەمب', 'دووشەمب', 'سێشەمب', 'چارشەمب', 'پێنجشەمب', 'ئەینی', 'شەمبی'],
    daysShort: ['یەکشەمب', 'دووشەمب', 'سێشەمب', 'چارشەمب', 'پێنجشەمب', 'ئەینی', 'شەمبی'],
  },
};

let english: CalendarNames | null = null;
/** Month and weekday names in a language. */
export function calendarNames(lang: Lang): CalendarNames {
  if (lang !== 'en') return NAMES[lang];
  const at = (o: Intl.DateTimeFormatOptions, d: number, m = 0) => new Date(Date.UTC(2023, m, d)).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  // 1 January 2023 was a Sunday.
  english ??= {
    months: Array.from({ length: 12 }, (_, m) => at({ month: 'long' }, 1, m)),
    days: Array.from({ length: 7 }, (_, d) => at({ weekday: 'long' }, d + 1)),
    daysShort: Array.from({ length: 7 }, (_, d) => at({ weekday: 'short' }, d + 1)),
  };
  return english;
}

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/**
 * A date, or date and time, as the app shows it. English reads as before (British style). Arabic and Kurdish name the
 * weekday and month in the language, keep Western digits, and show times on the 24-hour clock: "شەممە، 14 کانوونی یەکەم".
 * Short month names do not exist in these languages, so a short month is the full name.
 */
export function formatDate(lang: Lang, value: Date | string | number, opts: Intl.DateTimeFormatOptions = {}): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  if (lang === 'en') return d.toLocaleString('en-GB', Object.keys(opts).length ? opts : { dateStyle: 'medium' });
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: opts.timeZone, weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  const names = NAMES[lang];
  const style = opts.dateStyle;
  const showDay = !!opts.day || !!style;
  const showMonth = !!opts.month || !!style;
  const showYear = !!opts.year || style === 'medium' || style === 'long' || style === 'full';
  const showWeekday = !!opts.weekday || style === 'full';
  const showTime = !!opts.hour || !!opts.timeStyle;
  // A numeric month ("26/10") is for tight spaces such as a chart's axis, where month names would run into each other.
  const numeric = opts.month === 'numeric' || opts.month === '2-digit';
  const date = numeric
    ? [showDay ? String(Number(get('day'))) : '', String(Number(get('month'))), showYear ? get('year') : ''].filter(Boolean).join('/')
    : [showDay ? String(Number(get('day'))) : '', showMonth ? names.months[Number(get('month')) - 1] : '', showYear ? get('year') : '']
        .filter(Boolean)
        .join(' ');
  const time = showTime ? `${get('hour')}:${get('minute')}` : '';
  const weekday = showWeekday ? (opts.weekday === 'long' || style === 'full' ? names.days : names.daysShort)[WEEKDAY[get('weekday')] ?? 0]! : '';
  const head = [weekday, date].filter(Boolean).join('، ');
  return [head, time].filter(Boolean).join(head && time ? '، ' : '') || date;
}

/** A clock time on the 24-hour clock, as everywhere in the app ("14:30"), whatever language or clock the device is set to. */
export function formatTime(lang: Lang, value: Date | string | number, timeZone?: string): string {
  const d = new Date(value);
  if (lang === 'en') return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone });
  return formatDate(lang, d, { hour: '2-digit', minute: '2-digit', timeZone });
}

/** A number with the language's grouping (Western digits everywhere). */
export function formatNumber(lang: Lang, n: number, opts?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat('en-GB', { numberingSystem: 'latn', ...opts }).format(n);
}

/** Arabic-Indic (٠–٩) and Persian (۰–۹) digits, as Arabic and Kurdish keyboards type them, turned into 0–9. */
export function latinDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) % 16));
}

/** Which way a text reads: from the right if there is Arabic or Kurdish in it, also when it starts with an English course name. */
export const dirOf = (text: string): 'rtl' | 'ltr' => (/[\u0591-\u07ff\ufb1d-\ufdfd\ufe70-\ufefc]/.test(text) ? 'rtl' : 'ltr');

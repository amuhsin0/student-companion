'use client';

import { createContext, useContext, useMemo } from 'react';
import { LANG_INFO, type Lang } from '@/lib/i18n/config';
import { errorText } from '@/lib/i18n/errors';
import { calendarNames, fill, formatDate, formatNumber, formatTime, isolate, pluralForm, type CalendarNames, type Plural, type Vars } from '@/lib/i18n/format';
import type { Messages } from '@/lib/i18n/messages/en';

export interface I18n {
  lang: Lang;
  dir: 'ltr' | 'rtl';
  /** Every message in the page's language. */
  t: Messages;
  /** Fills a message's {slots}. */
  fill: (text: string, vars?: Vars) => string;
  /** The form of a message for a number. */
  plural: (forms: Plural, n: number, vars?: Vars) => string;
  /** A date or date and time. */
  date: (value: Date | string | number, opts?: Intl.DateTimeFormatOptions) => string;
  /** A calendar day given as YYYY-MM-DD; by default the short weekday, day and month ("Mon 14 Dec"). */
  day: (ymd: string, opts?: Intl.DateTimeFormatOptions) => string;
  time: (value: Date | string | number, timeZone?: string) => string;
  num: (n: number, opts?: Intl.NumberFormatOptions) => string;
  /** A length of time from minutes: "45 min", or "1.5 h" from an hour up. */
  dur: (minutes: number) => string;
  /** Joins a list: "a, b and c". */
  list: (items: string[]) => string;
  /** Joins the bits of a detail line with " · ", leaving out empty ones: "Quiz · 10% of grade · Mon 14 Dec". */
  parts: (items: (string | null | undefined | false)[]) => string;
  /** Month and weekday names. */
  names: CalendarNames;
  /** A failed API call, in words. */
  err: (e: unknown) => string;
}

const I18nContext = createContext<I18n | null>(null);

/** Gives every screen the page's language. The server chooses it and sends only that language's messages. */
export function I18nProvider({ lang, messages, children }: { lang: Lang; messages: Messages; children: React.ReactNode }) {
  const value = useMemo<I18n>(() => {
    // On a right-to-left page a value in Latin letters put into a sentence keeps its own direction (see isolate).
    const rtl = LANG_INFO[lang].dir === 'rtl';
    const iso = (v: unknown) => (rtl ? isolate(v) : String(v));
    const put = (text: string, vars?: Vars) => (vars && rtl ? fill(text, Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, iso(v)]))) : fill(text, vars));
    return {
      lang,
      dir: LANG_INFO[lang].dir,
      t: messages,
      fill: put,
      plural: (forms, n, vars) => put(pluralForm(lang, forms, n), { n, ...vars }),
      date: (v, opts) => formatDate(lang, v, opts),
      day: (ymd, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => formatDate(lang, `${ymd}T00:00:00Z`, { ...opts, timeZone: 'UTC' }),
      time: (v, timeZone) => formatTime(lang, v, timeZone),
      num: (n, opts) => formatNumber(lang, n, opts),
      dur: (m) => (m < 60 ? fill(messages.common.min, { n: Math.round(m) }) : fill(messages.common.hrs, { n: formatNumber(lang, Math.round((m / 60) * 10) / 10) })),
      list: (items) => {
        if (items.length < 2) return items.map(iso).join('');
        const last = items.at(-1)!;
        // Arabic joins "و" to the word after it, but not to one in Latin letters.
        const and = lang === 'ar' && !/^[\u0600-\u06FF]/.test(last) ? `${messages.common.and} ` : messages.common.and;
        return `${items.slice(0, -1).map(iso).join(lang === 'en' ? ', ' : '، ')}${and}${iso(last)}`;
      },
      parts: (items) => items.filter((x): x is string => !!x).map(iso).join(messages.common.dot),
      names: calendarNames(lang),
      err: (e) => errorText(messages, lang, e),
    };
  }, [lang, messages]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n outside I18nProvider');
  return value;
}

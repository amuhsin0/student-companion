// The words the planner writes into a plan (session titles, the line saying why a session is there, and why an
// assessment is at risk), in each language the app speaks. English reads exactly as it always has.
import { shortDate, toUtc } from './time.js';
import type { AssessmentType, Ymd } from './types.js';

export const LANGS = ['en', 'ar', 'ckb', 'kmr'] as const;
/** English, Arabic, Kurdish Sorani, and Kurdish Badini (Kurmanji written in Arabic script). */
export type Lang = (typeof LANGS)[number];
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v);

/** Month and weekday names. Arabic uses the month names read in Iraq and the Levant. */
export const CALENDAR: Record<Exclude<Lang, 'en'>, { months: string[]; days: string[] }> = {
  ar: {
    months: ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'],
    days: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
  },
  ckb: {
    months: ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەمووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'],
    days: ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە'],
  },
  kmr: {
    months: ['کانوونا دووێ', 'شوبات', 'ئادار', 'نیسان', 'گولان', 'حزیران', 'تیرمەه', 'تەباخ', 'ئەیلوول', 'چریا ئێکێ', 'چریا دووێ', 'کانوونا ئێکێ'],
    days: ['یەکشەمب', 'دووشەمب', 'سێشەمب', 'چارشەمب', 'پێنجشەمب', 'ئەینی', 'شەمبی'],
  },
};

/** A date as a weekday, day and month: `Tue 8 Dec`, `الثلاثاء 8 كانون الأول`, `سێشەممە 8 کانوونی یەکەم`. */
export function dayAndMonth(lang: Lang, d: Ymd): string {
  if (lang === 'en') return shortDate(d);
  const x = new Date(toUtc(d));
  const c = CALENDAR[lang];
  return `${c.days[x.getUTCDay()]} ${x.getUTCDate()} ${c.months[x.getUTCMonth()]}`;
}

type Forms = { one: string; two?: string; few?: string; many?: string; other: string };
/** Picks the form for a count, by the language's plural rules, and puts the number in for {n}. */
export function count(lang: Lang, n: number, f: Forms): string {
  // Badini has no plural rules of its own in browsers' and Node's data; Sorani's are the same (one, other).
  const rule = new Intl.PluralRules(lang === 'kmr' ? 'ckb' : lang).select(n) as keyof Forms;
  return (f[rule] ?? f.other).replace('{n}', String(n));
}

export interface Phrases {
  types: Record<AssessmentType, string>;
  sep: string;
  finalCheck: (title: string) => string;
  finalReview: (title: string) => string;
  /** "Midterm today at 09:00". */
  dueToday: (type: string, time?: string) => string;
  dueTodayWork: string;
  dueTodayExam: string;
  moved: (date: string) => string;
  /** "Midterm tomorrow", "Midterm in 3 days". */
  dueIn: (type: string, days: number) => string;
  uses: (names: string[]) => string;
  workOn: (title: string) => string;
  mockTest: (title: string) => string;
  mockReview: (title: string) => string;
  rehearse: string;
  fixWrong: string;
  studyFor: (title: string) => string;
  topic: (kind: 'learn' | 'practice' | 'revise', title: string) => string;
  notStudied: string;
  notProven: string;
  keepFresh: string;
  keepPace: string;
  flashcards: string;
  mistakes: string;
  cardsDue: (n: number) => string;
  spaced: string;
  openMistakes: (n: number) => string;
  riskWork: string;
  riskExam: string;
}

const en: Phrases = {
  types: { final: 'Final exam', midterm: 'Midterm', quiz: 'Quiz', lab: 'Lab exam', assignment: 'Assignment', project: 'Project', report: 'Report' },
  sep: ' · ',
  finalCheck: (t) => `Final check and submit: ${t}`,
  finalReview: (t) => `Final review: ${t}`,
  dueToday: (type, time) => `${type} today${time ? ` at ${time}` : ''}`,
  dueTodayWork: 'check the requirements, then submit',
  dueTodayExam: 'key formulas and your mistake notebook, no new material',
  moved: (d) => `Moved from ${d} (unfinished)`,
  dueIn: (type, n) => `${type} ${n === 1 ? 'tomorrow' : `in ${n} days`}`,
  uses: (names) => `uses ${names.join(', ')}`,
  workOn: (t) => `Work on: ${t}`,
  mockTest: (t) => `Timed mock test: ${t}`,
  mockReview: (t) => `Review mock-test mistakes: ${t}`,
  rehearse: 'rehearse under exam conditions',
  fixWrong: 'fix what went wrong',
  studyFor: (t) => `Study for ${t}`,
  topic: (k, t) => `${k === 'learn' ? 'Learn' : k === 'practice' ? 'Practice' : 'Revise'}: ${t}`,
  notStudied: 'not studied yet',
  notProven: 'studied, not yet proven in a quiz',
  keepFresh: 'mastered, keep it fresh',
  keepPace: 'Keeping pace in a course with no deadline in the next three weeks',
  flashcards: 'Flashcard review',
  mistakes: 'Mistake notebook review',
  cardsDue: (n) => `${n} card${n > 1 ? 's' : ''} due · spaced repetition`,
  spaced: 'Spaced repetition',
  openMistakes: (n) => `${n} open mistake${n > 1 ? 's' : ''} to revisit`,
  riskWork: 'No free time found to work on this before it is due.',
  riskExam: 'No free study time found before this exam.',
};

// Written without vowel marks (تعلم, not تعلّم): the app's Arabic font, Speda, cannot draw them.
const ar: Phrases = {
  types: { final: 'امتحان نهائي', midterm: 'امتحان نصف الفصل', quiz: 'اختبار قصير', lab: 'امتحان عملي', assignment: 'واجب', project: 'مشروع', report: 'تقرير' },
  sep: ' · ',
  finalCheck: (t) => `تحقق أخير وتسليم: ${t}`,
  finalReview: (t) => `مراجعة نهائية: ${t}`,
  dueToday: (type, time) => `${type} اليوم${time ? ` الساعة ${time}` : ''}`,
  dueTodayWork: 'راجع المتطلبات ثم سلم',
  dueTodayExam: 'القوانين الأساسية ودفتر أخطائك، بلا مادة جديدة',
  moved: (d) => `نقلت من ${d} (لم تكتمل)`,
  dueIn: (type, n) =>
    n === 1 ? `${type} غدا` : `${type} ${count('ar', n, { one: 'بعد يوم', two: 'بعد يومين', few: 'بعد {n} أيام', many: 'بعد {n} يوما', other: 'بعد {n} يوم' })}`,
  uses: (names) => `يستخدم ${names.join('، ')}`,
  workOn: (t) => `العمل على: ${t}`,
  mockTest: (t) => `امتحان تجريبي بوقت محدد: ${t}`,
  mockReview: (t) => `مراجعة أخطاء الامتحان التجريبي: ${t}`,
  rehearse: 'تدرب في ظروف الامتحان',
  fixWrong: 'صحح ما أخطأت فيه',
  studyFor: (t) => `دراسة: ${t}`,
  topic: (k, t) => `${k === 'learn' ? 'تعلم' : k === 'practice' ? 'تمرين' : 'مراجعة'}: ${t}`,
  notStudied: 'لم يدرس بعد',
  notProven: 'درس، ولم يثبت في اختبار بعد',
  keepFresh: 'متقن، حافظ عليه حاضرا',
  keepPace: 'مواكبة مقرر ليس فيه موعد نهائي في الأسابيع الثلاثة القادمة',
  flashcards: 'مراجعة البطاقات التعليمية',
  mistakes: 'مراجعة دفتر الأخطاء',
  cardsDue: (n) =>
    `${count('ar', n, { one: 'بطاقة واحدة مستحقة', two: 'بطاقتان مستحقتان', few: '{n} بطاقات مستحقة', many: '{n} بطاقة مستحقة', other: '{n} بطاقة مستحقة' })} · تكرار متباعد`,
  spaced: 'تكرار متباعد',
  openMistakes: (n) =>
    count('ar', n, { one: 'خطأ واحد مفتوح للمراجعة', two: 'خطآن مفتوحان للمراجعة', few: '{n} أخطاء مفتوحة للمراجعة', many: '{n} خطأ مفتوحا للمراجعة', other: '{n} خطأ مفتوح للمراجعة' }),
  riskWork: 'لم يعثر على وقت فارغ للعمل على هذا قبل موعد تسليمه.',
  riskExam: 'لم يعثر على وقت دراسة فارغ قبل هذا الامتحان.',
};

const ckb: Phrases = {
  types: { final: 'ئیمتیحانی کۆتایی', midterm: 'ئیمتیحانی نیوەی وەرز', quiz: 'کویز', lab: 'ئیمتیحانی تاقیگە', assignment: 'ئەرک', project: 'پڕۆژە', report: 'ڕاپۆرت' },
  sep: ' · ',
  finalCheck: (t) => `پشکنینی کۆتایی و ناردن: ${t}`,
  finalReview: (t) => `پێداچوونەوەی کۆتایی: ${t}`,
  dueToday: (type, time) => `${type} ئەمڕۆ${time ? ` کاتژمێر ${time}` : ''}`,
  dueTodayWork: 'مەرجەکان بپشکنە، پاشان بینێرە',
  dueTodayExam: 'یاسا سەرەکییەکان و دەفتەری هەڵەکانت، هیچ بابەتێکی نوێ نا',
  moved: (d) => `گوازرایەوە لە ${d} (تەواو نەکرابوو)`,
  dueIn: (type, n) => (n === 1 ? `${type} سبەینێ` : `${type} دوای ${n} ڕۆژ`),
  uses: (names) => `بەکاردەهێنێت: ${names.join('، ')}`,
  workOn: (t) => `کارکردن لەسەر: ${t}`,
  mockTest: (t) => `ئیمتیحانی تاقیکاری بە کات: ${t}`,
  mockReview: (t) => `پێداچوونەوەی هەڵەکانی ئیمتیحانی تاقیکاری: ${t}`,
  rehearse: 'لە بارودۆخی ئیمتیحاندا ڕاهێنان بکە',
  fixWrong: 'ئەوەی هەڵە بوو ڕاستی بکەرەوە',
  studyFor: (t) => `خوێندن بۆ ${t}`,
  topic: (k, t) => `${k === 'learn' ? 'فێربوون' : k === 'practice' ? 'ڕاهێنان' : 'پێداچوونەوە'}: ${t}`,
  notStudied: 'هێشتا نەخوێندراوە',
  notProven: 'خوێندراوە، بەڵام هێشتا لە تاقیکردنەوەدا نەسەلمێنراوە',
  keepFresh: 'تەواو فێربوویت، با لە بیرت بمێنێت',
  keepPace: 'بەردەوامبوون لە کۆرسێک کە لە سێ هەفتەی داهاتوودا وادەی کۆتایی تێدا نییە',
  flashcards: 'پێداچوونەوەی کارتی فێربوون',
  mistakes: 'پێداچوونەوەی دەفتەری هەڵەکان',
  cardsDue: (n) => `${n} کارت کاتی پێداچوونەوەیەتی · دووبارەکردنەوەی ماوەدار`,
  spaced: 'دووبارەکردنەوەی ماوەدار',
  openMistakes: (n) => `${n} هەڵەی کراوە بۆ پێداچوونەوە`,
  riskWork: 'هیچ کاتێکی بەتاڵ نەدۆزرایەوە بۆ کارکردن لەسەر ئەمە پێش وادەکەی.',
  riskExam: 'هیچ کاتێکی بەتاڵی خوێندن نەدۆزرایەوە پێش ئەم ئیمتیحانە.',
};

const kmr: Phrases = {
  types: { final: 'ئەزموونا دوماهیێ', midterm: 'ئەزموونا نیڤا وەرزی', quiz: 'کویز', lab: 'ئەزموونا تاقیگەهێ', assignment: 'ئەرک', project: 'پرۆژە', report: 'ڕاپۆرت' },
  sep: ' · ',
  finalCheck: (t) => `پشکنینا دوماهیێ و هنارتن: ${t}`,
  finalReview: (t) => `پێداچوونەڤا دوماهیێ: ${t}`,
  dueToday: (type, time) => `${type} ئەڤرۆ${time ? ` دەمژمێر ${time}` : ''}`,
  dueTodayWork: 'مەرجان بپشکنە، پاشی بهنێرە',
  dueTodayExam: 'یاسایێن سەرەکی و دەفتەرا خەلەتیێن تە، چ بابەتێن نوی نە',
  moved: (d) => `ژ ${d} هاتە گوهاستن (ب دوماهی نەهاتبوو)`,
  dueIn: (type, n) => (n === 1 ? `${type} سوبەهی` : `${type} پشتی ${n} ڕۆژان`),
  uses: (names) => `بکاردئینیت: ${names.join('، ')}`,
  workOn: (t) => `کارکرن ل سەر: ${t}`,
  mockTest: (t) => `ئەزموونا تاقیکاری ب دەم: ${t}`,
  mockReview: (t) => `پێداچوونەڤا خەلەتیێن ئەزموونا تاقیکاری: ${t}`,
  rehearse: 'د بارودۆخێ ئەزموونێ دا ڕاهێنانێ بکە',
  fixWrong: 'وێ یا خەلەت بووی ڕاست بکە',
  studyFor: (t) => `خواندن بۆ ${t}`,
  topic: (k, t) => `${k === 'learn' ? 'فێربوون' : k === 'practice' ? 'ڕاهێنان' : 'پێداچوونەڤە'}: ${t}`,
  notStudied: 'هێشتا نەهاتیە خواندن',
  notProven: 'هاتیە خواندن، بەلێ هێشتا د تاقیکرنەکێ دا نەهاتیە سەلماندن',
  keepFresh: 'ب تەمامی فێربووی، بهێلە د بیرا تە دا بمینیت',
  keepPace: 'بەردەوامی د کۆرسەکێ دا کو د سێ حەفتیێن بهێن دا چ ژڤان تێدا نینن',
  flashcards: 'پێداچوونەڤا کارتێن فێربوونێ',
  mistakes: 'پێداچوونەڤا دەفتەرا خەلەتیان',
  cardsDue: (n) => `${n} کارت دەمێ پێداچوونێ یە · دووبارەکرنا ب نۆبە`,
  spaced: 'دووبارەکرنا ب نۆبە',
  openMistakes: (n) => count('kmr', n, { one: '{n} خەلەتیا ڤەکری بۆ پێداچوونەڤێ', other: '{n} خەلەتیێن ڤەکری بۆ پێداچوونەڤێ' }),
  riskWork: 'چ دەمێ ڤالا نەهاتە دیتن بۆ کارکرنێ ل سەر ڤێ بەری ژڤانێ وێ.',
  riskExam: 'چ دەمێ ڤالا بۆ خواندنێ نەهاتە دیتن بەری ڤێ ئەزموونێ.',
};

export const PHRASES: Record<Lang, Phrases> = { en, ar, ckb, kmr };
export const phrasesFor = (lang?: Lang | null): Phrases => PHRASES[lang ?? 'en'] ?? en;

/** One kind of title with a name in it, such as (P) => P.mockTest. */
export type TitlePhrase = (P: Phrases) => (name: string) => string;

/**
 * The name inside a title the planner wrote, in whichever language it was written: "EE305 Quiz 2" from both
 * "Timed mock test: EE305 Quiz 2" and "امتحان تجريبي بوقت محدد: EE305 Quiz 2". Returns which of the given kinds of title
 * it was, or undefined for a title the planner did not write (one the student typed, say).
 */
export function nameInTitle(written: string, phrases: TitlePhrase[]): { name: string; phrase: TitlePhrase } | undefined {
  const mark = '\u0000';
  // Plans made before 21 December 2026 wrote this one with a shadda.
  const title = written.replace(/^تعل\u0651م: /, 'تعلم: ');
  for (const phrase of phrases) {
    for (const lang of LANGS) {
      const made = phrase(PHRASES[lang])(mark);
      const at = made.indexOf(mark);
      const before = made.slice(0, at);
      const after = made.slice(at + mark.length);
      if (!before && !after) continue;
      if (title.length > before.length + after.length && title.startsWith(before) && title.endsWith(after)) {
        return { name: title.slice(before.length, title.length - after.length), phrase };
      }
    }
  }
  return undefined;
}

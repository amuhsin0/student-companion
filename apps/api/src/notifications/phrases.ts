// Notification text in each language the app speaks. English reads exactly as it always has; course codes, titles and
// dates the staff typed are put in as they are.
import { count, dayAndMonth, phrasesFor, type Lang } from '@sc/planner';

/** A date, and the time if there is one: "Tue 8 Dec at 09:00", "الثلاثاء 8 كانون الأول الساعة 09:00". */
export function dayText(lang: Lang, d: Date, time?: string | null): string {
  if (lang === 'en') return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) + (time ? ` at ${time}` : '');
  const at = { ar: 'الساعة', ckb: 'کاتژمێر', kmr: 'دەمژمێر' }[lang];
  return dayAndMonth(lang, d.toISOString().slice(0, 10)) + (time ? ` ${at} ${time}` : '');
}

interface Notices {
  /** A reminder for an exam or deadline this many days away (0 = today). */
  reminder: (title: string, days: number) => string;
  atRisk: (title: string) => string;
  newAssessment: (type: string, course: string, title: string) => string;
  moved: (course: string, title: string) => string;
  movedBody: (now: string, was: string) => string;
  enrolled: (code: string, title: string) => string;
  enrolledLecturer: string;
  enrolledStudent: string;
  newMaterial: (code: string, title: string) => string;
  pages: (n: number) => string;
}

const typeName = (lang: Lang, type: string) => phrasesFor(lang).types[type as keyof ReturnType<typeof phrasesFor>['types']] ?? type;

const NOTICES: Record<Lang, Notices> = {
  en: {
    reminder: (t, n) => `${t} is ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}`,
    atRisk: (t) => `${t} is at risk`,
    newAssessment: (type, c, t) => `New ${type} in ${c}: ${t}`,
    moved: (c, t) => `${c} ${t} has moved`,
    movedBody: (now, was) => `Now ${now} (was ${was})`,
    enrolled: (code, t) => `You are enrolled on ${code} · ${t}`,
    enrolledLecturer: 'You can now edit its topics, exams and timetable.',
    enrolledStudent: 'Its classes and exams are now in your planner.',
    newMaterial: (code, t) => `New material in ${code}: ${t}`,
    pages: (n) => `${n} page${n === 1 ? '' : 's'}`,
  },
  ar: {
    reminder: (t, n) =>
      `${t}: ${n === 0 ? 'اليوم' : n === 1 ? 'غدًا' : count('ar', n, { one: 'بعد يوم', two: 'بعد يومين', few: 'بعد {n} أيام', many: 'بعد {n} يومًا', other: 'بعد {n} يوم' })}`,
    atRisk: (t) => `${t} في خطر`,
    newAssessment: (type, c, t) => `${typeName('ar', type)} جديد في ${c}: ${t}`,
    moved: (c, t) => `تغيّر موعد ${c} ${t}`,
    movedBody: (now, was) => `الموعد الجديد ${now} (كان ${was})`,
    enrolled: (code, t) => `تم تسجيلك في ${code} · ${t}`,
    enrolledLecturer: 'يمكنك الآن تعديل مواضيعه وامتحاناته وجدوله.',
    enrolledStudent: 'صفوفه وامتحاناته الآن في مخطِّطك.',
    newMaterial: (code, t) => `مادة جديدة في ${code}: ${t}`,
    pages: (n) => count('ar', n, { one: 'صفحة واحدة', two: 'صفحتان', few: '{n} صفحات', many: '{n} صفحة', other: '{n} صفحة' }),
  },
  ckb: {
    reminder: (t, n) => `${t}: ${n === 0 ? 'ئەمڕۆ' : n === 1 ? 'سبەینێ' : `دوای ${n} ڕۆژ`}`,
    atRisk: (t) => `${t} لە مەترسیدایە`,
    newAssessment: (type, c, t) => `زیادکرا بۆ ${c}: ${t} (${typeName('ckb', type)})`,
    moved: (c, t) => `کاتی ${c} ${t} گۆڕدرا`,
    movedBody: (now, was) => `ئێستا ${now} (پێشتر ${was})`,
    enrolled: (code, t) => `لە ${code} · ${t} تۆمار کرایت`,
    enrolledLecturer: 'ئێستا دەتوانیت بابەت و ئیمتیحان و خشتەکەی دەستکاری بکەیت.',
    enrolledStudent: 'وانە و ئیمتیحانەکانی ئێستا لە پلاندانەرەکەتدان.',
    newMaterial: (code, t) => `کەرەستەی نوێ لە ${code}: ${t}`,
    pages: (n) => `${n} لاپەڕە`,
  },
  kmr: {
    reminder: (t, n) => `${t}: ${n === 0 ? 'ئەڤرۆ' : n === 1 ? 'سوبەهی' : `پشتی ${n} ڕۆژان`}`,
    atRisk: (t) => `${t} د مەترسیێ دا یە`,
    newAssessment: (type, c, t) => `هاتە زێدەکرن بۆ ${c}: ${t} (${typeName('kmr', type)})`,
    moved: (c, t) => `دەمێ ${c} ${t} هاتە گوهۆڕین`,
    movedBody: (now, was) => `نوکە ${now} (بەری ${was})`,
    enrolled: (code, t) => `تو د ${code} · ${t} دا هاتییە تۆمارکرن`,
    enrolledLecturer: 'نوکە دشێی بابەت و ئەزموون و خشتێ وێ دەستکاری بکەی.',
    enrolledStudent: 'وانە و ئەزموونێن وێ نوکە د پلاندانەرێ تە دا نە.',
    newMaterial: (code, t) => `کەرەستێن نوی د ${code} دا: ${t}`,
    pages: (n) => `${n} لاپەڕ`,
  },
};

export const notices = (lang: Lang): Notices => NOTICES[lang] ?? NOTICES.en;

// Notification text in each language the app speaks: friendly, short, and still right when it is read a day later, so
// dates are written out. Course and exam titles are put in as they were typed.
import { count, dayAndMonth, phrasesFor, type Lang } from '@sc/planner';

/** A date, and the time if there is one: "Tue 8 Dec at 09:00", "الثلاثاء 8 كانون الأول الساعة 09:00". */
export function dayText(lang: Lang, d: Date, time?: string | null): string {
  if (lang === 'en') return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) + (time ? ` at ${time}` : '');
  const at = { ar: 'الساعة', ckb: 'کاتژمێر', kmr: 'دەمژمێر' }[lang];
  return dayAndMonth(lang, d.toISOString().slice(0, 10)) + (time ? ` ${at} ${time}` : '');
}

interface Notices {
  /** What each kind is called, as in the app. */
  kinds: Record<string, string>;
  study: string;
  studyBody: (session: string, time: string) => string;
  /** The last study reminder before they stop. */
  studyLastBody: string;
  examSoon: (exam: string) => string;
  examSoonBody: (when: string) => string;
  examTomorrow: (exam: string) => string;
  examTomorrowBody: (time: string | null) => string;
  workSoon: (work: string) => string;
  workSoonBody: (when: string) => string;
  workTomorrow: (work: string) => string;
  workTomorrowBody: (time: string | null) => string;
  /** Several things in one push. */
  several: (n: number) => string;
  newAssessment: (type: string, course: string, title: string) => string;
  moved: (course: string, title: string) => string;
  movedBody: (now: string, was: string) => string;
  newMaterial: (course: string) => string;
}

const typeName = (lang: Lang, type: string) => phrasesFor(lang).types[type as keyof ReturnType<typeof phrasesFor>['types']] ?? type;

const NOTICES: Record<Lang, Notices> = {
  en: {
    kinds: { study: 'Study reminder', exam: 'Exam', assignment: 'Assignment', course: 'Course update' },
    study: 'Ready to study?',
    studyBody: (s, at) => `Your planned session is waiting: ${s} at ${at}.`,
    studyLastBody: 'You haven’t studied here lately, so this is the last reminder for now. They start again when you do.',
    examSoon: (x) => `Your ${x} is approaching`,
    examSoonBody: (when) => `${when}. Time to review!`,
    examTomorrow: (x) => `Your ${x} is tomorrow`,
    examTomorrowBody: (t) => `${t ? `It starts at ${t}. ` : ''}Review lightly today, then get a good night’s sleep.`,
    workSoon: (x) => `${x} is due soon`,
    workSoonBody: (when) => `${when}. A good time to finish it.`,
    workTomorrow: (x) => `${x} is due tomorrow`,
    workTomorrowBody: (t) => `${t ? `Hand it in by ${t}. ` : ''}Don’t forget to finish it.`,
    several: (n) => `${n} things to remember`,
    newAssessment: (type, c, t) => `New ${typeName('en', type).toLowerCase()} in ${c}: ${t}`,
    moved: (c, t) => `${c} ${t} has moved`,
    movedBody: (now, was) => `Now ${now} (was ${was})`,
    newMaterial: (c) => `New lecture material is available in ${c}`,
  },
  ar: {
    kinds: { study: 'تذكير دراسة', exam: 'امتحان', assignment: 'واجب', course: 'تحديث مقرر' },
    study: 'جاهز للدراسة؟',
    studyBody: (s, at) => `جلستك المخططة بانتظارك: ${s} الساعة ${at}.`,
    studyLastBody: 'لم تدرس هنا مؤخرا، لذلك هذا آخر تذكير الآن. ستعود التذكيرات عندما تدرس.',
    examSoon: (x) => `اقترب موعد ${x}`,
    examSoonBody: (when) => `${when}. حان وقت المراجعة!`,
    examTomorrow: (x) => `${x} غدا`,
    examTomorrowBody: (t) => `${t ? `يبدأ الساعة ${t}. ` : ''}راجع مراجعة خفيفة اليوم، ثم نم جيدا.`,
    workSoon: (x) => `اقترب موعد تسليم ${x}`,
    workSoonBody: (when) => `${when}. وقت مناسب لإنهائه.`,
    workTomorrow: (x) => `موعد تسليم ${x} غدا`,
    workTomorrowBody: (t) => `${t ? `سلمه قبل الساعة ${t}. ` : ''}لا تنس إنهاءه.`,
    several: (n) => count('ar', n, { one: 'أمر واحد لتتذكره', two: 'أمران لتتذكرهما', few: '{n} أمور لتتذكرها', many: '{n} أمرا لتتذكره', other: '{n} أمر لتتذكره' }),
    newAssessment: (type, c, t) => `${typeName('ar', type)} جديد في ${c}: ${t}`,
    moved: (c, t) => `تغير موعد ${c} ${t}`,
    movedBody: (now, was) => `الموعد الجديد ${now} (كان ${was})`,
    newMaterial: (c) => `مادة دراسية جديدة متاحة في ${c}`,
  },
  ckb: {
    kinds: { study: 'بیرخستنەوەی خوێندن', exam: 'ئیمتیحان', assignment: 'ئەرک', course: 'هەواڵی کۆرس' },
    study: 'ئامادەیت بۆ خوێندن؟',
    studyBody: (s, at) => `کاتی خوێندنەکەت چاوەڕێتە: ${s} کاتژمێر ${at}.`,
    studyLastBody: 'لەم دواییەدا لێرە نەتخوێندووە، بۆیە ئەمە دوایین بیرخستنەوەیە بۆ ئێستا. کە بخوێنیت دەگەڕێنەوە.',
    examSoon: (x) => `${x} نزیک بووەتەوە`,
    examSoonBody: (when) => `${when}. کاتی پێداچوونەوەیە!`,
    examTomorrow: (x) => `${x} سبەینێیە`,
    examTomorrowBody: (t) => `${t ? `کاتژمێر ${t} دەست پێدەکات. ` : ''}ئەمڕۆ پێداچوونەوەیەکی سووک بکە، پاشان باش بخەوە.`,
    workSoon: (x) => `کاتی ناردنی ${x} نزیک بووەتەوە`,
    workSoonBody: (when) => `${when}. کاتێکی باشە بۆ تەواوکردنی.`,
    workTomorrow: (x) => `دوا کاتی ${x} سبەینێیە`,
    workTomorrowBody: (t) => `${t ? `پێش کاتژمێر ${t} بینێرە. ` : ''}تەواوکردنی لەبیر مەکە.`,
    several: (n) => `${n} شت بۆ بیرهێنانەوە`,
    newAssessment: (type, c, t) => `زیادکرا بۆ ${c}: ${t} (${typeName('ckb', type)})`,
    moved: (c, t) => `کاتی ${c} ${t} گۆڕدرا`,
    movedBody: (now, was) => `ئێستا ${now} (پێشتر ${was})`,
    newMaterial: (c) => `کەرەستەی نوێی وانە لە ${c} بەردەستە`,
  },
  kmr: {
    kinds: { study: 'بیرئینانا خواندنێ', exam: 'ئەزموون', assignment: 'ئەرک', course: 'دەنگوباسێ کۆرسی' },
    study: 'تو بەرهەڤی بۆ خواندنێ؟',
    studyBody: (s, at) => `دەمێ خواندنا تە ل هیڤیا تە یە: ${s} دەمژمێر ${at}.`,
    studyLastBody: 'ڤێ دوماهیێ تە ل ڤێرە نەخواندیە، لەوما ئەڤە دوماهی بیرئینانە بۆ نوکە. دەما تو بخوینی دێ زڤڕن.',
    examSoon: (x) => `${x} نێزیک بوویە`,
    examSoonBody: (when) => `${when}. دەمێ پێداچوونێ یە!`,
    examTomorrow: (x) => `${x} سوبەهی یە`,
    examTomorrowBody: (t) => `${t ? `دەمژمێر ${t} دەست پێدکەت. ` : ''}ئەڤرۆ پێداچوونەکا سڤک بکە، پاشی باش بنڤە.`,
    workSoon: (x) => `دەمێ هنارتنا ${x} نێزیک بوویە`,
    workSoonBody: (when) => `${when}. دەمەکێ باشە بۆ تەمامکرنێ.`,
    workTomorrow: (x) => `دوماهی دەمێ ${x} سوبەهی یە`,
    workTomorrowBody: (t) => `${t ? `بەری دەمژمێر ${t} بهنێرە. ` : ''}تەمامکرنا وێ ژ بیر نەکە.`,
    several: (n) => `${n} تشت بۆ بیرئینانێ`,
    newAssessment: (type, c, t) => `هاتە زێدەکرن بۆ ${c}: ${t} (${typeName('kmr', type)})`,
    moved: (c, t) => `دەمێ ${c} ${t} هاتە گوهۆڕین`,
    movedBody: (now, was) => `نوکە ${now} (بەری ${was})`,
    newMaterial: (c) => `کەرەستێن نوی یێن وانێ د ${c} دا بەردەستن`,
  },
};

export const notices = (lang: Lang): Notices => NOTICES[lang] ?? NOTICES.en;

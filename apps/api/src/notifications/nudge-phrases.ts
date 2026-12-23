// What study reminders say, in each language the app speaks. Course, exam and topic titles go in as they were typed.
import { count, type Lang } from '@sc/planner';

export interface Nudges {
  /** Today's plan: how many sessions are left, and the first. */
  planTitle: (n: number) => string;
  planBody: (title: string, minutes: number) => string;
  /** A streak to keep: days in a row, ending yesterday. */
  streakTitle: (days: number) => string;
  streakBody: string;
  /** An exam 4 to 7 days away. */
  examTitle: (title: string, days: number) => string;
  examBody: string;
  /** The next topic not yet studied, and its course. */
  topicTitle: (topic: string) => string;
  topicBody: (course: string) => string;
  /** When there is nothing more particular to say. One a day, in turn. */
  generic: { title: string; body: string }[];
  /** After three or more days away. */
  backTitle: string;
  backBody: string;
  /** In the evening, when the streak would end at midnight. */
  saverTitle: (days: number) => string;
  saverBody: string;
  /** A streak reached 3, 7, 14... days. */
  milestoneTitle: (days: number) => string;
  milestoneBody: string;
  /** The last one after several went unanswered. */
  pauseTitle: string;
  pauseBody: string;
}

const arDays = (n: number) => count('ar', n, { one: 'يوم واحد', two: 'يومان', few: '{n} أيام', many: '{n} يوما', other: '{n} يوم' });
const arMinutes = (n: number) => count('ar', n, { one: 'دقيقة واحدة', two: 'دقيقتان', few: '{n} دقائق', many: '{n} دقيقة', other: '{n} دقيقة' });

const NUDGES: Record<Lang, Nudges> = {
  en: {
    planTitle: (n) => `📚 ${n === 1 ? '1 study session' : `${n} study sessions`} planned today`,
    planBody: (t, m) => `First up: ${t}, ${m} min.`,
    streakTitle: (d) => `🔥 Keep your ${d}-day streak going`,
    streakBody: 'One session today keeps it alive.',
    examTitle: (t, d) => `⏰ ${d} days to ${t}`,
    examBody: 'A short session now makes exam week easier.',
    topicTitle: (t) => `Next up: ${t}`,
    topicBody: (c) => `${c}. Mark it studied when you’re done.`,
    generic: [
      { title: 'Time to study 📖', body: 'Ten minutes is enough to keep going.' },
      { title: 'A little every day adds up', body: 'Open your plan and start with the first session.' },
      { title: 'Your brain is ready 🧠', body: 'A short session now beats a long one tomorrow.' },
    ],
    backTitle: 'We miss you 👋',
    backBody: 'Ten minutes today gets you back on track.',
    saverTitle: (d) => `🔥 Your ${d}-day streak ends at midnight`,
    saverBody: 'One quick session saves it.',
    milestoneTitle: (d) => `🎉 ${d}-day streak!`,
    milestoneBody: 'You’ve studied every day. Keep it up!',
    pauseTitle: 'Study reminders are on pause',
    pauseBody: 'They don’t seem to help right now. Study any time and they’ll start again.',
  },
  ar: {
    planTitle: (n) => `📚 ${count('ar', n, { one: 'جلسة دراسة واحدة', two: 'جلستا دراسة', few: '{n} جلسات دراسة', many: '{n} جلسة دراسة', other: '{n} جلسة دراسة' })} اليوم`,
    planBody: (t, m) => `البداية: ${t}، ${arMinutes(m)}.`,
    streakTitle: (d) => `🔥 ${arDays(d)} من الدراسة المتواصلة، حافظ عليها`,
    streakBody: 'جلسة واحدة اليوم تبقي سلسلتك مستمرة.',
    examTitle: (t, d) => `⏰ ${t} بعد ${arDays(d)}`,
    examBody: 'جلسة قصيرة الآن تجعل أسبوع الامتحان أسهل.',
    topicTitle: (t) => `التالي: ${t}`,
    topicBody: (c) => `${c}. ضع علامة «تمت دراسته» عندما تنتهي منه.`,
    generic: [
      { title: 'حان وقت الدراسة 📖', body: 'عشر دقائق تكفي لتستمر.' },
      { title: 'القليل كل يوم يصنع فرقا كبيرا', body: 'افتح خطتك وابدأ بأول جلسة.' },
      { title: 'عقلك جاهز للتعلم 🧠', body: 'جلسة قصيرة الآن أفضل من جلسة طويلة غدا.' },
    ],
    backTitle: 'اشتقنا إليك 👋',
    backBody: 'عشر دقائق اليوم تعيدك إلى المسار.',
    saverTitle: (d) => `🔥 سلسلتك (${arDays(d)}) تنتهي عند منتصف الليل`,
    saverBody: 'جلسة سريعة واحدة تنقذها.',
    milestoneTitle: (d) => `🎉 ${arDays(d)} متتالية!`,
    milestoneBody: 'أنت تدرس كل يوم. استمر!',
    pauseTitle: 'أوقفنا تذكيرات الدراسة مؤقتا',
    pauseBody: 'يبدو أنها لا تفيدك الآن. ادرس في أي وقت وستعود من جديد.',
  },
  ckb: {
    planTitle: (n) => `📚 ${n} کاتی خوێندن بۆ ئەمڕۆ`,
    planBody: (t, m) => `یەکەمیان: ${t}، ${m} خولەک.`,
    streakTitle: (d) => `🔥 ${d} ڕۆژ لەسەر یەک خوێندووتە، بەردەوام بە`,
    streakBody: 'تەنها یەک کاتی خوێندن ئەمڕۆ زنجیرەکەت دەپارێزێت.',
    examTitle: (t, d) => `⏰ ${d} ڕۆژ ماوە بۆ ${t}`,
    examBody: 'کاتێکی کورتی خوێندن ئێستا هەفتەی ئیمتیحان ئاسانتر دەکات.',
    topicTitle: (t) => `دواتر: ${t}`,
    topicBody: (c) => `${c}. کە خوێندت، نیشانەی بکە.`,
    generic: [
      { title: 'کاتی خوێندنە 📖', body: 'دە خولەک بەسە بۆ بەردەوامبوون.' },
      { title: 'کەمێک هەموو ڕۆژێک زۆر دەبێت', body: 'پلانەکەت بکەرەوە و بە یەکەم کات دەست پێبکە.' },
      { title: 'مێشکت ئامادەی فێربوونە 🧠', body: 'کاتێکی کورت ئێستا باشترە لە کاتێکی درێژ سبەینێ.' },
    ],
    backTitle: 'بیرت دەکەین 👋',
    backBody: 'دە خولەک ئەمڕۆ دەتگەڕێنێتەوە سەر ڕێگا.',
    saverTitle: (d) => `🔥 زنجیرەی ${d} ڕۆژەکەت نیوەشەو کۆتایی دێت`,
    saverBody: 'یەک کاتی خێرای خوێندن ڕزگاری دەکات.',
    milestoneTitle: (d) => `🎉 ${d} ڕۆژ لەسەر یەک!`,
    milestoneBody: 'هەموو ڕۆژێک دەخوێنیت. بەردەوام بە!',
    pauseTitle: 'ئاگادارکردنەوەکانی خوێندن ڕاگیران',
    pauseBody: 'وا دیارە ئێستا سوودیان بۆت نییە. هەر کاتێک بخوێنیت دەگەڕێنەوە.',
  },
  kmr: {
    planTitle: (n) => `📚 ${n} دەمێن خواندنێ بۆ ئەڤرۆ`,
    planBody: (t, m) => `یا ئێکێ: ${t}، ${m} خولەک.`,
    streakTitle: (d) => `🔥 ${d} ڕۆژ ل سەر ئێک تە خواندیە، بەردەوام بە`,
    streakBody: 'تنێ ئێک دەمێ خواندنێ ئەڤرۆ زنجیرا تە دپارێزیت.',
    examTitle: (t, d) => `⏰ ${d} ڕۆژ مایینە بۆ ${t}`,
    examBody: 'دەمەکێ کورت یێ خواندنێ نوکە حەفتیا ئەزموونان ساناهیتر دکەت.',
    topicTitle: (t) => `یا دیڤدا: ${t}`,
    topicBody: (c) => `${c}. دەما تە خواند، نیشان بکە.`,
    generic: [
      { title: 'دەمێ خواندنێ یە 📖', body: 'دە خولەک بەسن بۆ بەردەوامبوونێ.' },
      { title: 'هندەک هەمی ڕۆژان دبیتە گەلەک', body: 'پلانا خۆ ڤەکە و ب دەمێ ئێکێ دەست پێبکە.' },
      { title: 'مێشکێ تە بەرهەڤە بۆ فێربوونێ 🧠', body: 'دەمەکێ کورت نوکە باشترە ژ دەمەکێ درێژ سوبەهی.' },
    ],
    backTitle: 'بیرا مە ل تە یە 👋',
    backBody: 'دە خولەک ئەڤرۆ تە دزڤڕینیتە سەر ڕێکێ.',
    saverTitle: (d) => `🔥 زنجیرا ${d} ڕۆژێن تە نیڤا شەڤێ ب دوماهی دهێت`,
    saverBody: 'ئێک دەمێ خواندنێ یێ لەز دێ وێ ڕزگار کەت.',
    milestoneTitle: (d) => `🎉 ${d} ڕۆژ ل سەر ئێک!`,
    milestoneBody: 'تو هەمی ڕۆژان دخوینی. بەردەوام بە!',
    pauseTitle: 'ئاگەهدارکرنێن خواندنێ هاتنە ڕاوەستاندن',
    pauseBody: 'وەسا دیارە نوکە مفای وان بۆ تە نینە. هەر دەمەکێ تو بخوینی دێ زڤڕن.',
  },
};

export const nudges = (lang: Lang): Nudges => NUDGES[lang] ?? NUDGES.en;

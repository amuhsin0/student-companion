// The daily email: a summary of the notifications a person has not read, in their app language. Titles and bodies the
// app or course staff wrote are put in as they are (escaped), each marked dir="auto" so English inside Arabic or Kurdish
// lines up the right way.
import { count, isLang, type Lang } from '@sc/planner';
import { dirOf } from '../common/lang.js';

export interface DigestItem {
  title: string;
  body: string | null;
  link: string | null;
}

export interface DigestInput {
  lang: string | null;
  name: string | null;
  items: DigestItem[];
  /** How many there are in all; items holds the newest of them. */
  total: number;
}

export interface DigestLinks {
  /** The web app, such as https://studentcompanion-app.vercel.app. */
  web: string;
  /** The page that turns these emails off. */
  stop: string;
}

interface Words {
  subject: (n: number) => string;
  hello: (name: string | null) => string;
  intro: string;
  more: (n: number) => string;
  open: string;
  why: string;
  stop: string;
  settings: string;
}

const WORDS: Record<Lang, Words> = {
  en: {
    subject: (n) => `${n} new notification${n === 1 ? '' : 's'} in ZANORA`,
    hello: (name) => (name ? `Hi ${name},` : 'Hi,'),
    intro: 'Here’s what you haven’t read yet in ZANORA.',
    more: (n) => `…and ${n} more`,
    open: 'Open ZANORA',
    why: 'You get this email at most once a day, when you have notifications you haven’t read.',
    stop: 'Stop these emails',
    settings: 'You can also turn them off in Settings.',
  },
  ar: {
    subject: (n) =>
      count('ar', n, { one: 'إشعار جديد في ZANORA', two: 'إشعاران جديدان في ZANORA', few: '{n} إشعارات جديدة في ZANORA', many: '{n} إشعارًا جديدًا في ZANORA', other: '{n} إشعار جديد في ZANORA' }),
    hello: (name) => (name ? `مرحبًا ${name}،` : 'مرحبًا،'),
    intro: 'إليك ما لم تقرأه بعد في ZANORA.',
    more: (n) => count('ar', n, { one: 'وإشعار آخر', two: 'وإشعاران آخران', few: 'و{n} إشعارات أخرى', many: 'و{n} إشعارًا آخر', other: 'و{n} إشعار آخر' }),
    open: 'افتح ZANORA',
    why: 'تصلك هذه الرسالة مرة واحدة في اليوم على الأكثر، عندما تكون لديك إشعارات لم تقرأها.',
    stop: 'إيقاف هذه الرسائل',
    settings: 'يمكنك أيضًا إيقافها من الإعدادات.',
  },
  ckb: {
    subject: (n) => `${n} ئاگادارکردنەوەی نوێ لە ZANORA`,
    hello: (name) => (name ? `سڵاو ${name}،` : 'سڵاو،'),
    intro: 'ئەمانە ئەو شتانەن کە هێشتا لە ZANORA نەتخوێندوونەتەوە.',
    more: (n) => `و ${n}ی تر`,
    open: 'کردنەوەی ZANORA',
    why: 'ئەم ئیمەیڵە ڕۆژی جارێک زیاتر بۆت نایەت، ئەویش کاتێک ئاگادارکردنەوەی نەخوێندراوەت هەبێت.',
    stop: 'ڕاگرتنی ئەم ئیمەیڵانە',
    settings: 'دەتوانیت لە ڕێکخستنەکانیشەوە بیانکوژێنیتەوە.',
  },
  kmr: {
    subject: (n) => `${n} ئاگەهداریێن نوی ل ZANORA`,
    hello: (name) => (name ? `سلاڤ ${name}،` : 'سلاڤ،'),
    intro: 'ئەڤە ئەون یێن تە هێشتا ل ZANORA نەخواندین.',
    more: (n) => `و ${n} یێن دی`,
    open: 'ڤەکرنا ZANORA',
    why: 'ئەڤ ئیمەیلە ڕۆژێ ژ جارەکێ پتر بۆ تە نائێت، ئەو ژی دەمێ ئاگەهداریێن نەخواندی هەبن.',
    stop: 'ڕاوەستاندنا ڤان ئیمەیلان',
    settings: 'دشێی ژ ڕێکخستنان ژی ناچالاک بکەی.',
  },
};

const HTML_LANG: Record<Lang, string> = { en: 'en', ar: 'ar', ckb: 'ckb', kmr: 'kmr-Arab' };

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Where a notification leads, on the web app. Only paths of the app itself; anything else opens the notifications page. */
export function itemUrl(web: string, link: string | null) {
  return link && link.startsWith('/') && !link.startsWith('//') ? `${web}${link}` : `${web}/notifications`;
}

export function digestMail(d: DigestInput, links: DigestLinks) {
  const lang: Lang = isLang(d.lang) ? d.lang : 'en';
  const w = WORDS[lang];
  const rtl = lang !== 'en';
  const rest = Math.max(0, d.total - d.items.length);
  const name = d.name?.trim().split(/\s+/)[0] || null;
  const subject = w.subject(d.total);
  const inbox = `${links.web}/notifications`;

  const text = [
    w.hello(name),
    '',
    w.intro,
    '',
    ...d.items.flatMap((i) => [`• ${i.title}`, ...(i.body ? [`  ${i.body}`] : []), `  ${itemUrl(links.web, i.link)}`, '']),
    ...(rest ? [w.more(rest), ''] : []),
    `${w.open}: ${inbox}`,
    '',
    '—',
    w.why,
    `${w.stop}: ${links.stop}`,
    w.settings,
  ].join('\n');

  const font = rtl ? "Tahoma,'Noto Sans Arabic','Segoe UI',Arial,sans-serif" : "-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
  const align = rtl ? 'right' : 'left';
  const items = d.items
    .map(
      (i) => `
        <tr><td style="padding:12px 0;border-top:1px solid #e5e7eb;text-align:${align}">
          <a href="${escape(itemUrl(links.web, i.link))}" dir="${dirOf(i.title)}" style="color:#111827;font-weight:600;font-size:15px;text-decoration:none">${escape(i.title)}</a>
          ${i.body ? `<div dir="${dirOf(i.body)}" style="color:#4b5563;font-size:14px;margin-top:4px;line-height:1.5">${escape(i.body)}</div>` : ''}
        </td></tr>`,
    )
    .join('');
  const html = `<!DOCTYPE html>
<html lang="${HTML_LANG[lang]}" dir="${rtl ? 'rtl' : 'ltr'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:${font}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:24px" dir="${rtl ? 'rtl' : 'ltr'}">
        <tr><td style="text-align:${align};padding-bottom:16px">
          <span dir="ltr" style="font-size:20px;font-weight:800;letter-spacing:1px;color:#2563eb">ZANORA</span>
        </td></tr>
        <tr><td style="text-align:${align};color:#111827;font-size:15px;line-height:1.6;padding-bottom:12px">
          ${escape(w.hello(name))}<br>${escape(w.intro)}
        </td></tr>
        ${items}
        ${rest ? `<tr><td style="padding:12px 0;border-top:1px solid #e5e7eb;color:#4b5563;font-size:14px;text-align:${align}">${escape(w.more(rest))}</td></tr>` : ''}
        <tr><td style="padding-top:20px;text-align:${align}">
          <a href="${escape(inbox)}" style="display:inline-block;background:#2563eb;color:#ffffff;font-weight:600;font-size:15px;text-decoration:none;padding:10px 18px;border-radius:8px">${escape(w.open)}</a>
        </td></tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px" dir="${rtl ? 'rtl' : 'ltr'}">
        <tr><td style="padding:16px 8px;color:#6b7280;font-size:12px;line-height:1.6;text-align:${align}">
          ${escape(w.why)}<br>
          <a href="${escape(links.stop)}" style="color:#6b7280;text-decoration:underline">${escape(w.stop)}</a> · ${escape(w.settings)}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

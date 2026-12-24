'use client';

import { useEffect, useState } from 'react';
import { reportProblem } from '@/lib/report';

/** The same words as errorPage in lib/i18n/messages. The app's own texts and styles may be what broke, so nothing is loaded here. */
const TEXT = {
  en: ['Something went wrong on this screen', 'Your work is saved. Try again, and if it keeps happening, reload the page.', 'Reload'],
  ar: ['حدث خطأ في هذه الشاشة', 'عملك محفوظ. حاول مجددًا، وإذا تكرر ذلك فأعد تحميل الصفحة.', 'إعادة التحميل'],
  ckb: ['لەم شاشەیەدا هەڵەیەک ڕوویدا', 'کارەکەت پاشەکەوت کراوە. دووبارە هەوڵ بدەرەوە، و ئەگەر بەردەوام بوو، پەڕەکە نوێ بکەرەوە.', 'نوێکردنەوە'],
  kmr: ['د ڤێ شاشێ دا خەلەتیەک چێبوو', 'کارێ تە پاشەکەفت بوویە. جارەکا دی هەول بدە، و ئەگەر بەردەوام بوو، لاپەڕی نوی بکە.', 'نویکرن'],
} as const;
type Lang = keyof typeof TEXT;

/** Shown when the whole app breaks, not just one screen (app/error.tsx): this replaces the page, so it brings its own. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const [lang, setLang] = useState<Lang>('en');
  useEffect(() => {
    const chosen = /(?:^|; )zanora-lang=(\w+)/.exec(document.cookie)?.[1];
    if (chosen && chosen in TEXT) setLang(chosen as Lang);
    console.error(error);
    if (process.env.NODE_ENV === 'production') reportProblem(error);
  }, [error]);
  const [title, body, reload] = TEXT[lang];
  return (
    <html lang={lang === 'kmr' ? 'kmr-Arab' : lang} dir={lang === 'en' ? 'ltr' : 'rtl'}>
      <body style={{ margin: 0, minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24, boxSizing: 'border-box', textAlign: 'center', background: '#f5f7fc', color: '#111827', fontFamily: "system-ui, 'Segoe UI', Tahoma, sans-serif" }}>
        <main style={{ maxWidth: 420 }}>
          <h1 style={{ fontSize: 24, margin: 0 }}>{title}</h1>
          <p style={{ fontSize: 15, lineHeight: 1.6, color: '#4b5563' }}>{body}</p>
          <button type="button" onClick={() => window.location.reload()} style={{ font: 'inherit', fontWeight: 600, padding: '12px 24px', border: 0, borderRadius: 12, background: '#2f5bea', color: '#fff', cursor: 'pointer' }}>{reload}</button>
        </main>
      </body>
    </html>
  );
}

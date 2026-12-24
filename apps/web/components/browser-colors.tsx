'use client';

import { SunMoon, X } from '@/components/icons';
import { useEffect, useState } from 'react';
import { useI18n } from './i18n-provider';

const HIDDEN_KEY = 'zanora-colors-note';
const AGAIN_MS = 14 * 86_400_000;
/** One white dot. */
const WHITE = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMSIgaGVpZ2h0PSIxIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxyZWN0IHdpZHRoPSIxIiBoZWlnaHQ9IjEiIGZpbGw9IndoaXRlIi8+PC9zdmc+';

/**
 * Whether Samsung Internet is repainting the page. It darkens every website while the phone is in dark mode, after the page is
 * drawn, so the page's own styles still read as they were written. The same change is made to a drawing (SVG) put on a canvas,
 * and there it can be seen: white is no longer white.
 */
function repainted(): Promise<boolean> {
  if (!/samsung/i.test(navigator.userAgent)) return Promise.resolve(false);
  return new Promise((done) => {
    const dot = new Image();
    dot.onerror = () => done(false);
    dot.onload = () => {
      try {
        const canvas = document.createElement('canvas').getContext('2d')!;
        canvas.drawImage(dot, 0, 0);
        const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
        done((r! & g! & b!) < 250);
      } catch {
        done(false);
      }
    };
    dot.src = WHITE;
  });
}

/** Says, in Samsung Internet only, why the app's colours look wrong and how to get the real ones: a website cannot do it itself. */
export function BrowserColors() {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let gone = false;
    try {
      if (Date.now() - Number(localStorage.getItem(HIDDEN_KEY) ?? 0) < AGAIN_MS) return;
    } catch { /* Not kept on this device: shown each time. */ }
    void repainted().then((yes) => { if (yes && !gone) setShown(true); });
    return () => { gone = true; };
  }, []);
  if (!shown) return null;
  const hide = () => {
    setShown(false);
    try { localStorage.setItem(HIDDEN_KEY, String(Date.now())); } catch { /* Shown again next time. */ }
  };
  return (
    <aside className="card fade-in mb-4 flex items-start gap-3 p-4">
      <span aria-hidden className="tone-sun on-tone grid size-11 shrink-0 place-items-center rounded-[14px]"><SunMoon size={25} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-ink">{t.browserColors.title}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted">{t.browserColors.how}</p>
      </div>
      <button type="button" onClick={hide} aria-label={t.common.close} className="-me-1 -mt-1 grid size-9 shrink-0 place-items-center rounded-xl text-muted hover:bg-bg-subtle hover:text-ink"><X size={19} aria-hidden /></button>
    </aside>
  );
}

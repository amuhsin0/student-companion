'use client';

import { BellRing, Check, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { pushState, turnPushOn } from '@/lib/push';
import { useI18n } from './i18n-provider';

const KEY = 'sc:reminder-prompt';
/** After "Not now", ask again two weeks later. */
const AGAIN_MS = 14 * 86_400_000;

/** Running as the installed app (the Android app, or added to the home screen), not in a browser tab. */
export function installedApp() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    document.referrer.startsWith('android-app://') ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

/**
 * Asks once to turn on notifications on this device, where they can be turned on and are not yet. In the installed app
 * they are then the app's own notifications. "Not now" hides it for two weeks.
 */
export function ReminderPrompt({ className = '' }: { className?: string }) {
  const { t, err } = useI18n();
  const ts = t.study;
  const [show, setShow] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [app, setApp] = useState(false);

  useEffect(() => {
    const later = Number(localStorage.getItem(KEY) ?? 0);
    if (Date.now() - later < AGAIN_MS) return;
    setApp(installedApp());
    pushState().then((s) => setShow(s === 'off')).catch(() => {});
  }, []);

  if (!show) return null;
  const later = () => {
    localStorage.setItem(KEY, String(Date.now()));
    setShow(false);
  };

  return (
    <section className={`card fade-in relative flex flex-wrap items-center gap-4 overflow-hidden p-5 ${className}`} aria-labelledby="reminder-prompt">
      <span aria-hidden className="tone-amber grid size-12 shrink-0 place-items-center rounded-2xl text-white shadow-md"><BellRing size={22} /></span>
      <div className="min-w-0 flex-[1_1_16rem]">
        <h2 id="reminder-prompt" className="text-md font-bold text-ink">{ts.promptTitle}</h2>
        <p className="mt-0.5 text-sm text-muted">{done ? ts.promptDone : ts.promptBody}</p>
        {!done && app && <p className="mt-1 text-xs text-muted">{ts.promptAppBody}</p>}
        {error && <p role="alert" className="mt-1 text-xs text-error">{error}</p>}
      </div>
      {done ? (
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-success" role="status"><Check size={16} aria-hidden />{ts.promptDone}</span>
      ) : (
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button" disabled={busy} className="btn-primary"
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const s = await turnPushOn();
                if (s === 'on') {
                  setDone(true);
                  setTimeout(() => setShow(false), 4000);
                } else if (s === 'blocked') {
                  setError(t.notifications.prefs.device.blocked);
                } else {
                  later();
                }
              } catch (e) {
                setError(err(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <BellRing size={15} aria-hidden />{ts.promptOn}
          </button>
          <button type="button" onClick={later} className="btn-ghost">{ts.promptLater}</button>
          <button type="button" aria-label={t.common.close} onClick={later} className="grid size-9 place-items-center rounded-xl text-muted hover:bg-bg-subtle hover:text-ink sm:hidden"><X size={16} aria-hidden /></button>
        </div>
      )}
    </section>
  );
}

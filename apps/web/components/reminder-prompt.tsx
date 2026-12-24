'use client';

import { BellRing, Check, X } from '@/components/icons';
import { useEffect, useState } from 'react';
import { appPush } from '@/lib/alarm';
import { usePush } from '@/lib/use-push';
import { useI18n } from './i18n-provider';

/** The app with notifications of its own asks anew, whatever was said to the browser's. */
const key = () => (appPush() ? 'sc:reminder-prompt-app' : 'sc:reminder-prompt');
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
  const { t } = useI18n();
  const ts = t.study;
  const tp = t.notifications.prefs;
  const { state, busy, error, turnOn } = usePush();
  const [hidden, setHidden] = useState(true);
  const [app, setApp] = useState(false);
  // Shown once there is something to turn on, and then until that is done or put off.
  const [show, setShow] = useState(false);
  const done = show && state === 'on';

  useEffect(() => {
    setHidden(Date.now() - Number(localStorage.getItem(key()) ?? 0) < AGAIN_MS);
    setApp(installedApp());
  }, []);
  useEffect(() => {
    if (state === 'off' || state === 'app-blocked') setShow(true);
  }, [state]);
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setHidden(true), 4000);
    return () => clearTimeout(id);
  }, [done]);

  if (!show || hidden) return null;
  const later = () => {
    localStorage.setItem(key(), String(Date.now()));
    setHidden(true);
  };
  const about = done ? ts.promptDone : state === 'asking' || state === 'app-blocked' || state === 'blocked' ? tp.device[state] : ts.promptBody;

  return (
    <section className={`card fade-in relative flex flex-wrap items-center gap-4 overflow-hidden p-5 ${className}`} aria-labelledby="reminder-prompt">
      <span aria-hidden className="tone-sun on-tone tone-shadow grid size-12 shrink-0 place-items-center rounded-2xl"><BellRing size={25} /></span>
      <div className="min-w-0 flex-[1_1_16rem]">
        <h2 id="reminder-prompt" className="text-md font-bold text-ink">{ts.promptTitle}</h2>
        <p className="mt-0.5 text-sm text-muted">{about}</p>
        {state === 'off' && app && <p className="mt-1 text-xs text-muted">{ts.promptAppBody}</p>}
        {error && <p role="alert" className="mt-1 text-xs text-error">{error}</p>}
      </div>
      {done ? (
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-success" role="status"><Check size={19} aria-hidden />{ts.promptDone}</span>
      ) : (
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button" disabled={busy} className="btn-primary"
            onClick={() => void turnOn()}
          >
            <BellRing size={18} aria-hidden />{state === 'app-blocked' ? tp.deviceSettings : state === 'asking' ? tp.deviceAgain : ts.promptOn}
          </button>
          <button type="button" onClick={later} className="btn-ghost">{ts.promptLater}</button>
          <button type="button" aria-label={t.common.close} onClick={later} className="grid size-9 place-items-center rounded-xl text-muted hover:bg-bg-subtle hover:text-ink sm:hidden"><X size={19} aria-hidden /></button>
        </div>
      )}
    </section>
  );
}

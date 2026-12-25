'use client';

// Working without the internet, for the signed-in person:
// - A little sky beside the logo says when the app is offline, and how many changes and files wait to upload
//   (components/net-sign.tsx). A change the server refused is named here, with why, until it is put away.
// - Changes and files made offline are sent when the app opens, when the connection comes back, and every minute while any
//   wait.
// - While online, the app's pages and the code they need are kept on the device (by public/sw.js) after each new version
//   and once a day, and what the screens show is read every few hours (lib/read-ahead.ts), so all of it opens offline.
import { CloudAlert, X } from '@/components/icons';
import { useEffect, useRef } from 'react';
import type { SessionUser } from '@/lib/auth';
import { dismissChange, loadChanges, onChangeAdded, unfinishedChanges, useChanges } from '@/lib/changes';
import { currentUniversity } from '@/lib/me';
import { isOffline, onBackOnline, probe, useOffline } from '@/lib/network';
import { keptNames, loadWaiting, onWaitingAdded, waitingFor } from '@/lib/offline-store';
import { flush } from '@/lib/outbox';
import { readAhead } from '@/lib/read-ahead';
import { keepPages, watched } from '@/lib/worker';
import { useI18n } from './i18n-provider';

const WARM_KEY = 'zanora-warm';
const HOUR = 3_600_000;

/** This version of the app: the name of its first script, which changes with every new version. */
const version = () => document.querySelector('script[src*="/_next/static/"]')?.getAttribute('src') ?? '';

async function warmUp() {
  // Nothing read now would be kept: next time.
  if (!(await watched())) return;
  let last: { version?: string; pages?: number; data?: number } = {};
  try {
    last = JSON.parse(localStorage.getItem(WARM_KEY) ?? '{}') as typeof last;
  } catch { /* Start afresh. */ }
  const save = () => {
    try { localStorage.setItem(WARM_KEY, JSON.stringify(last)); } catch { /* Done again next time. */ }
  };
  const now = Date.now();
  const updated = last.version !== version();
  if (updated || now - (last.pages ?? 0) > 24 * HOUR) {
    void keepPages();
    last.version = version();
    last.pages = now;
    save();
  }
  if (!updated && now - (last.data ?? 0) < 6 * HOUR) return;
  last.data = now;
  save();
  const uni = await currentUniversity();
  if (uni) await readAhead(uni, false);
  // A new version may have a new reader for the PDFs on this device.
  if (updated && (await keptNames()).size) (await import('./reader')).prepareReader();
}

export function OfflineSupport({ user }: { user: SessionUser }) {
  const { t, fill, err } = useI18n();
  const offline = useOffline();
  const changes = useChanges(user.id);

  // Sending what waits: soon after the app opens, when the connection comes back, when something starts waiting (the
  // connection may only have seemed lost), and every minute while any wait.
  const timer = useRef(0);
  useEffect(() => {
    let force = false;
    const soon = (ms: number, now = false) => {
      force ||= now;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        if (isOffline()) return probe();
        void flush(user.id, force);
        force = false;
      }, ms);
    };
    void Promise.all([loadWaiting(), loadChanges()]).then(() => soon(3000, true));
    const stopOnline = onBackOnline(() => soon(500, true));
    const stopAdded = onWaitingAdded(() => soon(2000));
    const stopChanges = onChangeAdded(() => soon(600, true));
    const every = window.setInterval(() => {
      if (unfinishedChanges(user.id).length || waitingFor(user.id).some((w) => !w.error)) soon(0);
    }, 60_000);
    return () => {
      window.clearTimeout(timer.current);
      window.clearInterval(every);
      stopOnline();
      stopAdded();
      stopChanges();
    };
  }, [user.id]);

  // The server out of reach while the phone has a connection: asked again every 20 seconds and when the app is opened again,
  // so the app knows when it is back.
  useEffect(() => {
    if (!offline) return;
    const id = window.setInterval(probe, 20_000);
    const seen = () => { if (document.visibilityState === 'visible') probe(); };
    document.addEventListener('visibilitychange', seen);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [offline]);

  // Keeping the app ready for offline, once it has settled.
  useEffect(() => {
    if (offline) return;
    const id = window.setTimeout(() => void warmUp().catch(() => {}), 8000);
    return () => window.clearTimeout(id);
  }, [offline]);

  const refused = changes.refused.slice(0, 3);
  if (!refused.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[4.6rem] z-30 flex flex-col items-center gap-2 px-4 md:bottom-5 md:top-auto">
      {refused.map((c) => {
        const reason = err({ body: c.refused?.body });
        return (
          <div key={c.n} role="alert" className="glass-panel fade-in pointer-events-auto flex w-full max-w-md items-start gap-2.5 rounded-2xl py-2 pe-2 ps-3.5 text-xs font-medium text-ink shadow-[var(--shadow-md)]">
            <CloudAlert size={18} aria-hidden className="mt-1.5 shrink-0 text-error" />
            <p className="min-w-0 flex-1 break-words py-1">{c.label ? fill(t.offline.changeRefused, { name: c.label, reason }) : fill(t.offline.changeRefusedPlain, { reason })}</p>
            <button type="button" onClick={() => void dismissChange(c.n)} aria-label={t.common.close} className="grid size-7 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-bg-subtle hover:text-ink">
              <X size={17} aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}

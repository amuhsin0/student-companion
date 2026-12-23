'use client';

// Working without the internet, for the signed-in person:
// - A pill at the top says when the app is offline (showing what this device saved), and how many files wait to upload.
// - Files added offline are sent when the app opens, when the connection comes back, and every minute while any wait.
// - While online, the app's pages and the code they need are kept on the device (by public/sw.js) after each new version
//   and once a day, and every course's details and file lists are read every few hours, so all of it opens offline.
import { CloudOff, CloudUpload } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { API_URL, type SessionUser } from '@/lib/auth';
import { coursesApi } from '@/lib/courses';
import { filesApi } from '@/lib/files';
import { currentUniversity } from '@/lib/me';
import { isOffline, onBackOnline, setOffline, useOffline } from '@/lib/network';
import { loadWaiting, onWaitingAdded, useWaiting, waitingFor } from '@/lib/offline-store';
import { flush } from '@/lib/outbox';
import { documentsApi } from '@/lib/tutor';
import { useI18n } from './i18n-provider';

/** The pages kept for opening offline. */
const PAGES = ['/dashboard', '/planner', '/courses', '/library', '/progress', '/notifications', '/settings'];
const WARM_KEY = 'zanora-warm';
const HOUR = 3_600_000;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** This version of the app: the name of its first script, which changes with every new version. */
const version = () => document.querySelector('script[src*="/_next/static/"]')?.getAttribute('src') ?? '';

async function warmUp() {
  let last: { version?: string; pages?: number; data?: number } = {};
  try {
    last = JSON.parse(localStorage.getItem(WARM_KEY) ?? '{}') as typeof last;
  } catch { /* Start afresh. */ }
  const save = () => {
    try { localStorage.setItem(WARM_KEY, JSON.stringify(last)); } catch { /* Done again next time. */ }
  };
  const now = Date.now();
  if (last.version !== version() || now - (last.pages ?? 0) > 24 * HOUR) {
    const sw = (await navigator.serviceWorker?.getRegistration('/').catch(() => undefined))?.active;
    if (sw) {
      sw.postMessage({ type: 'warm', pages: PAGES });
      last.version = version();
      last.pages = now;
      save();
    }
  }
  if (now - (last.data ?? 0) < 6 * HOUR) return;
  last.data = now;
  save();
  // Every course's details, folders and file lists, a few requests at a time (the server limits how fast one person asks).
  const uni = await currentUniversity();
  if (!uni) return;
  const courses = coursesApi(uni);
  const docs = documentsApi(uni);
  const files = filesApi(uni);
  const list = await courses.list().catch(() => []);
  for (const c of list.slice(0, 20)) {
    if (isOffline()) return;
    await Promise.allSettled([courses.get(c.id), courses.folders(c.id), docs.list(c.id), files.list({ courseId: c.id })]);
    await pause(700);
  }
}

export function OfflineSupport({ user }: { user: SessionUser }) {
  const { t, plural } = useI18n();
  const offline = useOffline();
  const { list, sending } = useWaiting(user.id);
  const timer = useRef(0);

  // Sending what waits: soon after the app opens, when the connection comes back, when a file starts waiting (the connection
  // may only have seemed lost), and every minute while any wait.
  useEffect(() => {
    const soon = (ms: number) => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        if (navigator.onLine !== false) void flush(user.id);
      }, ms);
    };
    void loadWaiting().then(() => soon(3000));
    const stopOnline = onBackOnline(() => soon(500));
    const stopAdded = onWaitingAdded(() => soon(2000));
    const every = window.setInterval(() => {
      if (waitingFor(user.id).some((w) => !w.error)) soon(0);
    }, 60_000);
    return () => {
      window.clearTimeout(timer.current);
      window.clearInterval(every);
      stopOnline();
      stopAdded();
    };
  }, [user.id]);

  // The server out of reach while the phone has a connection: asked again every 30 seconds, so the app knows when it is back.
  useEffect(() => {
    if (!offline) return;
    const id = window.setInterval(() => {
      if (navigator.onLine === false) return;
      void fetch(`${API_URL}/health`, { cache: 'no-store' }).then((r) => { if (r.ok) setOffline(false); }, () => {});
    }, 30_000);
    return () => window.clearInterval(id);
  }, [offline]);

  // Keeping the app ready for offline, once it has settled.
  useEffect(() => {
    if (offline) return;
    const id = window.setTimeout(() => void warmUp().catch(() => {}), 8000);
    return () => window.clearTimeout(id);
  }, [offline]);

  const pending = list.filter((w) => !w.error).length;
  const going = Object.keys(sending).length > 0;
  if (!offline && !pending) return null;
  const text = offline
    ? pending ? `${t.offline.pill} · ${plural(t.offline.waiting, pending)}` : t.offline.pill
    : going ? t.offline.uploading : plural(t.offline.waiting, pending);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[4.6rem] z-30 flex justify-center px-4 md:bottom-5 md:top-auto">
      <p role="status" className="glass-panel fade-in pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold text-ink shadow-[var(--shadow-md)]">
        {offline
          ? <CloudOff size={15} aria-hidden className="shrink-0 text-muted" />
          : <CloudUpload size={15} aria-hidden className={`shrink-0 text-blue ${going ? 'motion-safe:animate-pulse' : ''}`} />}
        <span className="truncate">{text}</span>
      </p>
    </div>
  );
}

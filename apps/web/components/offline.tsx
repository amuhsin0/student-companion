'use client';

// Working without the internet, for the signed-in person:
// - A pill at the top says when the app is offline (showing what this device saved), and how many changes and files wait to
//   upload. A change the server refused is named under it, with why, until it is put away.
// - Changes and files made offline are sent when the app opens, when the connection comes back, and every minute while any
//   wait.
// - While online, the app's pages and the code they need are kept on the device (by public/sw.js) after each new version
//   and once a day, and the plan, the library and every course's details and file lists are read every few hours, so all
//   of it opens offline.
import { CloudAlert, CloudOff, CloudUpload, X } from '@/components/icons';
import { useEffect, useRef } from 'react';
import { api, API_URL, type SessionUser } from '@/lib/auth';
import { dismissChange, loadChanges, onChangeAdded, unfinishedChanges, useChanges } from '@/lib/changes';
import { widePlan } from '@/lib/changes-view';
import { coursesApi } from '@/lib/courses';
import { filesApi } from '@/lib/files';
import { libraryApi } from '@/lib/library';
import { currentUniversity } from '@/lib/me';
import { isOffline, onBackOnline, setOffline, useOffline } from '@/lib/network';
import { loadWaiting, onWaitingAdded, useWaiting, waitingFor } from '@/lib/offline-store';
import { notificationsApi } from '@/lib/notifications';
import { flush } from '@/lib/outbox';
import { plannerApi } from '@/lib/planner';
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
  const updated = last.version !== version();
  if (updated || now - (last.pages ?? 0) > 24 * HOUR) {
    const sw = (await navigator.serviceWorker?.getRegistration('/').catch(() => undefined))?.active;
    if (sw) {
      sw.postMessage({ type: 'warm', pages: PAGES });
      last.version = version();
      last.pages = now;
      save();
    }
  }
  if (!updated && now - (last.data ?? 0) < 6 * HOUR) return;
  last.data = now;
  save();
  // A few requests at a time (the server limits how fast one person asks).
  const uni = await currentUniversity();
  if (!uni) return;
  // Seven weeks of the plan, and what it is made from.
  const planner = plannerApi(uni);
  await Promise.allSettled([api(widePlan(new Date()), { universityId: uni }), planner.courses(), planner.assessments(), planner.fixedEvents()]);
  await pause(700);
  // The library, with the newest notes and quizzes whole.
  const library = libraryApi(uni);
  await Promise.allSettled([library.summary(), library.cards(), library.mistakes(false), library.mistakes(true), notificationsApi(uni).list({ limit: 30 })]);
  const [notes, quizzes] = await Promise.all([library.notes().catch(() => []), library.quizzes().catch(() => [])]);
  const whole = [...notes.slice(0, 30).map((n) => () => library.note(n.id)), ...quizzes.slice(0, 20).map((q) => () => library.quiz(q.id))];
  for (let i = 0; i < whole.length; i += 4) {
    if (isOffline()) return;
    await Promise.allSettled(whole.slice(i, i + 4).map((read) => read()));
    await pause(700);
  }
  // Every course's details, links, folders and file lists.
  const courses = coursesApi(uni);
  const docs = documentsApi(uni);
  const files = filesApi(uni);
  const list = await courses.list().catch(() => []);
  for (const c of list.slice(0, 20)) {
    if (isOffline()) return;
    await Promise.allSettled([courses.get(c.id), courses.links(c.id), courses.folders(c.id), docs.list(c.id), files.list({ courseId: c.id })]);
    await pause(700);
  }
}

/** Asks the server whether it is back. What waits is then sent (onBackOnline). */
const probe = () => {
  if (navigator.onLine !== false) void fetch(`${API_URL}/health`, { cache: 'no-store' }).then((r) => { if (r.ok) setOffline(false); }, () => {});
};

export function OfflineSupport({ user }: { user: SessionUser }) {
  const { t, plural, fill, err } = useI18n();
  const offline = useOffline();
  const { list, sending } = useWaiting(user.id);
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

  // The server out of reach while the phone has a connection: asked again every 30 seconds, so the app knows when it is back.
  useEffect(() => {
    if (!offline) return;
    const id = window.setInterval(probe, 30_000);
    return () => window.clearInterval(id);
  }, [offline]);

  // Keeping the app ready for offline, once it has settled.
  useEffect(() => {
    if (offline) return;
    const id = window.setTimeout(() => void warmUp().catch(() => {}), 8000);
    return () => window.clearTimeout(id);
  }, [offline]);

  const files = list.filter((w) => !w.error).length;
  const pending = files + changes.waiting;
  const going = Object.keys(sending).length > 0;
  const refused = changes.refused.slice(0, 3);
  if (!offline && !pending && !refused.length) return null;
  const waits = plural(changes.waiting ? t.offline.changes : t.offline.waiting, pending);
  const text = offline
    ? pending ? `${t.offline.off}${t.common.dot}${waits}` : t.offline.pill
    : changes.sending ? t.offline.savingChanges : going ? t.offline.uploading : waits;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[4.6rem] z-30 flex flex-col items-center gap-2 px-4 md:bottom-5 md:top-auto">
      {(offline || pending > 0) && (
        <p role="status" data-offline-note className="glass-panel fade-in pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold text-ink shadow-[var(--shadow-md)]">
          {offline
            ? <CloudOff size={18} aria-hidden className="shrink-0 text-muted" />
            : <CloudUpload size={18} aria-hidden className={`shrink-0 text-blue ${going || changes.sending ? 'motion-safe:animate-pulse' : ''}`} />}
          <span className="truncate">{text}</span>
        </p>
      )}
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

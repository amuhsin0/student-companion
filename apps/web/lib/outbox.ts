'use client';

// Files added without the internet wait on this device (lib/offline-store.ts) and are sent from here once the server can be
// reached: when the app opens, when the connection comes back, and every minute while any wait (components/offline.tsx).
// One at a time, oldest first. A file the server refuses (too large, no room left, the course gone) keeps the reason, for the
// person to see; one the server could not take just then is tried again later, less and less often.
import { flushChanges } from './changes';
import { coursesApi } from './courses';
import { filesApi, rememberFile, type StudyFile } from './files';
import { isOfflineError } from './network';
import {
  keepFile, keepKey, loadWaiting, removeWaiting, setSending, updateWaiting, waitingBlob, waitingFor, type Waiting,
} from './offline-store';
import { pendingIn, realId } from './pending-ids';
import { documentsApi, type CourseDocument } from './tutor';

type Made = StudyFile | CourseDocument;
const sentListeners = new Set<(w: Waiting, made: Made) => void>();
/** Calls fn with each file sent: what waited, and what the server made of it. Returns a function that stops it. */
export function onSent(fn: (w: Waiting, made: Made) => void) {
  sentListeners.add(fn);
  return () => void sentListeners.delete(fn);
}

// The server's own trouble (down, busy): when to try a file again, and how many times it failed.
const retryAt = new Map<string, number>();
const fails = new Map<string, number>();

const statusOf = (e: unknown) => (e as { status?: number } | null)?.status;

async function sendOne(waiting: Waiting, blob: Blob, progress: (share: number) => void): Promise<Made> {
  // Into a folder or note made offline: by the id the server gave it.
  const w = { ...waiting, folderId: waiting.folderId && realId(waiting.folderId), noteId: waiting.noteId && realId(waiting.noteId) };
  if (w.kind === 'doc') {
    const d = await documentsApi(w.uni).upload(w.courseId ?? '', new File([blob], w.filename, { type: w.mime }), w.title, progress, { queue: false });
    // Into its folder, if that is still there.
    const folderId = w.folderId ? await coursesApi(w.uni).placeDocument(d.id, w.folderId).then(() => w.folderId, () => null) : null;
    void keepFile(keepKey('doc', d.id), blob);
    return { ...d, folderId };
  }
  const files = filesApi(w.uni);
  const meta = {
    kind: w.kind, title: w.title, filename: w.filename, durationSec: w.durationSec, thumb: w.thumb,
    ...(w.noteId ? { noteId: w.noteId } : { courseId: w.courseId, folderId: w.folderId }),
  };
  let f: StudyFile;
  try {
    f = await files.send(meta, blob, progress, { queue: false });
  } catch (e) {
    // Its folder was deleted meanwhile: it goes on the course, in no folder.
    const status = statusOf(e);
    if (!w.folderId || w.noteId || (status !== 400 && status !== 404)) throw e;
    f = await files.send({ ...meta, folderId: null }, blob, progress, { queue: false });
  }
  rememberFile(f.id, blob);
  return f;
}

let running: Promise<void> | null = null;

/**
 * Sends the person's waiting changes, then the files (one can be in a folder or note made offline). `force`: also changes
 * put off because the server was in trouble.
 */
export async function flush(user: string, force = false): Promise<void> {
  await flushChanges(user, force);
  await sendFiles(user);
}

/** Sends the person's waiting files. Several calls at once share one run; another tab already sending is left to it. */
function sendFiles(user: string): Promise<void> {
  running ??= (async () => {
    const go = async () => {
      await loadWaiting();
      for (const w of waitingFor(user)) {
        if (w.error || (retryAt.get(w.id) ?? 0) > Date.now()) continue;
        // Its folder or note is not on the server yet.
        if (pendingIn(`${w.folderId ?? ''} ${w.noteId ?? ''}`)) continue;
        const blob = await waitingBlob(w.id);
        if (!blob) {
          await removeWaiting(w.id);
          continue;
        }
        setSending(w.id, 0);
        try {
          const made = await sendOne(w, blob, (share) => setSending(w.id, share));
          // The lists show the new file before the waiting one goes, so nothing blinks out.
          sentListeners.forEach((l) => l(w, made));
          await removeWaiting(w.id);
          retryAt.delete(w.id);
          fails.delete(w.id);
        } catch (e) {
          setSending(w.id, null);
          // Out of reach: the rest wait for the connection.
          if (isOfflineError(e)) return;
          const status = statusOf(e);
          if (status === undefined || status >= 500 || status === 429) {
            const n = (fails.get(w.id) ?? 0) + 1;
            fails.set(w.id, n);
            retryAt.set(w.id, Date.now() + Math.min(30, 2 ** n) * 60_000);
            continue;
          }
          await updateWaiting(w.id, { error: { status, body: (e as { body?: unknown }).body ?? null } }).catch(() => {});
        }
      }
    };
    try {
      if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request('zanora-outbox', { ifAvailable: true }, async (lock) => { if (lock) await go(); });
      else await go();
    } catch { /* Tried again later. */ } finally {
      running = null;
    }
  })();
  return running;
}

/** A file the server refused, sent again (after the person freed space, say). */
export async function retryWaiting(user: string, id: string): Promise<void> {
  retryAt.delete(id);
  fails.delete(id);
  await updateWaiting(id, { error: null });
  await flush(user);
}

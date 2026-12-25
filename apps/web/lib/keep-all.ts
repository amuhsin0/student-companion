'use client';

// Settings › Everything offline: one button that puts all a person has on this device, to open without the internet. First what
// the screens show (lib/read-ahead.ts), then every photo, recording, PDF, course material and cover photo. It goes on while other
// screens are open, waits when the internet drops and then goes on by itself, and what is already here is not fetched again.
import { useSyncExternalStore } from 'react';
import { coverName, fetchCover } from './courses';
import { filesApi, PART_BYTES } from './files';
import { isOffline, onBackOnline, offlineError } from './network';
import { allKept, keepFile, keepKey, keptNames, lostConnection, savedUser, setAllKept } from './offline-store';
import { readAhead, turn, type Found } from './read-ahead';
import { keepPages, watched } from './worker';

export type KeepAll =
  | { phase: 'idle' }
  /** Reading the lists: `share` of it done, 0 to 1. */
  | { phase: 'looking'; share: number; waiting: boolean }
  /** Fetching the files. `waiting`: the server is out of reach, and it goes on by itself. */
  | { phase: 'keeping'; done: number; total: number; bytes: number; size: number; waiting: boolean }
  /** `missed`: files the server would not give. */
  | { phase: 'done'; missed: number }
  /** `need`: this device has too little room, by so many bytes (0: it did not say how much). */
  | { phase: 'failed'; need?: number; error?: unknown };

let state: KeepAll = { phase: 'idle' };
const listeners = new Set<() => void>();
const set = (s: KeepAll) => {
  state = s;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const IDLE: KeepAll = { phase: 'idle' };
export const useKeepAll = () => useSyncExternalStore(subscribe, () => state, () => IDLE);
export const keepingAll = (s: KeepAll) => s.phase === 'looking' || s.phase === 'keeping';
/** How far it is, 0 to 1: finding everything is the first tenth, the files are the rest. */
export const keptShare = (s: KeepAll) =>
  s.phase === 'looking' ? s.share * 0.1
  : s.phase === 'keeping' ? 0.1 + 0.9 * (s.size ? s.bytes / s.size : s.total ? s.done / s.total : 1)
  : 0;

/** One thing to fetch. */
interface Job { name: string; size: number; parts: number; tries?: number; get: (onProgress: (share: number) => void) => Promise<Blob> }

/** Everything found, each once. */
function jobsFor(uni: string, found: Found): Job[] {
  const client = filesApi(uni);
  const parts = (size: number) => Math.max(1, Math.ceil(size / PART_BYTES));
  const all: Job[] = [
    // Covers first: small, and they are what the list of courses shows. Their size is not known before.
    ...found.covers.map((c) => ({ name: coverName(c), size: 0, parts: 1, get: () => fetchCover(uni, c) })),
    ...found.files.map((f) => ({ name: keepKey('file', f.id), size: f.size, parts: f.parts, get: (p: (share: number) => void) => client.fetch(f, p) })),
    ...found.documents.map((d) => ({ name: keepKey('doc', d.id), size: d.size, parts: parts(d.size), get: (p: (share: number) => void) => client.fetchDocument(d, p) })),
  ];
  return [...new Map(all.map((j) => [j.name, j])).values()];
}

class NoRoom extends Error {
  constructor(readonly need: number) { super('No room on this device'); }
}
class Stopped extends Error {}

/** Whether this device has room for so many more bytes. Browsers that do not say are taken at their word later, when one does not fit. */
async function checkRoom(size: number) {
  const { quota, usage } = (await navigator.storage?.estimate?.().catch(() => null)) ?? {};
  if (quota === undefined || usage === undefined) return;
  // A little more than the files themselves, for how they are stored.
  const need = size * 1.03 - (quota - usage);
  if (size && need > 0) throw new NoRoom(need);
}

/** Which run is on: a run that is no longer this one stops. */
let run = 0;

export async function keepEverything(uni: string): Promise<void> {
  if (keepingAll(state)) return;
  const me = ++run;
  const who = savedUser()?.id;
  const on = () => me === run && savedUser()?.id === who;
  set({ phase: 'looking', share: 0, waiting: false });
  // From now on files are kept without the usual limit, so none makes room for another.
  setAllKept({ at: allKept()?.at ?? null });
  void navigator.storage?.persist?.().catch(() => false);
  const rest = stayAwake();

  /** Does it, and again after each loss of the connection. A server that answers but cannot do it is asked a few times only. */
  const patiently = async <T,>(work: () => Promise<T>): Promise<T> => {
    for (let failed = 0; ;) {
      try {
        return await work();
      } catch (e) {
        if (!on()) throw new Stopped();
        if (!lostConnection(e) || (!isOffline() && ++failed > 5)) throw e;
        if (keepingAll(state)) set({ ...state, waiting: true } as KeepAll);
        await reachable(on);
        if (!on()) throw new Stopped();
        if (keepingAll(state)) set({ ...state, waiting: false } as KeepAll);
      }
    }
  };

  try {
    // Without it nothing read is kept, and saying it was would be untrue.
    if (!(await watched())) throw new Error('nothing keeps the answers');
    let most = 0;
    const found = await patiently(() => readAhead(uni, true, (share) => {
      most = Math.max(most, share);
      if (on()) set({ phase: 'looking', share: most, waiting: false });
    }, () => on() && !isOffline()));
    // The screens themselves too.
    await patiently(async () => { if (!(await keepPages())) throw offlineError(); });
    if (!on()) return;
    const jobs = jobsFor(uni, found);
    const here = await keptNames();
    const left = jobs.filter((j) => !here.has(j.name));
    const size = jobs.reduce((n, j) => n + j.size, 0);
    let done = jobs.length - left.length;
    let bytes = size - left.reduce((n, j) => n + j.size, 0);
    let missed = 0;
    /** How much of each file on its way has come. */
    const coming = new Map<string, number>();
    const show = () => {
      if (on()) set({ phase: 'keeping', done, total: jobs.length, bytes: Math.min(size, bytes + [...coming.values()].reduce((a, b) => a + b, 0)), size, waiting: false });
    };
    show();
    await checkRoom(size - bytes);

    // Two at a time: quicker with many small photos, and never two lectures too many in a phone's memory.
    await patiently(async () => {
      let halted = false;
      const worker = async () => {
        for (;;) {
          if (!on()) throw new Stopped();
          const job = halted ? undefined : left.shift();
          if (!job) return;
          try {
            await turn(job.parts);
            const blob = await job.get((share) => {
              if (!on()) throw new Stopped();
              coming.set(job.name, share * job.size);
              show();
            });
            if (!on()) throw new Stopped();
            if (blob.size && !(await keepFile(job.name, blob))) throw new NoRoom(0);
            bytes += job.size;
            done++;
          } catch (e) {
            // Out of reach, or too busy: a file it still cannot give the third time is passed over.
            if (e instanceof Stopped || e instanceof NoRoom || (lostConnection(e) && (isOffline() || (job.tries = (job.tries ?? 0) + 1) < 3))) {
              // It is fetched once the server is back.
              halted = true;
              left.unshift(job);
              throw e;
            }
            // Deleted on another device a moment ago: nothing to keep. Anything else is told at the end.
            bytes += job.size;
            done++;
            if ((e as { status?: number }).status !== 404) missed++;
          } finally {
            coming.delete(job.name);
          }
          show();
        }
      };
      const ends = await Promise.allSettled([worker(), worker()]);
      const bad = ends.find((r) => r.status === 'rejected');
      if (bad) throw bad.reason;
    });
    if (!on()) return;
    setAllKept({ at: missed ? allKept()?.at ?? null : new Date().toISOString() });
    set({ phase: 'done', missed });
  } catch (e) {
    if (me !== run) return;
    if (e instanceof Stopped) set(IDLE);
    else set(e instanceof NoRoom ? { phase: 'failed', need: e.need } : { phase: 'failed', error: e });
  } finally {
    rest();
  }
}

/** Stops. What has come stays on the device, and the button goes on from there. */
export function stopKeeping() {
  run++;
  set(IDLE);
}

/** Waits until the server may be reached again: when the app hears that it is, or a while after it was only too busy. */
function reachable(on: () => boolean): Promise<void> {
  return new Promise((done) => {
    const since = Date.now();
    const end = () => {
      stop();
      clearInterval(id);
      done();
    };
    const stop = onBackOnline(end);
    const id = setInterval(() => { if (!on() || (!isOffline() && Date.now() - since > 20_000)) end(); }, 500);
  });
}

/** Keeps the screen on meanwhile: a phone that turns it off would stop halfway. Returns a function that ends it. */
function stayAwake(): () => void {
  let lock: WakeLockSentinel | null | undefined;
  let over = false;
  const hold = () => {
    if (document.visibilityState !== 'visible') return;
    navigator.wakeLock?.request('screen').then((l) => {
      lock = l;
      if (over) void l.release().catch(() => {});
    }, () => {});
  };
  hold();
  // The phone lets go of it when another app is opened.
  document.addEventListener('visibilitychange', hold);
  return () => {
    over = true;
    document.removeEventListener('visibilitychange', hold);
    void lock?.release().catch(() => {});
  };
}

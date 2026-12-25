'use client';

// What this device keeps so the app works without the internet. All of it belongs to the person signed in here, and all
// of it is removed when they sign out:
// - Files opened or added on this device (photos, recordings, course materials), so they open again offline. They are
//   kept in the Cache Storage "zanora-files", up to 300 MB; past that, the ones opened longest ago make room. Once the person
//   has asked for everything offline (lib/keep-all.ts), without a limit but the device's own. Course cover photos go with them.
// - Files added while offline, waiting to be uploaded (the outbox), in IndexedDB until they are sent.
// - Changes made while offline (a task, an exam, a note…), which wait in a queue of their own (lib/changes.ts).
// - The pages and the server's answers, which the service worker (public/sw.js) keeps in its own caches.
import { useSyncExternalStore } from 'react';
import type { OwnKind, StudyFile } from './files';
import { isOfflineError } from './network';
import { realId } from './pending-ids';
import { markSignedIn, USER_KEY } from './signed-in';
import type { CourseDocument } from './tutor';

// ---- Files kept for offline -------------------------------------------------------------------

const FILES = 'zanora-files';
const INDEX = 'zanora-files-index';
const LIMIT = 300 * 1024 * 1024;
/** Set once the person has asked for everything on this device: { at: when all of it was last here, or null }. */
const ALL = 'zanora-keep-all';
type Index = Record<string, { size: number; used: number }>;

let version = 0;
const listeners = new Set<() => void>();
const changed = () => {
  version++;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function readIndex(): Index {
  try {
    return JSON.parse(localStorage.getItem(INDEX) ?? '{}') as Index;
  } catch {
    return {};
  }
}
function writeIndex(i: Index) {
  try {
    localStorage.setItem(INDEX, JSON.stringify(i));
  } catch { /* Kept without the note: it is found again when opened. */ }
}

/** Whether the person has asked for everything on this device, and when all of it was last here. */
export function allKept(): { at: string | null } | null {
  try {
    return JSON.parse(localStorage.getItem(ALL) ?? 'null') as { at: string | null } | null;
  } catch {
    return null;
  }
}
export function setAllKept(all: { at: string | null } | null) {
  try {
    if (all) localStorage.setItem(ALL, JSON.stringify(all));
    else localStorage.removeItem(ALL);
  } catch { /* The usual limit then holds. */ }
  changed();
}

/** The name a file is kept under: one of the person's own ("file"), a course material ("doc") or a course's cover photo ("cover"). */
export const keepKey = (kind: 'file' | 'doc' | 'cover', id: string) => `${kind}:${id}`;
const PLACE = '/offline-files/';
// A name in the cache, never fetched.
const address = (key: string) => PLACE + encodeURIComponent(key);
const cacheOk = () => typeof caches !== 'undefined';

/** A file kept on this device, or null. */
export async function keptFile(key: string): Promise<Blob | null> {
  if (!cacheOk()) return null;
  try {
    const r = await (await caches.open(FILES)).match(address(key));
    const i = readIndex();
    if (!r) {
      // The browser made room by itself: the note goes too.
      if (i[key]) {
        delete i[key];
        writeIndex(i);
        changed();
      }
      return null;
    }
    const blob = await r.blob();
    if (i[key]) {
      i[key].used = Date.now();
      writeIndex(i);
    }
    return blob;
  } catch {
    return null;
  }
}

/** The names of the files that are really on this device. The notes of any the browser removed by itself go. */
export async function keptNames(): Promise<Set<string>> {
  if (!cacheOk()) return new Set();
  const there = new Set((await (await caches.open(FILES)).keys()).map((r) => decodeURIComponent(new URL(r.url).pathname.slice(PLACE.length))));
  const i = readIndex();
  const lost = Object.keys(i).filter((k) => !there.has(k));
  if (lost.length) {
    for (const k of lost) delete i[k];
    writeIndex(i);
    changed();
  }
  return new Set(Object.keys(i));
}

/** Goes up each time what is kept is cleared, so a file still on its way then is not kept after all. */
let cleared = 0;

/** Keeps a file on this device for offline. False where the browser will not keep it (the device is full, or a private window). */
export async function keepFile(key: string, blob: Blob): Promise<boolean> {
  const limit = allKept() ? Infinity : LIMIT;
  if (!cacheOk() || !blob.size || blob.size > limit / 3) return false;
  const before = cleared;
  try {
    const cache = await caches.open(FILES);
    const i = readIndex();
    // Room first: the files opened longest ago go.
    let total = Object.entries(i).reduce((n, [k, x]) => n + (k === key ? 0 : x.size), 0) + blob.size;
    const oldest = Object.entries(i).filter(([k]) => k !== key).sort((a, b) => a[1].used - b[1].used);
    const out: string[] = [];
    while (total > limit && oldest.length) {
      const [k, x] = oldest.shift()!;
      await cache.delete(address(k));
      out.push(k);
      total -= x.size;
    }
    await cache.put(address(key), new Response(blob, { headers: { 'content-type': blob.type || 'application/octet-stream' } }));
    if (before !== cleared) {
      await cache.delete(address(key));
      return false;
    }
    // Read again: other files may have been kept meanwhile.
    const now = readIndex();
    for (const k of out) delete now[k];
    now[key] = { size: blob.size, used: Date.now() };
    writeIndex(now);
    changed();
    return true;
  } catch {
    return false; // The device is full, or this is a private window: it is fetched again next time.
  }
}

export async function forgetFile(key: string): Promise<void> {
  const i = readIndex();
  if (!i[key]) return;
  delete i[key];
  writeIndex(i);
  changed();
  if (cacheOk()) await caches.open(FILES).then((c) => c.delete(address(key))).catch(() => {});
}

/** Whether a file is kept on this device, for showing it. Re-renders when that changes. */
export function useKept(): (key: string) => boolean {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const i = typeof window === 'undefined' ? {} : readIndex();
  return (key) => !!i[key];
}

/** How many files are kept on this device, and how large they are together (with the covers). Re-renders when that changes. */
export function useKeptTotals(): { files: number; size: number } {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const all = typeof window === 'undefined' ? [] : Object.entries(readIndex());
  return { files: all.filter(([k]) => !k.startsWith('cover:')).length, size: all.reduce((n, [, x]) => n + x.size, 0) };
}

/** Takes the kept files off this device, and the wish to have everything here. They stay in the person's account. */
export async function dropKept(): Promise<void> {
  cleared++;
  try {
    localStorage.removeItem(INDEX);
  } catch { /* Nothing kept. */ }
  setAllKept(null);
  if (cacheOk()) await caches.delete(FILES).catch(() => false);
}

// ---- Files waiting to be uploaded (the outbox) ------------------------------------------------

/** A file added while the server could not be reached. `error` is why the server refused it, once it has. */
export interface Waiting {
  id: string;
  /** Whose it is: only they see it, and it is sent only while they are signed in. */
  user: string;
  uni: string;
  /** doc: a course material. A PDF of the person's own is a pdf. */
  kind: OwnKind | 'doc';
  courseId: string | null;
  noteId: string | null;
  folderId: string | null;
  title: string;
  filename: string;
  mime: string;
  size: number;
  durationSec: number | null;
  thumb: string | null;
  createdAt: string;
  error: unknown;
}

const DB = 'zanora-outbox';
const STORE = 'files';
/** The id of a file still on this device only. */
export const WAITING_PREFIX = 'local-';
export const isWaitingId = (id: string) => id.startsWith(WAITING_PREFIX);

function db(): Promise<IDBDatabase> {
  return new Promise((done, failed) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
    open.onerror = () => failed(open.error);
    open.onsuccess = () => done(open.result);
  });
}
async function inStore<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await db();
  return new Promise((done, failed) => {
    const tx = d.transaction(STORE, mode);
    const req = work(tx.objectStore(STORE));
    tx.oncomplete = () => { d.close(); done(req ? req.result : undefined); };
    tx.onerror = tx.onabort = () => { d.close(); failed(tx.error); };
  });
}

let waiting: Waiting[] = [];
let loaded: Promise<void> | null = null;
/** How far each file being sent is, 0 to 1. */
let sending: Record<string, number> = {};
let outboxVersion = 0;
const outboxListeners = new Set<() => void>();
const outboxChanged = () => {
  outboxVersion++;
  outboxListeners.forEach((l) => l());
};

/** Reads the outbox from this device (once). */
export function loadWaiting(): Promise<void> {
  loaded ??= (async () => {
    if (typeof indexedDB === 'undefined') return;
    try {
      const all = (await inStore('readonly', (s) => s.getAll())) as (Waiting & { blob?: Blob })[] | undefined;
      waiting = (all ?? []).map(({ blob: _, ...w }) => w).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      outboxChanged();
    } catch { /* No storage here: nothing waits. */ }
  })();
  return loaded;
}

export const waitingFor = (user: string) => waiting.filter((w) => w.user === user);

/** Keeps a file until it can be sent. Throws if this device will not keep it (then it must be sent now, or saved by hand). */
export async function addWaiting(w: Omit<Waiting, 'id' | 'createdAt' | 'error'>, blob: Blob): Promise<Waiting> {
  await loadWaiting();
  const entry: Waiting = { ...w, id: WAITING_PREFIX + crypto.randomUUID(), createdAt: new Date().toISOString(), error: null };
  await inStore('readwrite', (s) => s.put({ ...entry, blob }));
  waiting = [...waiting, entry];
  outboxChanged();
  addedListeners.forEach((l) => l());
  // Ask the browser not to clear this site's storage when the phone is short of space: this is work not yet saved anywhere else.
  void navigator.storage?.persist?.().catch(() => false);
  return entry;
}

/** Changes a waiting file (its name, its folder, or why it was refused) and returns it as it now is. */
export async function updateWaiting(id: string, change: Partial<Pick<Waiting, 'title' | 'folderId' | 'noteId' | 'error'>>): Promise<Waiting> {
  await loadWaiting();
  const was = waiting.find((w) => w.id === id);
  if (!was) throw Object.assign(new Error('Not found'), { status: 404, body: null });
  const d = await db();
  await new Promise<void>((done, failed) => {
    const tx = d.transaction(STORE, 'readwrite');
    const s = tx.objectStore(STORE);
    const get = s.get(id);
    get.onsuccess = () => { if (get.result) s.put({ ...get.result, ...change }); };
    tx.oncomplete = () => { d.close(); done(); };
    tx.onerror = tx.onabort = () => { d.close(); failed(tx.error); };
  });
  const now = { ...was, ...change };
  waiting = waiting.map((w) => (w.id === id ? now : w));
  outboxChanged();
  return now;
}

/**
 * A folder or note made offline that waiting files are in: `to` is the id the server gave it. Null when it is gone; the files
 * are then in no folder, and those in a note the person deleted go with it.
 */
export async function remapWaiting(place: string, to: string | null, deleted: boolean): Promise<void> {
  await loadWaiting();
  for (const w of waiting.filter((x) => x.folderId === place || x.noteId === place)) {
    if (w.noteId !== place) await updateWaiting(w.id, { folderId: to });
    else if (to) await updateWaiting(w.id, { noteId: to });
    else if (deleted) await removeWaiting(w.id);
  }
}

export async function removeWaiting(id: string): Promise<void> {
  await inStore('readwrite', (s) => s.delete(id));
  waiting = waiting.filter((w) => w.id !== id);
  const { [id]: _, ...rest } = sending;
  sending = rest;
  outboxChanged();
}

export async function waitingBlob(id: string): Promise<Blob | null> {
  try {
    const row = (await inStore('readonly', (s) => s.get(id))) as { blob?: Blob } | undefined;
    return row?.blob ?? null;
  } catch {
    return null;
  }
}

export function setSending(id: string, share: number | null) {
  if (share === null) {
    const { [id]: _, ...rest } = sending;
    sending = rest;
  } else {
    sending = { ...sending, [id]: share };
  }
  outboxChanged();
}

/** The person's files waiting to be uploaded, and how far each one being sent is. Re-renders when that changes. */
export function useWaiting(user: string | null): { list: Waiting[]; sending: Record<string, number> } {
  useSyncExternalStore((l) => { outboxListeners.add(l); return () => void outboxListeners.delete(l); }, () => outboxVersion, () => 0);
  return { list: user ? waiting.filter((w) => w.user === user) : [], sending };
}

const addedListeners = new Set<() => void>();
/** Calls fn each time a file starts waiting. Returns a function that stops it. */
export function onWaitingAdded(fn: () => void) {
  addedListeners.add(fn);
  return () => void addedListeners.delete(fn);
}

/** The signed-in person's files waiting on a course (not in a note) or in a note. */
export async function waitingAt(at: { courseId: string } | { noteId: string }, kinds: Waiting['kind'][]): Promise<Waiting[]> {
  await loadWaiting();
  const user = savedUser()?.id;
  if (!user) return [];
  return waitingFor(user).filter((w) => kinds.includes(w.kind) && ('courseId' in at ? w.courseId === at.courseId && !w.noteId : !!w.noteId && realId(w.noteId) === realId(at.noteId)));
}

/** A waiting photo, recording or PDF, as the lists show it. Its small picture gets an address, as the server gives one with its own. */
export const asFile = (w: Waiting): StudyFile => ({
  id: w.id, kind: w.kind === 'doc' ? 'pdf' : w.kind, courseId: w.courseId, noteId: w.noteId && realId(w.noteId), folderId: w.folderId && realId(w.folderId), title: w.title,
  filename: w.filename, mime: w.mime, size: w.size, parts: 1, durationSec: w.durationSec, thumb: w.thumb && `data:image/jpeg;base64,${w.thumb}`, createdAt: w.createdAt, waiting: true,
});
/** A waiting course material, as the lists show it. */
export const asDoc = (w: Waiting): CourseDocument => ({
  id: w.id, courseId: w.courseId ?? '', title: w.title, filename: w.filename, mime: w.mime, size: w.size, status: 'ready', error: null,
  pageCount: 0, aiEnabled: false, createdAt: w.createdAt, updatedAt: w.createdAt, folderId: w.folderId && realId(w.folderId), waiting: true,
});

/**
 * Whether a failed upload should wait on this device and go later: the server was out of reach, or could not answer (it is
 * down, or busy). A refusal (too large, no room left, no longer allowed) is shown at once instead.
 */
export function lostConnection(e: unknown): boolean {
  const status = (e as { status?: number } | null)?.status;
  return isOfflineError(e) || status === 429 || (status !== undefined && status >= 500);
}

/** Calls fn whenever the outbox changes (a file added, sent or deleted). Returns a function that stops it. */
export function onWaitingChange(fn: () => void) {
  outboxListeners.add(fn);
  return () => void outboxListeners.delete(fn);
}

// ---- Clearing ---------------------------------------------------------------------------------

export interface SavedUser { id: string; email: string; displayName: string | null; isPlatformOwner: boolean; locale?: string | null }

/** The person last signed in on this device, for opening the app without the internet. */
export function savedUser(): SavedUser | null {
  try {
    const u = JSON.parse(localStorage.getItem(USER_KEY) ?? 'null') as SavedUser | null;
    return u && typeof u.id === 'string' ? u : null;
  } catch {
    return null;
  }
}

/** Remembers who is signed in. If it is someone else than last time, what this device kept for them goes. */
export async function rememberUser(u: SavedUser): Promise<void> {
  const before = savedUser();
  if (before && before.id !== u.id) await clearKept();
  try {
    localStorage.setItem(USER_KEY, JSON.stringify({ id: u.id, email: u.email, displayName: u.displayName, isPlatformOwner: u.isPlatformOwner, locale: u.locale ?? null }));
    markSignedIn(true);
  } catch { /* Then the app needs the internet to open. */ }
}

/** The service worker's caches of pages and answers, and the files kept for offline. */
async function clearKept() {
  await dropKept();
  if (!cacheOk()) return;
  const names = await caches.keys().catch(() => [] as string[]);
  await Promise.all(names.filter((n) => n.startsWith('zanora-data')).map((n) => caches.delete(n).catch(() => false)));
}

/** On sign-out: everything this device kept for the person, the files still waiting to be uploaded included. */
export async function forgetEverything(): Promise<void> {
  await clearKept();
  markSignedIn(false);
  try {
    localStorage.removeItem(USER_KEY);
  } catch { /* Not saved. */ }
  waiting = [];
  sending = {};
  outboxChanged();
  if (typeof indexedDB !== 'undefined') await inStore('readwrite', (s) => s.clear()).catch(() => {});
}

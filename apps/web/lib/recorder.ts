'use client';

// The voice recorder. One for the whole app, outside any screen, so a lecture goes on being recorded while its notes are
// written on another screen. What has been recorded is also kept on this device every few seconds: if the app closes or
// the phone runs out of battery, it is offered back the next time.
import { useSyncExternalStore } from 'react';
import { filesApi, rememberFile, type StudyFile } from './files';

export interface Target {
  uni: string;
  courseId?: string;
  noteId?: string;
  /** The person's folder on the course to put it in. */
  folderId?: string | null;
  /** What the recording will be called, and the course or note it goes on. */
  title: string;
  place: string;
}

export type RecorderState =
  | { phase: 'idle' }
  | { phase: 'starting'; target: Target }
  /** ms: recorded before `since`; since: when the running stretch began (null while paused). */
  | { phase: 'recording'; target: Target; ms: number; since: number | null }
  | { phase: 'saving'; target: Target; progress: number }
  /** Not saved yet: the upload failed (error), or the app closed during it (recovered). */
  | { phase: 'kept'; target: Target; ms: number; size: number; recovered: boolean; error: unknown }
  /** Could not start. full: stopped and saved by itself at the largest size. */
  | { phase: 'refused'; reason: 'denied' | 'no-microphone' | 'unsupported' | 'busy' | 'full' };

let state: RecorderState = { phase: 'idle' };
const listeners = new Set<() => void>();
const set = (next: RecorderState) => {
  state = next;
  listeners.forEach((l) => l());
};
const IDLE: RecorderState = { phase: 'idle' };
export const useRecorder = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state, () => IDLE);

/** Called with each recording once it is saved, so an open list can show it. */
const savedListeners = new Set<(f: StudyFile) => void>();
export function onRecordingSaved(fn: (f: StudyFile) => void) {
  savedListeners.add(fn);
  return () => void savedListeners.delete(fn);
}

let media: MediaRecorder | null = null;
let stream: MediaStream | null = null;
let chunks: Blob[] = [];
let size = 0;
/** How long the recording is so far, kept for the last piece of sound, which arrives after it stopped. */
let length = 0;
let lock: { release(): Promise<void> } | null = null;
/** Stops by itself just before the largest file the server takes (about 4 hours). */
const MAX_BYTES = 59 * 1024 * 1024;

/** Speech is clear at 32 kbps, and an hour is then about 14 MB. */
const BITS = 32_000;
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];

export const canRecord = () => typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;
export const elapsed = (s: RecorderState) => (s.phase === 'recording' ? s.ms + (s.since === null ? 0 : Date.now() - s.since) : s.phase === 'kept' ? s.ms : 0);

// ---- What is kept on this device while recording -------------------------------------------

const DB = 'zanora-recording';
function store(mode: IDBTransactionMode, run: (s: IDBObjectStore) => void): Promise<void> {
  return new Promise((done, failed) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('parts');
    open.onerror = () => failed(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('parts', mode);
      run(tx.objectStore('parts'));
      tx.oncomplete = () => { open.result.close(); done(); };
      tx.onerror = tx.onabort = () => { open.result.close(); failed(tx.error); };
    };
  });
}
// Private windows can refuse storage; recording still works, only without the safety copy.
const quietly = (p: Promise<unknown>) => p.catch(() => {});
const forget = () => quietly(store('readwrite', (s) => s.clear()));

/** Looks for a recording the app was closed on, made in one of these spaces. Called once when the app opens. */
export async function recover(spaces: string[]): Promise<void> {
  if (state.phase !== 'idle' || typeof indexedDB === 'undefined') return;
  let meta: { target: Target; ms: number } | undefined;
  const parts: Blob[] = [];
  await quietly(store('readonly', (s) => {
    s.get('meta').onsuccess = (e) => (meta = (e.target as IDBRequest).result);
    s.openCursor(IDBKeyRange.lowerBound(0)).onsuccess = (e) => {
      const c = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
      if (!c) return;
      if (typeof c.key === 'number') parts.push(c.value as Blob);
      c.continue();
    };
  }));
  if (state.phase !== 'idle') return;
  const total = parts.reduce((n, p) => n + p.size, 0);
  if (!meta || total < 2000) return void forget();
  if (!spaces.includes(meta.target.uni)) return;
  // Another tab may be recording right now: it holds the lock while it does.
  if (navigator.locks && (await navigator.locks.query()).held?.some((l) => l.name === DB)) return;
  chunks = parts;
  size = total;
  set({ phase: 'kept', target: meta.target, ms: meta.ms, size: total, recovered: true, error: null });
}

// ---- Recording -----------------------------------------------------------------------------

const warn = (e: BeforeUnloadEvent) => e.preventDefault();
let letGo: (() => void) | null = null;

async function keepAwake() {
  // A phone that goes to sleep can stop the microphone.
  try {
    lock = (await (navigator as unknown as { wakeLock?: { request(type: 'screen'): Promise<typeof lock> } }).wakeLock?.request('screen')) ?? null;
  } catch {
    lock = null;
  }
}
const onVisible = () => {
  if (document.visibilityState === 'visible' && state.phase === 'recording' && state.since !== null) void keepAwake();
};

export async function startRecording(target: Target): Promise<void> {
  if (state.phase === 'recording' || state.phase === 'starting' || state.phase === 'saving' || state.phase === 'kept') return;
  if (!canRecord()) return set({ phase: 'refused', reason: 'unsupported' });
  set({ phase: 'starting', target });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    const name = (e as Error).name;
    return set({ phase: 'refused', reason: name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotReadableError' ? 'busy' : 'no-microphone' });
  }
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  media = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: BITS });
  chunks = [];
  size = 0;
  length = 0;
  await forget();
  let n = 0;
  media.ondataavailable = (e) => {
    if (!e.data.size) return;
    chunks.push(e.data);
    size += e.data.size;
    length = Math.max(length, elapsed(state));
    const meta = { target, ms: length };
    const key = n++;
    void quietly(store('readwrite', (s) => { s.put(e.data, key); s.put(meta, 'meta'); }));
    if (size > MAX_BYTES) void stopRecording().then(() => state.phase === 'idle' && set({ phase: 'refused', reason: 'full' }));
  };
  // The microphone was taken away (unplugged, or a phone call): keep what there is.
  stream.getAudioTracks()[0]!.onended = () => void stopRecording();
  media.start(5000);
  if (navigator.locks) void navigator.locks.request(DB, () => new Promise<void>((done) => (letGo = done)));
  window.addEventListener('beforeunload', warn);
  document.addEventListener('visibilitychange', onVisible);
  void keepAwake();
  set({ phase: 'recording', target, ms: 0, since: Date.now() });
}

export function pauseRecording() {
  if (state.phase !== 'recording' || state.since === null) return;
  media?.pause();
  set({ ...state, ms: elapsed(state), since: null });
}
export function resumeRecording() {
  if (state.phase !== 'recording' || state.since !== null) return;
  media?.resume();
  set({ ...state, since: Date.now() });
}

/** Stops the microphone and waits for the last of the sound. */
async function finish() {
  const m = media;
  if (m && m.state !== 'inactive') {
    await new Promise<void>((done) => {
      m.addEventListener('stop', () => done(), { once: true });
      m.stop();
    });
  }
  stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  stream = null;
  media = null;
  void lock?.release().catch(() => {});
  lock = null;
  letGo?.();
  letGo = null;
  document.removeEventListener('visibilitychange', onVisible);
}

function whole(): Blob {
  return new Blob(chunks, { type: (chunks[0]?.type || 'audio/webm').split(';')[0] });
}

/** Stops and saves it to the account. */
export async function stopRecording(): Promise<void> {
  if (state.phase !== 'recording') return;
  const { target } = state;
  const ms = elapsed(state);
  set({ phase: 'saving', target, progress: 0 });
  await finish();
  await upload(target, ms);
}

async function upload(target: Target, ms: number) {
  const blob = whole();
  if (!blob.size) {
    window.removeEventListener('beforeunload', warn);
    return set({ phase: 'idle' });
  }
  set({ phase: 'saving', target, progress: 0 });
  try {
    const f = await filesApi(target.uni).send(
      { kind: 'audio', title: target.title, filename: `${target.title}.webm`, durationSec: Math.round(ms / 1000), ...(target.noteId ? { noteId: target.noteId } : { courseId: target.courseId, folderId: target.folderId ?? null }) },
      blob,
      (progress) => state.phase === 'saving' && set({ phase: 'saving', target, progress }),
    );
    rememberFile(f.id, blob);
    end();
    savedListeners.forEach((l) => l(f));
  } catch (error) {
    set({ phase: 'kept', target, ms, size: blob.size, recovered: false, error });
  }
}

function end() {
  chunks = [];
  size = 0;
  window.removeEventListener('beforeunload', warn);
  void forget();
  set({ phase: 'idle' });
}

/** For a recording that could not be saved, or that was found again: try once more, or get it as a file. */
export async function retryRecording() {
  if (state.phase === 'kept') await upload(state.target, state.ms);
}
export function keptRecording(): { blob: Blob; title: string } | null {
  return state.phase === 'kept' ? { blob: whole(), title: state.target.title } : null;
}
/** Throws away the recording, finished or not. */
export async function discardRecording() {
  if (state.phase === 'recording') await finish();
  if (state.phase === 'recording' || state.phase === 'kept' || state.phase === 'refused') end();
}
export function dismissRefusal() {
  if (state.phase === 'refused') set({ phase: 'idle' });
}

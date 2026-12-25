'use client';

// A person's own photos, voice recordings and PDFs (the API's /files routes). Files go up and come down in parts of 3 MB, because
// the host limits each request to about 4.5 MB. Without the internet, a new photo or recording waits on this device and is
// sent later (lib/outbox.ts); files opened once are kept on the device, so they open offline too (lib/offline-store.ts).
import { api, apiResponse } from './auth';
import { isOffline, isOfflineError, offlineError } from './network';
import {
  addWaiting, asFile, forgetFile, isWaitingId, keepFile, keepKey, keptFile, lostConnection, removeWaiting, savedUser, updateWaiting, waitingAt, waitingBlob,
} from './offline-store';

/** What a person keeps for themselves. A PDF is one made here from their photos. */
export type OwnKind = 'photo' | 'audio' | 'pdf';
const OWN_KINDS: OwnKind[] = ['photo', 'audio', 'pdf'];
const USUAL_MIME: Record<OwnKind, string> = { photo: 'image/jpeg', audio: 'audio/webm', pdf: 'application/pdf' };
export interface StudyFile {
  id: string; kind: OwnKind; courseId: string | null; noteId: string | null; folderId: string | null; title: string; filename: string; mime: string; size: number; parts: number;
  durationSec: number | null; thumb: string | null; createdAt: string;
  /** Still only on this device, waiting to be uploaded (its id starts with "local-"). */
  waiting?: boolean;
}
export interface Storage { used: number; limit: number }
/** What fills a person's one storage, by kind. material: the course materials of their own space. */
export interface StorageUse extends Storage { kinds: { kind: OwnKind | 'upload' | 'material'; files: number; size: number }[] }
/** A course or a note: what a photo or recording is kept on. */
export type Place = { courseId: string } | { noteId: string };
export interface NewFile {
  kind: OwnKind | 'upload'; title: string; filename: string; durationSec?: number | null; thumb?: string | null;
  courseId?: string | null; noteId?: string | null; folderId?: string | null; restoreOf?: string;
}

export const PART_BYTES = 3 * 1024 * 1024;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Tries again when the connection drops or the server is busy, so one bad moment does not lose an hour's recording. With
 * the phone offline it stops at once: the file then waits on the device instead.
 */
export async function stubborn<T>(fn: () => Promise<T>): Promise<T> {
  for (let wait = 1000; ; wait *= 2.5) {
    try {
      return await fn();
    } catch (e) {
      const status = (e as { status?: number }).status;
      if ((status !== undefined && status < 500 && status !== 429) || wait > 16_000) throw e;
      if (isOfflineError(e) && navigator.onLine === false) throw e;
      await pause(wait);
    }
  }
}

export function filesApi(universityId: string, quick = false) {
  const call = <T>(path: string, method = 'GET', body?: unknown) => api<T>(path, { method, universityId, quick, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const bytes = async (path: string) => (await apiResponse(path, { universityId })).arrayBuffer();

  /** Gets every part of a file and joins them. */
  const join = async (path: (n: number) => string, parts: number, mime: string, onProgress?: (share: number) => void) => {
    const out: ArrayBuffer[] = [];
    for (let n = 0; n < parts; n++) {
      out.push(await stubborn(() => bytes(path(n))));
      onProgress?.((n + 1) / parts);
    }
    return new Blob(out, { type: mime });
  };

  /** Sends a file in parts now. onProgress gets the share done, 0 to 1. */
  const sendNow = async (meta: NewFile, blob: Blob, onProgress?: (share: number) => void): Promise<StudyFile> => {
    const { id, parts } = await stubborn(() => call<{ id: string; parts: number }>('/files', 'POST', { ...meta, title: meta.title.slice(0, 200), filename: meta.filename.slice(0, 200), size: blob.size }));
    try {
      for (let n = 0; n < parts; n++) {
        const form = new FormData();
        form.set('file', blob.slice(n * PART_BYTES, (n + 1) * PART_BYTES), 'part');
        await stubborn(() => api(`/files/${id}/parts/${n}`, { method: 'PUT', universityId, body: form }));
        onProgress?.((n + 1) / parts);
      }
      return await stubborn(() => call<StudyFile>(`/files/${id}/complete`, 'POST'));
    } catch (e) {
      void api(`/files/${id}`, { method: 'DELETE', universityId, queue: false }).catch(() => {});
      throw e;
    }
  };
  /** Keeps a photo, recording or PDF on this device until it can be sent. Null where it cannot be kept. */
  const queue = async (meta: NewFile, blob: Blob): Promise<StudyFile | null> => {
    const user = savedUser()?.id;
    if (!user || meta.kind === 'upload' || meta.restoreOf) return null;
    try {
      const w = await addWaiting({
        user, uni: universityId, kind: meta.kind, courseId: meta.noteId ? null : meta.courseId ?? null, noteId: meta.noteId ?? null,
        folderId: meta.noteId ? null : meta.folderId ?? null, title: meta.title.slice(0, 200), filename: meta.filename.slice(0, 200),
        mime: blob.type || USUAL_MIME[meta.kind], size: blob.size, durationSec: meta.durationSec ?? null, thumb: meta.thumb ?? null,
      }, blob);
      return asFile(w);
    } catch {
      return null;
    }
  };

  return {
    /** The files on a course or note, with those still waiting on this device to be uploaded. */
    list: async (at: Place) => {
      const r = await call<{ files: StudyFile[]; storage: Storage }>(`/files?${new URLSearchParams(at)}`);
      return { ...r, files: [...r.files, ...(await waitingAt(at, OWN_KINDS)).map(asFile)] };
    },
    /** How much of their storage is used, and by what. */
    storage: () => call<StorageUse>('/files/storage'),
    rename: async (id: string, title: string) => (isWaitingId(id) ? asFile(await updateWaiting(id, { title })) : call<StudyFile>(`/files/${id}`, 'PATCH', { title })),
    /** Into one of the person's folders on its course, or out of it (null). */
    move: async (id: string, folderId: string | null) => (isWaitingId(id) ? asFile(await updateWaiting(id, { folderId })) : call<StudyFile>(`/files/${id}`, 'PATCH', { folderId })),
    remove: async (id: string) => {
      if (isWaitingId(id)) return removeWaiting(id);
      await call(`/files/${id}`, 'DELETE');
      void forgetFile(keepKey('file', id));
    },
    /**
     * Sends a file in parts. onProgress gets the share done, 0 to 1. Without the internet a photo, recording or PDF waits on
     * this device instead, and comes back as a waiting file (`queue: false`: fail instead, for sending what waited).
     */
    send: async (meta: NewFile, blob: Blob, onProgress?: (share: number) => void, opts: { queue?: boolean } = {}): Promise<StudyFile> => {
      const mayWait = opts.queue !== false;
      if (mayWait && isOffline()) {
        const w = await queue(meta, blob);
        if (w) return w;
      }
      try {
        return await sendNow(meta, blob, onProgress);
      } catch (e) {
        if (mayWait && lostConnection(e)) {
          const w = await queue(meta, blob);
          if (w) return w;
        }
        throw e;
      }
    },
    fetch: (f: Pick<StudyFile, 'id' | 'parts' | 'mime'>, onProgress?: (share: number) => void) => join((n) => `/files/${f.id}/parts/${n}`, f.parts, f.mime, onProgress),
    fetchDocument: (d: { id: string; size: number; mime: string }, onProgress?: (share: number) => void) =>
      join((n) => `/documents/${d.id}/parts/${n}`, Math.max(1, Math.ceil(d.size / PART_BYTES)), d.mime, onProgress),
  };
}
export type FilesApi = ReturnType<typeof filesApi>;

/**
 * A file from this device if it has it (waiting to be uploaded, or kept from before), else from the server, keeping it on
 * the device for next time.
 */
async function fromDeviceOrServer(key: string, id: string, download: () => Promise<Blob>): Promise<Blob> {
  if (isWaitingId(id)) {
    const b = await waitingBlob(id);
    if (b) return b;
    throw offlineError();
  }
  const kept = await keptFile(key);
  if (kept) return kept;
  const got = await download();
  void keepFile(key, got);
  return got;
}

/** Files opened in this visit, so playing a recording or looking at a photo again does not fetch it again. */
const opened = new Map<string, Promise<Blob>>();
export function openFile(client: FilesApi, f: StudyFile, onProgress?: (share: number) => void): Promise<Blob> {
  let blob = opened.get(f.id);
  if (!blob) {
    blob = fromDeviceOrServer(keepKey('file', f.id), f.id, () => client.fetch(f, onProgress));
    blob.catch(() => opened.delete(f.id));
    opened.set(f.id, blob);
    // Keep the last few only: a lecture is 15 MB an hour.
    if (opened.size > 12) opened.delete(opened.keys().next().value!);
  }
  return blob;
}
/** A file this device already has (just recorded or just chosen), also kept for opening offline. */
export const rememberFile = (id: string, blob: Blob) => {
  opened.set(id, Promise.resolve(blob));
  if (!isWaitingId(id)) void keepFile(keepKey('file', id), blob);
};

/** Course materials opened in this visit, so reading one again, or saving it after reading, does not fetch it again. */
const openedDocs = new Map<string, Promise<Blob>>();
export function openDocument(client: FilesApi, d: { id: string; size: number; mime: string }, onProgress?: (share: number) => void): Promise<Blob> {
  let blob = openedDocs.get(d.id);
  if (!blob) {
    blob = fromDeviceOrServer(keepKey('doc', d.id), d.id, () => client.fetchDocument(d, onProgress));
    blob.catch(() => openedDocs.delete(d.id));
    openedDocs.set(d.id, blob);
    if (openedDocs.size > 6) openedDocs.delete(openedDocs.keys().next().value!);
  }
  return blob;
}

const APPLE_TOUCH = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

/**
 * Saves a file to the device: into Downloads, or on an iPhone or iPad through its share sheet (Save Image, Save to Files),
 * since a home-screen app there cannot download by itself.
 */
export async function saveToDevice(blob: Blob, filename: string): Promise<void> {
  const name = filename.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(-180) || 'file';
  if (APPLE_TOUCH() && typeof navigator.canShare === 'function') {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare({ files: [file] })) {
      try {
        return await navigator.share({ files: [file] });
      } catch (e) {
        if ((e as Error).name === 'AbortError') return; // They closed the sheet.
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The name a file is saved under: its title, with the ending that opens it. */
export const saveName = (f: { title: string; filename: string }) => {
  const ext = /\.[A-Za-z0-9]{1,5}$/.exec(f.filename)?.[0] ?? '';
  return f.title.toLowerCase().endsWith(ext.toLowerCase()) ? f.title : f.title + ext;
};

/** 75 → "1:15", 3700 → "1:01:40". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const two = (n: number) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

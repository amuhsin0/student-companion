'use client';

// Calls to the API's course document and AI Tutor routes.
import { api, apiResponse } from './auth';
import { filesApi, saveToDevice } from './files';
import { isOffline } from './network';
import { addWaiting, asDoc, forgetFile, isWaitingId, keepKey, lostConnection, removeWaiting, savedUser, updateWaiting, waitingAt } from './offline-store';

export interface CourseDocument {
  id: string; courseId: string; title: string; filename: string; mime: string; size: number;
  status: 'processing' | 'ready' | 'failed'; error: string | null; pageCount: number; aiEnabled: boolean;
  createdAt: string; updatedAt: string;
  /** The person's own folder on the course it is in, if any. */
  folderId?: string | null;
  /** Still only on this device, waiting to be uploaded (its id starts with "local-"). */
  waiting?: boolean;
}
export interface DocumentText extends CourseDocument { passages: { id: string; page: number; text: string }[] }
export interface SearchHit { chunkId: string; documentId: string; courseId: string; title: string; page: number; text: string }

export type TutorMode = 'explain' | 'simple' | 'steps' | 'hints';
/** The ways the tutor can explain; their names are in the app's messages (tutor.modes). */
export const MODES: TutorMode[] = ['explain', 'simple', 'steps', 'hints'];

/** A question typed on the dashboard, handed to the AI Tutor screen to fill in (kept for this tab only). */
export const TUTOR_DRAFT_KEY = 'zanora-tutor-draft';

/** An error shaped like the API's, so the screen can show it in the reader's language. */
const fail = (message: string) => Object.assign(new Error(message), { body: { message } });

export interface Citation { n: number; chunkId: string; documentId: string; title: string; page: number; quote: string }
export interface TutorMessage { id: string; role: 'user' | 'assistant'; content: string; mode: TutorMode; citations: Citation[]; createdAt: string }
export interface TutorThread { id: string; courseId: string | null; title: string; createdAt: string; updatedAt: string }
export interface TutorThreadDetail extends TutorThread { messages: TutorMessage[] }
export interface AskResult { threadId: string; question: TutorMessage; answer: TutorMessage; grounded: boolean; searched: number; hintsOnly: boolean }
export interface AiBudget { monthlyTokens: number | null; usedThisMonth: number; resetsOn: string }

const DIRECT_BYTES = 4 * 1024 * 1024;

export function documentsApi(universityId: string, quick = false) {
  const call = <T>(path: string, method = 'GET', body?: unknown) =>
    api<T>(path, { method, universityId, quick, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  /** Sends a material now. The host takes about 4.5 MB in one request: a larger file is sent in parts, then turned into a document. */
  const uploadNow = async (courseId: string, file: File, title?: string, onProgress?: (share: number) => void) => {
    if (file.size > DIRECT_BYTES) {
      const name = title || file.name;
      const { id } = await filesApi(universityId).send({ kind: 'upload', title: name, filename: file.name, courseId }, file, onProgress, { queue: false });
      return call<CourseDocument>(`/courses/${courseId}/documents/from-upload`, 'POST', { fileId: id, ...(title ? { title } : {}) });
    }
    const form = new FormData();
    if (title) form.set('title', title);
    form.set('file', file);
    return api<CourseDocument>(`/courses/${courseId}/documents`, { method: 'POST', universityId, body: form });
  };
  /** Keeps a material on this device until it can be sent. Null where it cannot be kept. */
  const queue = async (courseId: string, file: File, title?: string): Promise<CourseDocument | null> => {
    const user = savedUser()?.id;
    if (!user) return null;
    try {
      const pdf = /\.pdf$/i.test(file.name);
      const w = await addWaiting({
        user, uni: universityId, kind: 'doc', courseId, noteId: null, folderId: null, title: (title || file.name).slice(0, 200), filename: file.name.slice(0, 200),
        mime: file.type || (pdf ? 'application/pdf' : 'text/plain'), size: file.size, durationSec: null, thumb: null,
      }, file);
      return asDoc(w);
    } catch {
      return null;
    }
  };
  return {
    /** A course's materials, with those still waiting on this device to be uploaded. */
    list: async (courseId: string) => [
      ...(await call<CourseDocument[]>(`/courses/${courseId}/documents`)),
      ...(await waitingAt({ courseId }, ['doc'])).map(asDoc),
    ],
    text: (id: string) => call<DocumentText>(`/documents/${id}/text`),
    search: (q: string, courseId?: string) => call<SearchHit[]>(`/documents/search?${new URLSearchParams({ q, ...(courseId ? { courseId } : {}) })}`),
    /**
     * Sends a material to the course. Without the internet it waits on this device instead, and comes back as a waiting
     * material (`queue: false`: fail instead, for sending what waited).
     */
    upload: async (courseId: string, file: File, title?: string, onProgress?: (share: number) => void, opts: { queue?: boolean } = {}) => {
      const mayWait = opts.queue !== false;
      if (mayWait && isOffline()) {
        const d = await queue(courseId, file, title);
        if (d) return d;
      }
      try {
        return await uploadNow(courseId, file, title, onProgress);
      } catch (e) {
        if (mayWait && lostConnection(e)) {
          const d = await queue(courseId, file, title);
          if (d) return d;
        }
        throw e;
      }
    },
    update: async (id: string, patch: { title?: string; aiEnabled?: boolean }) => {
      if (isWaitingId(id)) return asDoc(await updateWaiting(id, patch.title === undefined ? {} : { title: patch.title }));
      return call<CourseDocument>(`/documents/${id}`, 'PATCH', patch);
    },
    remove: async (id: string) => {
      if (isWaitingId(id)) return removeWaiting(id);
      await call(`/documents/${id}`, 'DELETE');
      void forgetFile(keepKey('doc', id));
    },
    /** Downloads the original file through the API (it needs the sign-in), then saves it to the device. */
    download: async (d: CourseDocument) => saveToDevice(await filesApi(universityId).fetchDocument(d), d.filename),
  };
}
export type DocumentsApi = ReturnType<typeof documentsApi>;

export function tutorApi(universityId: string) {
  const call = <T>(path: string, method = 'GET', body?: unknown) =>
    api<T>(`/tutor${path}`, { method, universityId, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return {
    status: () => call<{ ready: boolean; model: string | null }>('/status'),
    threads: () => call<TutorThread[]>('/threads'),
    thread: (id: string) => call<TutorThreadDetail>(`/threads/${id}`),
    remove: (id: string) => call(`/threads/${id}`, 'DELETE'),
    ask: (q: { threadId?: string; courseId?: string | null; question: string; mode: TutorMode }) => call<AskResult>('/ask', 'POST', q),
    /** As ask, with the words handed to onDelta as they are written. Resolves with the saved answer. */
    askStream: async (q: { threadId?: string; courseId?: string | null; question: string; mode: TutorMode }, onDelta: (text: string) => void): Promise<AskResult> => {
      const r = await apiResponse('/tutor/ask/stream', { method: 'POST', universityId, body: JSON.stringify(q) });
      if (!r.body) throw fail('The AI Tutor could not answer just now. Try again in a moment.');
      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (value) buf += decoder.decode(value, { stream: true });
        let end: number;
        while ((end = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, end);
          buf = buf.slice(end + 2);
          const event = /^event: (.+)$/m.exec(block)?.[1];
          const data = JSON.parse(/^data: (.+)$/m.exec(block)?.[1] ?? 'null');
          if (event === 'delta') onDelta(data.text);
          else if (event === 'done') return data as AskResult;
          else if (event === 'error') throw Object.assign(new Error(data.message), { status: data.status, body: data });
        }
        if (done) break;
      }
      throw fail('The connection closed before the answer finished. It may still appear in this conversation shortly.');
    },
  };
}

const MB = 1024 * 1024;
export const fileSize = (n: number) =>
  n < MB ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1024 * MB ? `${(n / MB).toFixed(1)} MB` : `${Number((n / MB / 1024).toFixed(1))} GB`;

'use client';

// Calls to the API's course document and AI Tutor routes.
import { api, apiResponse } from './auth';

export interface CourseDocument {
  id: string; courseId: string; title: string; filename: string; mime: string; size: number;
  status: 'processing' | 'ready' | 'failed'; error: string | null; pageCount: number; aiEnabled: boolean;
  createdAt: string; updatedAt: string;
}
export interface DocumentText extends CourseDocument { passages: { id: string; page: number; text: string }[] }
export interface SearchHit { chunkId: string; documentId: string; courseId: string; title: string; page: number; text: string }

export type TutorMode = 'explain' | 'simple' | 'steps' | 'hints';
export const MODES: { id: TutorMode; label: string; about: string }[] = [
  { id: 'explain', label: 'Explain', about: 'A full explanation with an example' },
  { id: 'simple', label: 'Simply', about: 'Plain words for a beginner' },
  { id: 'steps', label: 'Step by step', about: 'Numbered steps, each with its reason' },
  { id: 'hints', label: 'Hints only', about: 'Guides you without giving the answer' },
];

export interface Citation { n: number; chunkId: string; documentId: string; title: string; page: number; quote: string }
export interface TutorMessage { id: string; role: 'user' | 'assistant'; content: string; mode: TutorMode; citations: Citation[]; createdAt: string }
export interface TutorThread { id: string; courseId: string | null; title: string; createdAt: string; updatedAt: string }
export interface TutorThreadDetail extends TutorThread { messages: TutorMessage[] }
export interface AskResult { threadId: string; question: TutorMessage; answer: TutorMessage; grounded: boolean; searched: number; hintsOnly: boolean }
export interface AiBudget { monthlyTokens: number | null; usedThisMonth: number; resetsOn: string }

export function documentsApi(universityId: string) {
  const call = <T>(path: string, method = 'GET', body?: unknown) =>
    api<T>(path, { method, universityId, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return {
    list: (courseId: string) => call<CourseDocument[]>(`/courses/${courseId}/documents`),
    text: (id: string) => call<DocumentText>(`/documents/${id}/text`),
    search: (q: string, courseId?: string) => call<SearchHit[]>(`/documents/search?${new URLSearchParams({ q, ...(courseId ? { courseId } : {}) })}`),
    upload: (courseId: string, file: File, title?: string) => {
      const form = new FormData();
      if (title) form.set('title', title);
      form.set('file', file);
      return api<CourseDocument>(`/courses/${courseId}/documents`, { method: 'POST', universityId, body: form });
    },
    update: (id: string, patch: { title?: string; aiEnabled?: boolean }) => call<CourseDocument>(`/documents/${id}`, 'PATCH', patch),
    remove: (id: string) => call(`/documents/${id}`, 'DELETE'),
    /** Downloads the original file through the API (it needs the sign-in), then saves it. */
    download: async (d: CourseDocument) => {
      const r = await apiResponse(`/documents/${d.id}/file`, { universityId });
      const url = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: d.filename });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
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
      if (!r.body) throw new Error('The AI Tutor could not answer just now. Try again in a moment.');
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
      throw new Error('The connection closed before the answer finished. It may still appear in this conversation shortly.');
    },
  };
}

export const fileSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

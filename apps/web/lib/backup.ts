'use client';

// The backup file (Settings › Backup and restore): a ZIP with everything a person keeps in their study space. The API gives and
// takes the data itself (data.json.gz); the photos, recordings, materials and cover photos are added and put back here, because
// the host limits each request to about 4.5 MB.
import { api, apiResponse } from './auth';
import { coursesApi } from './courses';
import { filesApi, PART_BYTES, stubborn, type StudyFile } from './files';
import { fail } from './photo';
import { readZip, ZipWriter } from './zip';

const DATA = 'data.json.gz';
const DAMAGED = 'This is not a ZANORA backup file, or it is damaged.';

interface Listed {
  files: (Pick<StudyFile, 'id' | 'kind' | 'title' | 'filename' | 'size' | 'durationSec'> & { thumb: string | null })[];
  documents: { id: string; courseId: string; title: string; filename: string; size: number; aiEnabled: boolean }[];
  covers: string[];
}
/** How far it is: the data first, then each photo, recording and file. */
export type BackupStep = { phase: 'data' } | { phase: 'files'; n: number; total: number };
type OnStep = (s: BackupStep) => void;

const unzip = async (gz: Blob): Promise<Listed> => {
  const text = await new Response(gz.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return JSON.parse(text) as Listed;
};
const status = (e: unknown) => (e as { status?: number }).status;

export async function makeBackup(universityId: string, onStep: OnStep): Promise<{ blob: Blob; name: string }> {
  onStep({ phase: 'data' });
  const gz = await stubborn(async () => (await apiResponse('/me/backup', { universityId })).blob());
  const data = await unzip(gz);
  const files = filesApi(universityId);
  const zip = new ZipWriter();
  await zip.add(DATA, gz);
  const jobs = [
    ...data.files.map((f) => ({ name: `files/${f.id}`, get: () => files.fetch({ id: f.id, parts: Math.max(1, Math.ceil(f.size / PART_BYTES)), mime: '' }) })),
    ...data.documents.map((d) => ({ name: `documents/${d.id}`, get: () => files.fetchDocument({ ...d, mime: '' }) })),
    ...data.covers.map((id) => ({ name: `covers/${id}`, get: () => stubborn(async () => (await apiResponse(`/courses/${id}/cover`, { universityId })).blob()) })),
  ];
  for (const [i, job] of jobs.entries()) {
    onStep({ phase: 'files', n: i + 1, total: jobs.length });
    try {
      await zip.add(job.name, await job.get());
    } catch (e) {
      // Deleted on another device a moment ago: not in the backup. Anything else stops it: a backup must not miss things silently.
      if (status(e) !== 404) throw e;
    }
  }
  return { blob: zip.finish('application/octet-stream'), name: `ZANORA-backup-${new Date().toLocaleDateString('en-CA')}.zanora` };
}

export interface Restored {
  courses: number; notes: number; flashcards: number; quizzes: number; mistakes: number; files: number;
  /** Photos, recordings and materials that could not be added, and why (the last reason). */
  missed: number; reason: unknown;
}

export async function restoreBackup(universityId: string, file: Blob, onStep: OnStep): Promise<Restored> {
  onStep({ phase: 'data' });
  const zip = await readZip(file).catch(() => null);
  const gz = await zip?.get(DATA)?.();
  if (!zip || !gz) throw fail(DAMAGED);
  const data = await unzip(gz).catch(() => { throw fail(DAMAGED); });

  const form = new FormData();
  form.set('file', gz, DATA);
  const { added, send } = await api<{
    added: Omit<Restored, 'files' | 'missed' | 'reason'>;
    send: {
      files: { id: string; courseId: string | null; noteId: string | null; folderId?: string | null }[];
      documents: { id: string; courseId: string; folderId?: string | null }[];
      covers: { id: string; courseId: string }[];
    };
  }>('/me/restore', { method: 'POST', universityId, body: form });

  const files = filesApi(universityId);
  const courses = coursesApi(universityId);
  const jobs: { name: string; put: (b: Blob) => Promise<unknown> }[] = [
    // Covers first: they are small, and they are what the course list shows.
    ...send.covers.map((c) => ({ name: `covers/${c.id}`, put: (b: Blob) => stubborn(() => courses.setCover(c.courseId, b)) })),
    ...send.files.map((s) => ({
      name: `files/${s.id}`,
      put: async (b: Blob) => {
        const f = data.files.find((x) => x.id === s.id)!;
        return files.send({ kind: f.kind, title: f.title, filename: f.filename, durationSec: f.durationSec, thumb: f.thumb, courseId: s.courseId, noteId: s.noteId, folderId: s.folderId ?? null, restoreOf: s.id }, b);
      },
    })),
    ...send.documents.map((s) => ({
      name: `documents/${s.id}`,
      put: async (b: Blob) => {
        const d = data.documents.find((x) => x.id === s.id)!;
        const sent = await files.send({ kind: 'upload', title: d.title, filename: d.filename, courseId: s.courseId }, b);
        const doc = await api<{ id: string }>(`/courses/${s.courseId}/documents/from-upload`, { method: 'POST', universityId, body: JSON.stringify({ fileId: sent.id, title: d.title, aiEnabled: d.aiEnabled, restoreOf: s.id }) });
        if (s.folderId) await api(`/documents/${doc.id}/folder`, { method: 'PUT', universityId, body: JSON.stringify({ folderId: s.folderId }) }).catch(() => {});
        return doc;
      },
    })),
  ];
  const out: Restored = { ...added, files: 0, missed: 0, reason: null };
  for (const [i, job] of jobs.entries()) {
    onStep({ phase: 'files', n: i + 1, total: jobs.length });
    const blob = await zip.get(job.name)?.();
    if (!blob) continue;
    try {
      await job.put(blob);
      out.files++;
    } catch (e) {
      // 409: an earlier, interrupted restore added it already.
      if (status(e) === 409) continue;
      out.missed++;
      out.reason = e;
    }
  }
  return out;
}

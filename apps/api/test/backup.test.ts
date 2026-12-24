import type { INestApplication } from '@nestjs/common';
import { FILE_PART_BYTES, type Backup } from '@sc/schemas';
import { gunzipSync, gzipSync } from 'node:zlib';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { AUDIO, PHOTO, testConfig } from './helpers.js';
import { SEED } from './seed.js';

// The backup file: made from one account, put back into it, into the same account after its data was deleted, and into a new one.
let app: INestApplication;
let http: ReturnType<typeof request>;
let su: pg.Client;
const UNI_STUDENT = 'backup.student@a.example.edu';

const raw = (res: request.Response | NodeJS.ReadableStream, done: (e: Error | null, b: Buffer) => void) => {
  const parts: Buffer[] = [];
  (res as NodeJS.ReadableStream).on('data', (d: Buffer) => parts.push(d));
  (res as NodeJS.ReadableStream).on('end', () => done(null, Buffer.concat(parts)));
};

async function person(email: string, uni?: string) {
  const token = (await http.post('/auth/dev/login').send({ email })).body.accessToken as string;
  const space = uni ?? ((await http.get('/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].university.id as string);
  const head = (r: request.Test) => r.set('Authorization', `Bearer ${token}`).set('X-University-Id', space);
  const call = (m: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: object) => (body ? head(http[m](path)).send(body) : head(http[m](path)));
  const backup = async () => {
    const r = await head(http.get('/me/backup')).buffer(true).parse(raw as never);
    expect(r.status).toBe(200);
    return JSON.parse(gunzipSync(r.body as Buffer).toString()) as Backup;
  };
  const restore = (b: unknown) => head(http.post('/me/restore')).attach('file', gzipSync(JSON.stringify(b)), 'data.json.gz');
  const addFile = async (meta: object, bytes: Buffer) => {
    const b = await call('post', '/files', { title: 'File', filename: 'f.bin', size: bytes.length, ...meta });
    if (b.status !== 201) return b;
    for (let n = 0; n < b.body.parts; n++) await head(http.put(`/files/${b.body.id}/parts/${n}`)).attach('file', bytes.subarray(n * FILE_PART_BYTES, (n + 1) * FILE_PART_BYTES), 'part');
    return call('post', `/files/${b.body.id}/complete`);
  };
  return { call, backup, restore, addFile, space, head };
}
type Person = Awaited<ReturnType<typeof person>>;
type Titled = { id: string; title: string };

let me: Person;
let saved: Backup;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  su = new pg.Client({ connectionString: inject('superUrl') });
  await su.connect();
  for (const n of ['one', 'two', 'three']) await app.get(DbService).provisionGoogleUser(`google-backup-${n}`, `backup.${n}@gmail.com`, `Backup ${n}`, true);
  // A student of university A of this file's own: what is restored into them would change what other files' tests expect.
  await su.query(
    `WITH u AS (INSERT INTO users (id, email, display_name, updated_at) VALUES (gen_random_uuid(), '${UNI_STUDENT}', 'Backup student', now()) RETURNING id)
     INSERT INTO membership (id, university_id, user_id, role) SELECT gen_random_uuid(), $1, id, 'STUDENT' FROM u`,
    [SEED.uniA],
  );
  me = await person('backup.one@gmail.com');

  // One of everything.
  const { call } = me;
  await call('patch', '/me', { school: 'University of Duhok' });
  const dept = (await call('post', '/departments', { name: 'Physics' })).body.id;
  const c = (await call('post', '/courses', { title: 'Optics', term: 'Fall', color: 'teal', departmentId: dept, description: 'Light' })).body.id;
  const topic = (await call('post', `/courses/${c}/topics`, { title: 'Lenses' })).body.id;
  await call('post', `/courses/${c}/assessments`, { title: 'Final', type: 'final', date: day(5), time: '09:00', weightPercent: 40, topicIds: [topic] });
  await call('post', `/courses/${c}/sessions`, { kind: 'lecture', weekday: 1, start: '09:00', end: '10:00', location: 'A1' });
  await call('patch', `/planner/topics/${topic}`, { status: 'studied' });
  await call('post', `/courses/${c}/links`, { name: 'Lens video', url: 'https://youtu.be/lens' });
  await call('post', `/courses/${c}/links`, { name: 'Ray optics', url: 'https://phydemo.app/ray-optics/' });
  await me.head(http.put(`/courses/${c}/cover`)).attach('file', PHOTO, 'cover.jpg');
  await me.head(http.post(`/courses/${c}/documents`)).field('title', 'Handout').attach('file', Buffer.from('Light bends.'), 'handout.txt');
  const pc = (await call('post', '/planner/courses', { title: 'Chess', difficulty: 2 })).body.id;
  const pt = (await call('post', `/planner/courses/${pc}/topics`, { title: 'Openings' })).body.id;
  await call('post', '/planner/assessments', { courseId: pc, title: 'Tournament', type: 'project', date: day(9), topicIds: [pt] });
  await call('post', '/planner/fixed-events', { title: 'Football', kind: 'personal', weekday: 2, start: '17:00', end: '18:00' });
  await call('put', '/planner/settings', { dailyMinutes: 120, daysOff: [5] });
  const plan = (await call('get', '/planner')).body.items as { id: string }[];
  await call('patch', `/planner/items/${plan[0]!.id}`, { done: true });
  const note = (await call('post', '/library/notes', { title: 'Snell', body: 'n1 sin a = n2 sin b', courseId: c })).body.id;
  await call('post', '/library/cards', { front: 'c?', back: '3e8', courseId: c, topicId: topic });
  const quiz = (await call('post', '/library/quizzes', { title: 'Quiz', courseId: c, questions: [{ prompt: 'Light is', choices: ['fast', 'slow'], answerIndex: 0 }] })).body;
  await call('post', `/library/quizzes/${quiz.id}/attempts`, { answers: [1] });
  await call('put', '/notifications/preferences', { studyLead: 30, exams: false, quiet: { from: '23:00', to: '07:00' } });
  const test = ((await call('get', `/courses/${c}`)).body.assessments as { id: string }[])[0]!;
  expect((await call('patch', `/planner/assessments/${test.id}`, { done: true })).body.done).toBe(true);
  expect((await me.addFile({ kind: 'photo', title: 'Board', courseId: c }, PHOTO)).status).toBe(200);
  expect((await me.addFile({ kind: 'audio', title: 'Lecture', noteId: note, durationSec: 5 }, AUDIO)).status).toBe(200);
  saved = await me.backup();
});
afterAll(async () => {
  await su?.end();
  await app?.close();
});

/** What a person has, by name, without ids or times. */
async function everything(p: Person) {
  const get = async (path: string) => (await p.call('get', path)).body;
  const courses = (await get('/courses')) as (Titled & { color: string; department: string })[];
  const optics = courses.find((c) => c.title === 'Optics')!;
  const d = await get(`/courses/${optics.id}`);
  const notes = (await Promise.all(((await get('/library/notes')) as Titled[]).map((n) => get(`/library/notes/${n.id}`)))) as (Titled & { body: string; courseId: string })[];
  return {
    school: (await get('/me')).user.school,
    courses: courses.map((c) => [c.title, c.color, c.department]),
    topics: d.topics.map((t: Titled) => t.title),
    assessments: d.assessments.map((a: Titled & { date: string; weightPercent: number; topicIds: string[]; done: boolean }) => [a.title, a.date, a.weightPercent, a.topicIds.length, a.done]),
    links: ((await get(`/courses/${optics.id}/links`)) as { name: string; url: string }[]).map((l) => [l.name, l.url]),
    sessions: d.sessions.map((s: { start: string; location: string }) => [s.start, s.location]),
    planner: ((await get('/planner/courses')) as (Titled & { topics: (Titled & { status: string })[] })[]).map((c) => [c.title, c.topics.map((t) => [t.title, t.status])]).sort(),
    settings: (({ dailyMinutes, daysOff }) => ({ dailyMinutes, daysOff }))(await get('/planner/settings')),
    doneSessions: Number((await su.query('SELECT count(*) n FROM planner_item WHERE university_id = $1 AND done', [p.space])).rows[0].n),
    notes: notes.map((n) => [n.title, n.body, n.courseId === optics.id]),
    cards: ((await get('/library/cards')) as { front: string }[]).map((c) => c.front),
    quizzes: Number((await su.query('SELECT count(*) n FROM quiz_attempt a JOIN quiz_question q ON q.quiz_id = a.quiz_id WHERE a.university_id = $1', [p.space])).rows[0].n),
    mistakes: Number((await su.query('SELECT count(*) n FROM mistake WHERE university_id = $1 AND quiz_question_id IS NOT NULL', [p.space])).rows[0].n),
    notifications: await get('/notifications/preferences'),
  };
}

/** Sends the files a restore asks for, as the website does. */
async function sendFiles(p: Person, send: { files: { id: string; courseId: string | null; noteId: string | null }[]; documents: { id: string; courseId: string }[]; covers: { id: string; courseId: string }[] }) {
  for (const f of send.files) {
    const meta = saved.files.find((x) => x.id === f.id)!;
    expect((await p.addFile({ kind: meta.kind, title: meta.title, filename: meta.filename, courseId: f.courseId, noteId: f.noteId, durationSec: meta.durationSec, restoreOf: f.id }, meta.kind === 'photo' ? PHOTO : AUDIO)).status).toBe(200);
  }
  for (const d of send.documents) {
    const bytes = Buffer.from('Light bends.');
    const up = await p.addFile({ kind: 'upload', title: 'Handout', filename: 'handout.txt', courseId: d.courseId }, bytes);
    expect((await p.call('post', `/courses/${d.courseId}/documents/from-upload`, { fileId: up.body.id, title: 'Handout', aiEnabled: false, restoreOf: d.id })).status).toBe(201);
  }
  for (const c of send.covers) expect((await p.head(http.put(`/courses/${c.courseId}/cover`)).attach('file', PHOTO, 'cover')).status).toBe(200);
}

describe('backup and restore', () => {
  it('holds everything, and nobody else’s ids or the bytes', () => {
    expect(saved).toMatchObject({ app: 'zanora', version: 1, person: { displayName: 'Backup one', school: 'University of Duhok' } });
    expect(saved.notifications).toEqual({ enabled: true, studyLead: 30, exams: false, assignments: true, quietFrom: '23:00', quietTo: '07:00' });
    expect(saved.assessmentsDone).toHaveLength(1);
    expect(saved.courses).toHaveLength(1);
    expect(saved.files.map((f) => f.title).sort()).toEqual(['Board', 'Lecture']);
    expect(saved.documents.map((d) => d.title)).toEqual(['Handout']);
    expect(saved.links.map((l) => l.name).sort()).toEqual(['Lens video', 'Ray optics']);
    expect(saved.covers).toEqual([saved.courses[0]!.id]);
    expect(JSON.stringify(saved)).not.toMatch(/userId|universityId|gmail\.com/);
  });

  it('changes nothing when everything is still there', async () => {
    const before = await everything(me);
    const r = await me.restore(saved);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ added: { courses: 0, notes: 0, flashcards: 0, quizzes: 0, mistakes: 0 }, send: { files: [], documents: [], covers: [] } });
    expect(await everything(me)).toEqual(before);
  });

  it('brings back what was deleted, and keeps what is newer', async () => {
    const note = saved.notes[0]!.id;
    await me.call('patch', `/library/notes/${note}`, { body: 'Newer words' });
    const card = ((await me.call('get', '/library/cards')).body as { id: string }[])[0]!.id;
    await me.call('delete', `/library/cards/${card}`);
    const links = (await everything(me)).links;
    await me.call('delete', `/links/${saved.links[0]!.id}`);
    const r = await me.restore(saved);
    expect(r.body.added).toEqual({ courses: 0, notes: 0, flashcards: 1, quizzes: 0, mistakes: 0 });
    const now = await everything(me);
    expect(now.notes).toEqual([['Snell', 'Newer words', true]]);
    expect(now.cards).toEqual(['c?']);
    expect(now.links).toEqual(links);
    expect((await me.restore(saved)).body.added.flashcards).toBe(0);
  });

  it('fills a new account with everything, once', async () => {
    const was = await everything(me);
    const two = await person('backup.two@gmail.com');
    const r = await two.restore(saved);
    expect(r.status).toBe(200);
    expect(r.body.added).toEqual({ courses: 2, notes: 1, flashcards: 1, quizzes: 1, mistakes: 1 });
    expect(r.body.send.files).toHaveLength(2);
    await sendFiles(two, r.body.send);
    const now = await everything(two);
    expect(now).toEqual({ ...was, notes: [['Snell', 'n1 sin a = n2 sin b', true]] });
    // New ids: the first account's rows are untouched and still private to it.
    const ids = ((await two.call('get', '/courses')).body as Titled[]).map((c) => c.id);
    expect(ids).not.toContain(saved.courses[0]!.id);
    const files = (await two.call('get', `/files?courseId=${ids[0]}`)).body.files as Titled[];
    expect(files.map((f) => f.title)).toEqual(['Board']);
    expect((await two.call('get', `/courses/${ids[0]}/documents`)).body).toEqual([expect.objectContaining({ title: 'Handout', status: 'ready', aiEnabled: false })]);

    // Again: nothing twice, and no file is asked for again.
    const again = await two.restore(saved);
    expect(again.body).toEqual({ added: { courses: 0, notes: 0, flashcards: 0, quizzes: 0, mistakes: 0 }, send: { files: [], documents: [], covers: [] } });
    expect(await everything(two)).toEqual(now);
  });

  it('puts things back onto a course typed in again', async () => {
    const three = await person('backup.three@gmail.com');
    const c = (await three.call('post', '/courses', { title: 'Optics', term: 'Fall', color: 'rose' })).body.id;
    await three.call('post', `/courses/${c}/topics`, { title: 'Lenses' });
    const r = await three.restore(saved);
    expect(r.body.added.courses).toBe(1); // Only the planner's own.
    const d = (await three.call('get', `/courses/${c}`)).body;
    expect(d).toMatchObject({ color: 'rose', topics: [{ title: 'Lenses' }], assessments: [{ title: 'Final' }] });
    expect(((await three.call('get', '/planner/courses')).body as Titled[]).find((x) => x.id === c)).toMatchObject({ topics: [{ title: 'Lenses', status: 'studied' }] });
    expect(((await three.call('get', '/library/notes')).body as { courseId: string }[])[0]!.courseId).toBe(c);
  });

  it('in a university, brings back the person’s own things and leaves its courses alone', async () => {
    const student = await person(UNI_STUDENT, SEED.uniA);
    const r = await student.restore(saved);
    expect(r.status).toBe(200);
    expect(r.body.send).toMatchObject({ documents: [], covers: [] });
    expect(r.body.send.files.map((f: { noteId: string | null }) => !!f.noteId)).toEqual([true]);
    expect(((await student.call('get', '/library/notes')).body as Titled[]).map((n) => n.title)).toContain('Snell');
    expect(((await student.call('get', '/courses')).body as Titled[]).map((c) => c.title)).not.toContain('Optics');
    const b = await student.backup();
    expect(b.courses).toEqual([]);
    expect(b.notes.map((n) => n.title)).toContain('Snell');
  });

  it('refuses files that are not a backup, or were changed into nonsense', async () => {
    const bad = async (b: unknown) => {
      const r = await me.restore(b);
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/not a ZANORA backup/);
    };
    await bad({ hello: 'world' });
    await bad({ ...saved, version: 2 });
    await bad({ ...saved, notes: [{ ...saved.notes[0]!, title: '' }] });
    await bad({ ...saved, courses: [{ ...saved.courses[0]!, difficulty: 99 }] });
    await bad({ ...saved, links: [{ ...saved.links[0]!, url: 'javascript:alert(1)' }] });
    expect((await me.head(http.post('/me/restore')).attach('file', Buffer.from('not gzip'), 'x')).status).toBe(400);
    expect((await me.call('post', '/me/restore')).status).toBe(400);
    expect((await me.call('get', '/me/export')).status).toBe(404);
  });
});

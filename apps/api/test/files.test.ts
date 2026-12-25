import type { INestApplication } from '@nestjs/common';
import { FILE_PART_BYTES } from '@sc/schemas';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { AUDIO, PHOTO, testConfig, THUMB } from './helpers.js';
import { makePdf } from './make-pdf.js';
import { SEED } from './seed.js';

// Course colours, optional codes and cover photos; the departments of a personal space; and a person's own photos and recordings.
let app: INestApplication;
let http: ReturnType<typeof request>;
let su: pg.Client;

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
async function person(email: string, uni?: string, mfa = false) {
  const token = (await http.post('/auth/dev/login').send({ email, mfa })).body.accessToken as string;
  const space = uni ?? ((await http.get('/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].university.id as string);
  const head = (r: request.Test) => r.set('Authorization', `Bearer ${token}`).set('X-University-Id', space);
  const call = (m: Method, path: string, body?: object) => {
    const r = head(http[m](path));
    return body ? r.send(body) : r;
  };
  const send = (m: 'post' | 'put', path: string, bytes: Buffer, name = 'file.bin') => head(http[m](path)).attach('file', bytes, name);
  const bytes = (path: string) => head(http.get(path)).buffer(true).parse((res, done) => {
    const parts: Buffer[] = [];
    res.on('data', (d: Buffer) => parts.push(d));
    res.on('end', () => done(null, Buffer.concat(parts)));
  });
  /** Announces a file, sends every part and completes it, as the website does. */
  const add = async (meta: object, file: Buffer) => {
    const b = await call('post', '/files', { title: 'File', filename: 'file.bin', size: file.length, ...meta });
    if (b.status !== 201) return b;
    for (let n = 0; n < b.body.parts; n++) {
      const p = await send('put', `/files/${b.body.id}/parts/${n}`, file.subarray(n * FILE_PART_BYTES, (n + 1) * FILE_PART_BYTES));
      if (p.status !== 200) return p;
    }
    return call('post', `/files/${b.body.id}/complete`);
  };
  return { call, send, bytes, add, space };
}
type Person = Awaited<ReturnType<typeof person>>;

let me: Person;
let other: Person;

beforeAll(async () => {
  app = await createApp(testConfig({ STORAGE_PER_PERSON_MB: '30' }));
  await app.init();
  http = request(app.getHttpServer());
  su = new pg.Client({ connectionString: inject('superUrl') });
  await su.connect();
  await app.get(DbService).provisionGoogleUser('google-files', 'files@gmail.com', 'Files', true);
  await app.get(DbService).provisionGoogleUser('google-files-2', 'files.two@gmail.com', 'Files Two', true);
  me = await person('files@gmail.com');
  other = await person('files.two@gmail.com');
});
afterAll(async () => {
  await su?.end();
  await app?.close();
});

describe('courses: colour, optional code, cover photo', () => {
  let id = '';

  it('needs no code, and keeps the colour', async () => {
    const r = await me.call('post', '/courses', { title: 'Electronic Circuits', term: '2026 Fall', color: 'teal' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ code: null, title: 'Electronic Circuits', color: 'teal', coverAt: null });
    id = r.body.id;
    // Two courses without a code do not clash; two with the same one in a term do.
    expect((await me.call('post', '/courses', { title: 'Drawing', term: '2026 Fall', code: '' })).body).toMatchObject({ code: null, color: null });
    expect((await me.call('post', '/courses', { title: 'Maths', term: '2026 Fall', code: 'ma1' })).body.code).toBe('MA1');
    expect((await me.call('patch', `/courses/${id}`, { code: 'MA1' })).status).toBe(409);
    expect((await me.call('post', '/courses', { title: 'x', term: 'y', color: 'url(evil)' })).status).toBe(400);
  });

  it('can be edited, and its code taken away again', async () => {
    expect((await me.call('patch', `/courses/${id}`, { code: 'ee321', color: 'rose' })).body).toMatchObject({ code: 'EE321', color: 'rose' });
    expect((await me.call('patch', `/courses/${id}`, { title: 'Electronic Circuits II' })).body).toMatchObject({ code: 'EE321', color: 'rose', title: 'Electronic Circuits II' });
    expect((await me.call('patch', `/courses/${id}`, { code: null })).body.code).toBeNull();
    expect((await me.call('patch', `/courses/${id}`, { title: 'Electronic Circuits' })).body.title).toBe('Electronic Circuits');
  });

  it('keeps a cover photo, checked by its content', async () => {
    expect((await me.send('put', `/courses/${id}/cover`, Buffer.from('<svg onload=alert(1)>'), 'x.jpg')).status).toBe(415);
    const r = await me.send('put', `/courses/${id}/cover`, PHOTO, 'sunset.png');
    expect(r.status).toBe(200);
    expect(r.body.coverAt).toBeTruthy();
    const got = await me.bytes(`/courses/${id}/cover`);
    expect(got.headers['content-type']).toBe('image/jpeg');
    expect(Buffer.compare(got.body as Buffer, PHOTO)).toBe(0);
    expect((await me.send('put', `/courses/${id}/cover`, PHOTO)).status).toBe(200);
    expect((await other.call('get', `/courses/${id}/cover`)).status).toBe(404);
    expect((await other.send('put', `/courses/${id}/cover`, PHOTO)).status).toBe(404);
    expect((await me.call('delete', `/courses/${id}/cover`)).body.coverAt).toBeNull();
    expect((await me.call('get', `/courses/${id}/cover`)).status).toBe(404);
  });

  it('names plans by the course title, and renames sessions already done when the title changes', async () => {
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await me.call('post', `/courses/${id}/assessments`, { title: 'next final', type: 'final', date: soon });
    const titles = async () => ((await me.call('get', '/planner')).body.items as { id: string; title: string }[]).filter((i) => /next final/.test(i.title));
    const first = await titles();
    expect(first.length).toBeGreaterThan(0);
    for (const t of first) expect(t.title).toContain('Electronic Circuits next final');
    expect((await me.call('patch', `/planner/items/${first[0]!.id}`, { done: true })).status).toBe(200);
    await me.call('patch', `/courses/${id}`, { title: 'Power Circuits', code: 'EE321' });
    const after = await titles();
    expect(after.find((t) => t.id === first[0]!.id)?.title).toContain('Power Circuits next final');
    for (const t of after) expect(t.title).not.toMatch(/Electronic|EE321/);
    await me.call('patch', `/courses/${id}`, { title: 'Electronic Circuits', code: null });
  });
});

describe('my school and departments', () => {
  it('saves the school or university', async () => {
    expect((await me.call('patch', '/me', { school: '  University of Duhok ' })).body.school).toBe('University of Duhok');
    expect((await me.call('get', '/me')).body.user.school).toBe('University of Duhok');
    expect((await me.call('patch', '/me', { school: '' })).body.school).toBeNull();
    await me.call('patch', '/me', { school: 'University of Duhok' });
  });

  it('adds departments by name, puts courses in them, and removes them without touching the courses', async () => {
    const d = await me.call('post', '/departments', { name: 'Electrical Engineering' });
    expect(d.status).toBe(201);
    expect((await me.call('post', '/departments', { name: 'Electrical Engineering' })).status).toBe(409);
    const ar = await me.call('post', '/departments', { name: 'هندسة الكهرباء' });
    expect(ar.status).toBe(201);
    const c = await me.call('post', '/courses', { title: 'Signals', term: '2026 Fall', departmentId: d.body.id });
    const listed = async () => ((await me.call('get', '/courses')).body as { id: string; department: string | null }[]).find((x) => x.id === c.body.id);
    expect((await listed())!.department).toBe('Electrical Engineering');
    expect((await other.call('delete', `/departments/${d.body.id}`)).status).toBe(404);
    expect((await me.call('delete', `/departments/${d.body.id}`)).status).toBe(204);
    expect((await listed())!.department).toBeNull();
    expect(((await me.call('get', '/departments')).body as { name: string }[]).map((x) => x.name)).toEqual(['هندسة الكهرباء']);
  });

  it('in a university, departments need a code and cannot be removed here', async () => {
    const admin = await person(SEED.emails.adminA, SEED.uniA, true);
    expect((await admin.call('post', '/departments', { name: 'No code' })).status).toBe(400);
    expect((await admin.call('delete', `/departments/${SEED.deptA}`)).status).toBe(403);
  });
});

describe('photos and voice recordings', () => {
  let course = '';
  let note = '';

  beforeAll(async () => {
    course = (await me.call('post', '/courses', { title: 'Physics', term: '2026 Fall' })).body.id;
    note = (await me.call('post', '/library/notes', { title: 'Optics', body: 'Lenses' })).body.id;
  });

  it('keeps a photo on a course, with its preview', async () => {
    const r = await me.add({ kind: 'photo', title: 'Board', filename: 'IMG 1.PNG', courseId: course, thumb: THUMB.toString('base64') }, PHOTO);
    expect(r.status).toBe(200);
    // The name ends in what the file really is.
    expect(r.body).toMatchObject({ kind: 'photo', title: 'Board', filename: 'IMG 1.jpg', mime: 'image/jpeg', size: PHOTO.length, courseId: course, noteId: null });
    expect(r.body.thumb).toMatch(/^data:image\/jpeg;base64,/);
    const list = (await me.call('get', `/files?courseId=${course}`)).body;
    expect(list.files.map((f: { title: string }) => f.title)).toEqual(['Board']);
    expect(list.storage.limit).toBe(30 * 1024 * 1024);
    expect(list.storage.used).toBeGreaterThanOrEqual(PHOTO.length);
  });

  it('keeps a long recording on a note, sent in parts and fetched back exactly', async () => {
    const long = Buffer.concat([AUDIO, randomBytes(FILE_PART_BYTES * 2)]);
    const r = await me.add({ kind: 'audio', title: 'Lecture 3', filename: 'lecture.webm', noteId: note, durationSec: 1800 }, long);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ mime: 'audio/webm', parts: 3, durationSec: 1800, noteId: note });
    const parts = await Promise.all([0, 1, 2].map((n) => me.bytes(`/files/${r.body.id}/parts/${n}`)));
    expect(Buffer.compare(Buffer.concat(parts.map((p) => p.body as Buffer)), long)).toBe(0);
    expect((await me.call('get', `/files/${r.body.id}/parts/3`)).status).toBe(404);

    expect((await me.call('patch', `/files/${r.body.id}`, { title: 'Refraction' })).body.title).toBe('Refraction');
    // Private: nobody else can list, open, rename or delete it.
    expect((await other.call('get', `/files?noteId=${note}`)).body.files).toEqual([]);
    expect((await other.call('get', `/files/${r.body.id}/parts/0`)).status).toBe(404);
    expect((await other.call('patch', `/files/${r.body.id}`, { title: 'x' })).status).toBe(404);
    expect((await other.call('delete', `/files/${r.body.id}`)).status).toBe(404);
    expect((await other.call('post', '/files', { kind: 'audio', title: 'x', filename: 'x', size: 10, noteId: note })).status).toBe(404);
    expect((await other.call('post', '/files', { kind: 'photo', title: 'x', filename: 'x', size: 10, courseId: course })).status).toBe(404);

    expect((await me.call('delete', `/files/${r.body.id}`)).status).toBe(204);
    expect(Number((await su.query('SELECT count(*) n FROM study_file_part WHERE file_id = $1', [r.body.id])).rows[0].n)).toBe(0);
  });

  it('refuses what is not a photo or a recording, missing parts and wrong sizes', async () => {
    expect((await me.add({ kind: 'photo', courseId: course }, Buffer.from('<script>alert(1)</script>'))).status).toBe(415);
    expect((await me.add({ kind: 'audio', courseId: course }, PHOTO)).status).toBe(415);
    expect((await me.call('post', '/files', { kind: 'photo', title: 'x', filename: 'x', size: 16 * 1024 * 1024, courseId: course })).status).toBe(413);
    expect((await me.call('post', '/files', { kind: 'photo', title: 'x', filename: 'x', size: 10 })).status).toBe(400);
    expect((await me.call('post', '/files', { kind: 'photo', title: 'x', filename: 'x', size: 10, courseId: course, noteId: note })).status).toBe(400);
    const b = (await me.call('post', '/files', { kind: 'audio', title: 'x', filename: 'x', size: AUDIO.length, courseId: course })).body;
    expect((await me.call('post', `/files/${b.id}/complete`)).status).toBe(400);
    expect((await me.send('put', `/files/${b.id}/parts/0`, Buffer.concat([AUDIO, AUDIO]))).status).toBe(400);
    expect((await me.send('put', `/files/${b.id}/parts/1`, AUDIO)).status).toBe(400);
    // A half-sent file is not shown.
    expect((await me.call('get', `/files?courseId=${course}`)).body.files).toHaveLength(1);
  });

  it('keeps a PDF made from photos, private and with a picture of its first page', async () => {
    const pdf = Buffer.concat([makePdf(['Homework']), Buffer.alloc(FILE_PART_BYTES, 32)]);
    const r = await me.add({ kind: 'pdf', title: 'Homework 3', filename: 'Homework 3.pdf', courseId: course, thumb: THUMB.toString('base64') }, pdf);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ kind: 'pdf', title: 'Homework 3', mime: 'application/pdf', size: pdf.length, parts: 2 });
    expect(r.body.thumb).toMatch(/^data:image\/jpeg;base64,/);
    expect((await me.call('get', `/files?courseId=${course}`)).body.files.map((f: { kind: string }) => f.kind).sort()).toEqual(['pdf', 'photo']);
    // Not one of the course's materials.
    expect((await me.call('get', `/courses/${course}/documents`)).body).toHaveLength(0);
    const parts = await Promise.all([0, 1].map((n) => me.bytes(`/files/${r.body.id}/parts/${n}`)));
    expect(Buffer.compare(Buffer.concat(parts.map((p) => p.body as Buffer)), pdf)).toBe(0);
    expect((await other.call('get', `/files/${r.body.id}/parts/0`)).status).toBe(404);
    // In a folder it counts like the others.
    const folder = (await me.call('post', `/courses/${course}/folders`, { name: 'Homework' })).body.id;
    expect((await me.call('patch', `/files/${r.body.id}`, { folderId: folder })).body.folderId).toBe(folder);
    expect((await me.call('get', `/courses/${course}/folders`)).body.find((x: { id: string }) => x.id === folder).count).toBe(1);
    // By its content, not its name; and no larger than 30 MB.
    const not = await me.add({ kind: 'pdf', courseId: course }, PHOTO);
    expect([not.status, not.body.message]).toEqual([415, 'This is not a PDF file']);
    expect((await me.add({ kind: 'photo', courseId: course }, pdf.subarray(0, 2000))).status).toBe(415);
    const large = await me.call('post', '/files', { kind: 'pdf', title: 'x', filename: 'x', size: 30 * 1024 * 1024 + 1, courseId: course });
    expect([large.status, large.body.message]).toEqual([413, 'PDFs can be up to 30 MB']);
    expect((await me.call('delete', `/files/${r.body.id}`)).status).toBeLessThan(300);
    await me.call('delete', `/folders/${folder}`);
  });

  it('stops at the person’s storage limit, and clears uploads that were never finished', async () => {
    const r = await me.call('post', '/files', { kind: 'audio', title: 'x', filename: 'x', size: 31 * 1024 * 1024, courseId: course });
    expect(r.status).toBe(413);
    expect(r.body.code).toBe('storage_full');
    await me.call('post', '/files', { kind: 'audio', title: 'Half', filename: 'x', size: 25 * 1024 * 1024, courseId: course });
    expect((await me.call('post', '/files', { kind: 'audio', title: 'x', filename: 'x', size: 10 * 1024 * 1024, courseId: course })).status).toBe(413);
    await su.query(`UPDATE study_file SET created_at = now() - interval '2 days' WHERE status = 'uploading'`);
    const again = await me.call('post', '/files', { kind: 'audio', title: 'x', filename: 'x', size: 10 * 1024 * 1024, courseId: course });
    expect(again.status).toBe(201);
    await me.call('delete', `/files/${again.body.id}`);
  });

  it('takes a course material in parts, and gives it back in parts', async () => {
    const text = Buffer.from('Light bends at a surface. '.repeat(160_000));
    const b = (await me.call('post', '/files', { kind: 'upload', title: 'Optics', filename: 'optics.txt', size: text.length, courseId: course })).body;
    for (let n = 0; n < b.parts; n++) expect((await me.send('put', `/files/${b.id}/parts/${n}`, text.subarray(n * FILE_PART_BYTES, (n + 1) * FILE_PART_BYTES))).status).toBe(200);
    expect((await me.call('post', `/files/${b.id}/complete`)).status).toBe(200);
    // Not one of their photos or recordings.
    expect((await me.call('get', `/files?courseId=${course}`)).body.files).toHaveLength(1);
    const d = await me.call('post', `/courses/${course}/documents/from-upload`, { fileId: b.id, title: 'Optics' });
    expect(d.status).toBe(201);
    expect(d.body).toMatchObject({ title: 'Optics', filename: 'optics.txt', status: 'ready', size: text.length });
    const got = [];
    for (let n = 0; n * FILE_PART_BYTES < text.length; n++) got.push((await me.bytes(`/documents/${d.body.id}/parts/${n}`)).body as Buffer);
    expect(Buffer.compare(Buffer.concat(got), text)).toBe(0);
    expect((await other.call('get', `/documents/${d.body.id}/parts/0`)).status).toBe(404);
    expect(Number((await su.query('SELECT count(*) n FROM study_file WHERE id = $1', [b.id])).rows[0].n)).toBe(0);
    await me.call('delete', `/documents/${d.body.id}`);
  });

  it('a student in a university can keep their own on an enrolled course, seen by nobody else', async () => {
    const admin = await person(SEED.emails.adminA, SEED.uniA, true);
    const student = await person(SEED.emails.studentA6, SEED.uniA);
    const c = (await admin.call('post', '/courses', { title: 'Shared', term: '2026 Fall' })).body.id;
    await admin.call('post', `/courses/${c}/enrollments`, { emails: [SEED.emails.studentA6] });
    expect((await student.add({ kind: 'photo', courseId: c }, PHOTO)).status).toBe(200);
    expect((await student.call('get', `/files?courseId=${c}`)).body.files).toHaveLength(1);
    expect((await admin.call('get', `/files?courseId=${c}`)).body.files).toHaveLength(0);
    // Students see the cover but cannot set it, or add materials.
    expect((await student.send('put', `/courses/${c}/cover`, PHOTO)).status).toBe(403);
    expect((await student.call('post', '/files', { kind: 'upload', title: 'x', filename: 'x.txt', size: 5, courseId: c })).status).toBe(403);
    await admin.send('put', `/courses/${c}/cover`, PHOTO);
    expect((await student.call('get', `/courses/${c}/cover`)).status).toBe(200);
    await admin.call('delete', `/courses/${c}/enrollments/${SEED.studentA6}`);
  });

  it('has one storage for everything, over all their spaces and not divided by course', async () => {
    const use = async (p: Person) => (await p.call('get', '/files/storage')).body as { used: number; limit: number; kinds: { kind: string; files: number; size: number }[] };
    const sum = (u: { kinds: { size: number }[] }) => u.kinds.reduce((n, k) => n + k.size, 0);
    const before = await use(me);
    expect(before.limit).toBe(30 * 1024 * 1024);
    expect(before.used).toBe(sum(before));
    const theirs = await use(other);
    // The same person in a university too: a photo they keep there counts against the same storage.
    const admin = await person(SEED.emails.adminA, SEED.uniA, true);
    await su.query(`INSERT INTO membership (id, user_id, university_id, role) SELECT gen_random_uuid(), id, $1, 'STUDENT' FROM users WHERE email = 'files@gmail.com'`, [SEED.uniA]);
    const c = (await admin.call('post', '/courses', { title: 'Second space', term: '2026 Fall' })).body.id;
    expect((await admin.call('post', `/courses/${c}/enrollments`, { emails: ['files@gmail.com'] })).status).toBeLessThan(300);
    const there = await person('files@gmail.com', SEED.uniA);
    expect((await there.add({ kind: 'photo', courseId: c }, PHOTO)).status).toBe(200);
    const after = await use(me);
    expect(after.used).toBe(before.used + PHOTO.length);
    expect(await use(there)).toEqual(after);
    expect((await me.call('get', `/files?courseId=${course}`)).body.storage).toEqual({ used: after.used, limit: after.limit });
    // Course materials: their own space's are theirs, a university's are not.
    const doc = await me.send('post', `/courses/${course}/documents`, Buffer.from('Light bends.'), 'light.txt');
    expect(doc.status).toBe(201);
    expect((await use(me)).kinds).toContainEqual({ kind: 'material', files: 1, size: 12 });
    expect((await admin.send('post', `/courses/${c}/documents`, Buffer.from('Of the university.'), 'uni.txt')).status).toBe(201);
    expect((await use(there)).used).toBe(after.used + 12);
    // Nobody else's changes.
    expect(await use(other)).toEqual(theirs);
    await me.call('delete', `/documents/${doc.body.id}`);
    await admin.call('delete', `/courses/${c}/enrollments/${(await su.query("SELECT id FROM users WHERE email = 'files@gmail.com'")).rows[0].id}`);
    await su.query(`DELETE FROM study_file WHERE course_id = $1`, [c]);
    await su.query(`DELETE FROM membership WHERE university_id = $1 AND user_id = (SELECT id FROM users WHERE email = 'files@gmail.com')`, [SEED.uniA]);
  });

  it('refuses new files when the whole database is full', async () => {
    const full = await createApp(testConfig({ STORAGE_TOTAL_MB: '1' }));
    await full.init();
    try {
      const h = request(full.getHttpServer());
      const token = (await h.post('/auth/dev/login').send({ email: 'files@gmail.com' })).body.accessToken;
      const r = await h.post('/files').set('Authorization', `Bearer ${token}`).set('X-University-Id', me.space).send({ kind: 'photo', title: 'x', filename: 'x', size: 10, courseId: course });
      expect(r.status).toBe(413);
      expect(r.body.message).toMatch(/app’s storage is full/);
    } finally {
      await full.close();
    }
  });
});

describe('the AI Tutor switched off', () => {
  it('has no tutor routes', async () => {
    expect((await me.call('get', '/tutor/status')).status).toBe(404);
    expect((await me.call('post', '/tutor/ask', { question: 'What is light?', mode: 'explain' })).status).toBe(404);
  });
});

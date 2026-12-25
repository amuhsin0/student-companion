import type { INestApplication } from '@nestjs/common';
import { FILE_PART_BYTES } from '@sc/schemas';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { Bucket } from '../src/files/bucket.js';
import { FileStore } from '../src/files/file-store.js';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { fakeBucket } from './fake-bucket.js';
import { AUDIO, PHOTO, testConfig } from './helpers.js';

// Photos, recordings and course materials in file storage (an S3 bucket): put there, read back, deleted with everything that
// used them, moved out of the database, and stopped before the host's monthly download limit.
let s3: Awaited<ReturnType<typeof fakeBucket>>;
let su: pg.Client;
let app: INestApplication;
const apps: INestApplication[] = [];
const CRON = 'c'.repeat(40);

const start = async (env: Record<string, string> = {}) => {
  const a = await createApp(testConfig({ ...s3.env, CRON_SECRET: CRON, ...env }));
  await a.init();
  apps.push(a);
  return a;
};
const n = async (sql: string, ...args: unknown[]) => Number((await su.query(`SELECT count(*) n FROM ${sql}`, args)).rows[0].n);
const keyOf = async (file: string, part = 0) => (await su.query('SELECT object_key k, bytes FROM study_file_part WHERE file_id = $1 AND n = $2', [file, part])).rows[0] as { k: string | null; bytes: Buffer | null };
const sweep = (a = app) => a.get(FileStore).sweep();
const tick = async (a = app) => (await request(a.getHttpServer()).post('/cron/tick').set('Authorization', `Bearer ${CRON}`)).body as { filesMoved: number; filesCleared: number };

async function person(email: string, a = app) {
  const http = request(a.getHttpServer());
  const token = (await http.post('/auth/dev/login').send({ email })).body.accessToken as string;
  const space = (await http.get('/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].university.id as string;
  const head = (r: request.Test) => r.set('Authorization', `Bearer ${token}`).set('X-University-Id', space);
  const call = (m: 'get' | 'post' | 'delete', path: string, body?: object) => (body ? head(http[m](path)).send(body) : head(http[m](path)));
  const put = (path: string, bytes: Buffer) => head(http.put(path)).attach('file', bytes, 'part');
  const bytes = (path: string) => head(http.get(path)).buffer(true).parse((res, done) => {
    const parts: Buffer[] = [];
    res.on('data', (d: Buffer) => parts.push(d));
    res.on('end', () => done(null, Buffer.concat(parts)));
  });
  const add = async (meta: object, file: Buffer) => {
    const b = await call('post', '/files', { title: 'File', filename: 'file.bin', size: file.length, ...meta });
    if (b.status !== 201) return b;
    for (let i = 0; i < b.body.parts; i++) {
      const p = await put(`/files/${b.body.id}/parts/${i}`, file.subarray(i * FILE_PART_BYTES, (i + 1) * FILE_PART_BYTES));
      if (p.status !== 200) return p;
    }
    return call('post', `/files/${b.body.id}/complete`);
  };
  const course = async (title: string) => (await call('post', '/courses', { title, term: '2026 Fall' })).body.id as string;
  return { call, put, bytes, add, course, space };
}
type Person = Awaited<ReturnType<typeof person>>;
let me: Person;
let other: Person;

beforeAll(async () => {
  s3 = await fakeBucket();
  su = new pg.Client({ connectionString: inject('superUrl') });
  await su.connect();
  app = await start();
  await app.get(DbService).provisionGoogleUser('google-store', 'store@gmail.com', 'Store', true);
  await app.get(DbService).provisionGoogleUser('google-store-2', 'store.two@gmail.com', 'Store Two', true);
  me = await person('store@gmail.com');
  other = await person('store.two@gmail.com');
});
beforeEach(() => {
  Object.assign(s3.state, { down: false, damage: false });
});
afterAll(async () => {
  // The tests share one database, and the other files' tests have no bucket: what was moved out goes back.
  for (const [table, where] of [['study_file_part', 'object_key'], ['document_file', 'object_key']] as const) {
    for (const { k } of (await su.query(`SELECT ${where} k FROM ${table} WHERE ${where} IS NOT NULL`)).rows) {
      await su.query(`UPDATE ${table} SET object_key = NULL, bytes = $2 WHERE object_key = $1`, [k, s3.objects.get(k)]);
    }
  }
  await su.query('DELETE FROM stored_object');
  await su.query('DELETE FROM download_month');
  await su.end();
  await Promise.all(apps.map((a) => a.close()));
  await s3.close();
});

describe('keeping files in file storage', () => {
  let course = '';
  beforeAll(async () => {
    course = await me.course('Storage');
  });

  it('keeps the bytes there and only the list in the database, and gives them back exactly', async () => {
    const long = Buffer.concat([AUDIO, randomBytes(FILE_PART_BYTES * 2)]);
    const r = await me.add({ kind: 'audio', title: 'Lecture', filename: 'x.bin', courseId: course }, long);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ mime: 'audio/webm', filename: 'x.webm', parts: 3 });
    for (const i of [0, 1, 2]) {
      const row = await keyOf(r.body.id, i);
      expect(row.bytes).toBeNull();
      expect(s3.objects.get(row.k!)!.equals(long.subarray(i * FILE_PART_BYTES, (i + 1) * FILE_PART_BYTES))).toBe(true);
      // The name in the bucket says nothing about whose it is.
      expect(row.k).toMatch(/^files\/[0-9a-f-]{36}$/);
      expect(await n('stored_object WHERE key = $1 AND delete_after IS NULL', row.k)).toBe(1);
    }
    const parts = await Promise.all([0, 1, 2].map((i) => me.bytes(`/files/${r.body.id}/parts/${i}`)));
    expect(Buffer.concat(parts.map((p) => p.body as Buffer)).equals(long)).toBe(true);
    expect((await other.call('get', `/files/${r.body.id}/parts/0`)).status).toBe(404);

    const list = (await me.call('get', `/files?courseId=${course}`)).body;
    // All of the 5 GB is theirs, for one course or for many.
    expect(list.storage).toEqual({ used: long.length, limit: 5 * 1024 * 1024 * 1024 });

    expect((await me.call('delete', `/files/${r.body.id}`)).status).toBe(204);
    expect(await sweep()).toBe(3);
    expect(s3.objects.size).toBe(0);
    expect(await n('stored_object')).toBe(0);
  });

  it('replaces a part that is sent again, and still checks what the file is', async () => {
    const b = (await me.call('post', '/files', { kind: 'photo', title: 'x', filename: 'x', size: PHOTO.length, courseId: course })).body;
    expect((await me.put(`/files/${b.id}/parts/0`, Buffer.alloc(PHOTO.length, 1))).status).toBe(200);
    expect((await me.call('post', `/files/${b.id}/complete`)).status).toBe(415);
    const first = (await keyOf(b.id)).k!;
    expect((await me.put(`/files/${b.id}/parts/0`, PHOTO)).status).toBe(200);
    expect((await me.call('post', `/files/${b.id}/complete`)).body.mime).toBe('image/jpeg');
    expect((await keyOf(b.id)).k).not.toBe(first);
    expect(await sweep()).toBe(1);
    expect([...s3.objects.keys()]).toEqual([(await keyOf(b.id)).k]);
    expect((await me.bytes(`/files/${b.id}/parts/0`)).body.equals(PHOTO)).toBe(true);
  });

  it('keeps course materials there, and opens them in parts or whole', async () => {
    const book = Buffer.from('Optics is the study of light. '.repeat(120_000));
    const up = await me.add({ kind: 'upload', title: 'Book', filename: 'book.txt', courseId: course }, book);
    expect(up.status).toBe(200);
    const d = await me.call('post', `/courses/${course}/documents/from-upload`, { fileId: up.body.id, title: 'Book' });
    expect(d.status).toBe(201);
    const row = (await su.query('SELECT object_key k, bytes FROM document_file WHERE document_id = $1', [d.body.id])).rows[0];
    expect(row.bytes).toBeNull();
    expect(s3.objects.get(row.k)!.equals(book)).toBe(true);
    s3.state.ranges.length = 0;
    const parts = await Promise.all([0, 1].map((i) => me.bytes(`/documents/${d.body.id}/parts/${i}`)));
    expect(Buffer.concat(parts.map((p) => p.body as Buffer)).equals(book)).toBe(true);
    expect(s3.state.ranges.sort()).toEqual([`bytes=${FILE_PART_BYTES}-${book.length - 1}`, `bytes=0-${FILE_PART_BYTES - 1}`].sort());
    expect((await me.bytes(`/documents/${d.body.id}/file`)).body.equals(book)).toBe(true);
    // The upload's own parts go; the material stays.
    await sweep();
    expect(s3.objects.has(row.k)).toBe(true);
    expect((await me.call('delete', `/documents/${d.body.id}`)).status).toBe(200);
    await sweep();
    expect(s3.objects.has(row.k)).toBe(false);
  });

  it('puts nothing away for someone who may not add it', async () => {
    const before = s3.objects.size;
    const token = await other.call('post', `/courses/${course}/documents`);
    expect(token.status).toBeGreaterThanOrEqual(400);
    const b = (await me.call('post', '/files', { kind: 'photo', title: 'x', filename: 'x', size: PHOTO.length, courseId: course })).body;
    expect((await other.put(`/files/${b.id}/parts/0`, PHOTO)).status).toBe(404);
    expect((await me.put(`/files/${b.id}/parts/0`, AUDIO)).status).toBe(400);
    expect(s3.objects.size).toBe(before);
  });

  it('deletes the objects with a note, and with the account', async () => {
    const note = (await me.call('post', '/library/notes', { title: 'N', body: 'b' })).body.id;
    const key = (await keyOf((await me.add({ kind: 'audio', noteId: note }, AUDIO)).body.id)).k!;
    expect(s3.objects.has(key)).toBe(true);
    expect((await me.call('delete', `/library/notes/${note}`)).status).toBeLessThan(300);
    await sweep();
    expect(s3.objects.has(key)).toBe(false);

    await app.get(DbService).provisionGoogleUser('google-store-3', 'store.three@gmail.com', 'Three', true);
    const leaver = await person('store.three@gmail.com');
    const c = await leaver.course('Mine');
    const p = (await keyOf((await leaver.add({ kind: 'photo', courseId: c }, PHOTO)).body.id)).k!;
    expect(s3.objects.has(p)).toBe(true);
    expect((await leaver.call('delete', '/me', { confirm: 'store.three@gmail.com' })).status).toBe(204);
    await sweep();
    expect(s3.objects.has(p)).toBe(false);
    expect(await n('stored_object WHERE key = $1', p)).toBe(0);
  });

  it('clears up an object whose row was never saved, but not before a day has passed', async () => {
    const kept = await app.get(FileStore).keep(PHOTO);
    expect(s3.objects.has(kept.objectKey!)).toBe(true);
    await sweep();
    expect(s3.objects.has(kept.objectKey!)).toBe(true);
    await su.query(`UPDATE stored_object SET delete_after = now() - interval '1 second' WHERE key = $1`, [kept.objectKey]);
    // While the storage does not answer, nothing is forgotten; it is tried again ten minutes later.
    s3.state.down = true;
    expect(await sweep()).toBe(0);
    expect(await n(`stored_object WHERE key = $1 AND delete_after > now() + interval '9 minutes'`, kept.objectKey)).toBe(1);
    s3.state.down = false;
    await su.query(`UPDATE stored_object SET delete_after = now() WHERE key = $1`, [kept.objectKey]);
    expect(await sweep()).toBe(1);
    expect(s3.objects.has(kept.objectKey!)).toBe(false);
  });

  it('lets the API’s own database role at none of it directly', async () => {
    const api = new pg.Client({ connectionString: inject('apiUrl') });
    await api.connect();
    for (const sql of ['SELECT * FROM stored_object', 'DELETE FROM stored_object', 'SELECT * FROM download_month', 'UPDATE download_month SET bytes = 0']) {
      await expect(api.query(sql)).rejects.toThrow(/permission denied/);
    }
    // Nor may it read other people's files by switching on what only the functions use.
    await api.query(`SELECT set_config('app.moving', 'on', false)`);
    expect((await api.query('SELECT count(*)::int n FROM study_file_part')).rows[0].n).toBe(0);
    expect((await api.query('SELECT count(*)::int n FROM document_file')).rows[0].n).toBe(0);
    await api.end();
  });
});

describe('when file storage does not answer', () => {
  it('keeps new files in the database, and moves them over once it does', async () => {
    const course = await me.course('Outage');
    s3.state.down = true;
    const r = await me.add({ kind: 'photo', courseId: course }, PHOTO);
    expect(r.status).toBe(200);
    expect(await keyOf(r.body.id)).toMatchObject({ k: null });
    expect((await me.bytes(`/files/${r.body.id}/parts/0`)).body.equals(PHOTO)).toBe(true);
    expect((await tick()).filesMoved).toBe(0);

    // A copy that does not come back the same is not trusted: the database keeps the file.
    Object.assign(s3.state, { down: false, damage: true });
    expect((await tick()).filesMoved).toBe(0);
    expect((await keyOf(r.body.id)).bytes!.equals(PHOTO)).toBe(true);

    s3.state.damage = false;
    expect((await tick()).filesMoved).toBeGreaterThan(0);
    const row = await keyOf(r.body.id);
    expect(row.bytes).toBeNull();
    expect(s3.objects.get(row.k!)!.equals(PHOTO)).toBe(true);
    expect((await me.bytes(`/files/${r.body.id}/parts/0`)).body.equals(PHOTO)).toBe(true);
    // Everything is over now, other people's files and the course materials too.
    expect(await n('study_file_part p JOIN study_file f ON f.id = p.file_id WHERE p.bytes IS NOT NULL AND f.status = $1 AND f.kind <> $2', 'ready', 'upload')).toBe(0);
    expect(await n('document_file WHERE bytes IS NOT NULL')).toBe(0);
    expect((await tick()).filesMoved).toBe(0);

    s3.state.down = true;
    const shut = await me.call('get', `/files/${r.body.id}/parts/0`);
    expect(shut.status).toBe(503);
    expect(shut.body.message).toBe('This file cannot be opened right now. Try again in a few minutes.');
  });

  it('a file deleted while it is being moved stays deleted', async () => {
    const course = await me.course('Race');
    s3.state.down = true;
    const id = (await me.add({ kind: 'photo', courseId: course }, PHOTO)).body.id;
    s3.state.down = false;
    const store = app.get(FileStore);
    const keep = store.keep.bind(store);
    store.keep = async (b) => {
      const kept = await keep(b);
      await me.call('delete', `/files/${id}`);
      return kept;
    };
    try {
      expect((await tick()).filesMoved).toBe(0);
    } finally {
      store.keep = keep;
    }
    expect(await n('study_file WHERE id = $1', id)).toBe(0);
    expect(await n('stored_object WHERE delete_after IS NOT NULL')).toBeGreaterThan(0);
  });
});

describe('limits', () => {
  it('stops opening files before the host’s monthly limit, and starts again next month', async () => {
    await su.query('DELETE FROM download_month');
    const small = await start({ STORAGE_DOWNLOADS_MB: '4' });
    const p = await person('store@gmail.com', small);
    const course = await p.course('Guard');
    const id = (await p.add({ kind: 'audio', courseId: course }, Buffer.concat([AUDIO, randomBytes(FILE_PART_BYTES - AUDIO.length)]))).body.id;
    expect((await p.bytes(`/files/${id}/parts/0`)).status).toBe(200);
    const r = await p.call('get', `/files/${id}/parts/0`);
    expect(r.status).toBe(403);
    expect(r.body).toEqual({ code: 'downloads_paused', message: 'Opening files is paused until next month, because this month’s download limit is used up. Everything is safe, and the rest of the app works.' });
    expect(Number((await su.query('SELECT bytes FROM download_month')).rows[0].bytes)).toBe(FILE_PART_BYTES);
    // The rest goes on: the list, new files, the plan.
    expect((await p.call('get', `/files?courseId=${course}`)).body.files).toHaveLength(1);
    expect((await p.add({ kind: 'photo', courseId: course }, PHOTO)).status).toBe(200);
    expect((await p.call('get', '/planner')).status).toBe(200);

    await su.query(`UPDATE download_month SET month = month - interval '1 month'`);
    expect((await p.bytes(`/files/${id}/parts/0`)).status).toBe(200);
  });

  it('refuses new files when file storage is full for everyone', async () => {
    const full = await start({ STORAGE_FILES_TOTAL_MB: '1' });
    const p = await person('store@gmail.com', full);
    const r = await p.call('post', '/files', { kind: 'audio', title: 'x', filename: 'x', size: 2 * 1024 * 1024, courseId: await p.course('Full') });
    expect(r.status).toBe(413);
    expect(r.body.message).toMatch(/app’s storage is full/);
  });

  it('is off until the address and both keys are there', () => {
    const { AWS_SECRET_ACCESS_KEY: _, ...some } = s3.env;
    expect(Bucket.from(testConfig())).toBeNull();
    expect(Bucket.from(testConfig(some))).toBeNull();
    expect(Bucket.from(testConfig({ ...s3.env, AWS_ENDPOINT_URL_S3: 'not an address' }))).toBeNull();
    expect(Bucket.from(testConfig(s3.env))).not.toBeNull();
  });
});

describe('nightly copies of the database (POST /cron/backup)', () => {
  const NAME = '2026-12-24-2300';
  const send = (fields: Record<string, string | number>, bytes?: Buffer, a = app, secret = CRON) => {
    let r = request(a.getHttpServer()).post('/cron/backup');
    if (secret) r = r.set('Authorization', `Bearer ${secret}`);
    for (const [k, v] of Object.entries(fields)) r = r.field(k, String(v));
    return bytes ? r.attach('file', bytes, 'piece') : r;
  };

  it('keeps each piece in file storage, to be deleted after two weeks, and counts what the copy read', async () => {
    await su.query('DELETE FROM download_month');
    const pieces = [randomBytes(FILE_PART_BYTES), randomBytes(1000)];
    expect((await send({ name: NAME, n: 0, parts: 2, dumped: 5_000_000 }, pieces[0])).body).toEqual({ key: `backups/${NAME}/00-of-02` });
    expect((await send({ name: NAME, n: 1, parts: 2, dumped: 7 }, pieces[1])).status).toBe(200);
    expect(s3.objects.get(`backups/${NAME}/00-of-02`)!.equals(pieces[0]!)).toBe(true);
    expect(s3.objects.get(`backups/${NAME}/01-of-02`)!.equals(pieces[1]!)).toBe(true);
    const rows = (await su.query(`SELECT key, size, delete_after - now() > interval '13 days 23 hours' AND delete_after - now() <= interval '14 days' AS two_weeks FROM stored_object WHERE key LIKE 'backups/%' ORDER BY key`)).rows;
    expect(rows).toEqual([
      { key: `backups/${NAME}/00-of-02`, size: FILE_PART_BYTES, two_weeks: true },
      { key: `backups/${NAME}/01-of-02`, size: 1000, two_weeks: true },
    ]);
    // Only the first piece says how much was read from the database.
    expect(Number((await su.query('SELECT bytes FROM download_month')).rows[0].bytes)).toBe(5_000_000);

    // Sent again (a retry): the same piece, not a second one.
    expect((await send({ name: NAME, n: 1, parts: 2 }, pieces[1])).status).toBe(200);
    expect(await n(`stored_object WHERE key LIKE 'backups/%'`)).toBe(2);

    // Two weeks later the sweep that clears deleted files clears them.
    await su.query(`UPDATE stored_object SET delete_after = now() - interval '1 second' WHERE key LIKE 'backups/%'`);
    expect(await sweep()).toBe(2);
    expect([...s3.objects.keys()].filter((k) => k.startsWith('backups/'))).toEqual([]);
    expect(await n(`stored_object WHERE key LIKE 'backups/%'`)).toBe(0);
  });

  it('takes pieces only from the scheduler, and only well-formed ones', async () => {
    const piece = randomBytes(100);
    expect((await send({ name: NAME, n: 0, parts: 1 }, piece, app, '')).status).toBe(403);
    expect((await send({ name: NAME, n: 0, parts: 1 }, piece, app, 'd'.repeat(40))).status).toBe(403);
    expect((await send({ name: '../files/x', n: 0, parts: 1 }, piece)).status).toBe(400);
    expect((await send({ name: NAME, n: 1, parts: 1 }, piece)).status).toBe(400);
    expect((await send({ name: NAME, n: 0, parts: 1 })).status).toBe(400);
    expect((await send({ name: NAME, n: 0, parts: 1 }, randomBytes(FILE_PART_BYTES + 1))).status).toBe(400);
    expect(await n(`stored_object WHERE key LIKE 'backups/%'`)).toBe(0);
    expect([...s3.objects.keys()].filter((k) => k.startsWith('backups/'))).toEqual([]);
  });

  it('never marks a file’s object for deletion', async () => {
    const api = new pg.Client({ connectionString: inject('apiUrl') });
    await api.connect();
    try {
      await expect(api.query(`SELECT app_backup_keep('files/00000000-0000-0000-0000-000000000000', 1, 1)`)).rejects.toMatchObject({ code: '22023' });
      await expect(api.query(`SELECT app_backup_keep('backups/2026-12-24-2300/00-of-01/../x', 1, 1)`)).rejects.toMatchObject({ code: '22023' });
    } finally {
      await api.end();
    }
  });

  it('refuses a copy when file storage is full, and is off without a bucket', async () => {
    const full = await start({ STORAGE_FILES_TOTAL_MB: '1' });
    const r = await send({ name: NAME, n: 0, parts: 1 }, randomBytes(FILE_PART_BYTES), full);
    expect(r.status).toBe(507);
    const none = await createApp(testConfig({ CRON_SECRET: CRON }));
    await none.init();
    apps.push(none);
    expect((await send({ name: NAME, n: 0, parts: 1 }, randomBytes(10), none)).status).toBe(503);
    expect(await n(`stored_object WHERE key LIKE 'backups/%'`)).toBe(0);
  });
});

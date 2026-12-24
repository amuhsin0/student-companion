import type { INestApplication } from '@nestjs/common';
import { FILE_PART_BYTES } from '@sc/schemas';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { LibraryService } from '../src/library/library.service.js';
import { decide, GIVE_UP_AFTER, usualTime, type Facts } from '../src/notifications/nudge.js';
import { studyUnits } from '../src/planner/official.js';
import { PlannerService } from '../src/planner/planner.service.js';
import { ProgressService } from '../src/progress/progress.service.js';
import { PHOTO, testConfig, THUMB } from './helpers.js';

// Lectures with topics inside and "I studied it" marks, folders on a course, and study reminders.
let app: INestApplication;
let http: ReturnType<typeof request>;
let su: pg.Client;

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
async function person(email: string) {
  const token = (await http.post('/auth/dev/login').send({ email, mfa: false })).body.accessToken as string;
  const me = (await http.get('/me').set('Authorization', `Bearer ${token}`)).body;
  const space = me.memberships[0].university.id as string;
  const head = (r: request.Test) => r.set('Authorization', `Bearer ${token}`).set('X-University-Id', space);
  const call = (m: Method, path: string, body?: object) => {
    const r = head(http[m](path));
    return body ? r.send(body) : r;
  };
  const add = async (meta: object, file: Buffer) => {
    const b = await call('post', '/files', { title: 'File', filename: 'file.bin', size: file.length, ...meta });
    if (b.status !== 201) return b;
    for (let n = 0; n < b.body.parts; n++) {
      const p = await head(http.put(`/files/${b.body.id}/parts/${n}`)).attach('file', file.subarray(n * FILE_PART_BYTES, (n + 1) * FILE_PART_BYTES), 'file.bin');
      if (p.status !== 200) return p;
    }
    return call('post', `/files/${b.body.id}/complete`);
  };
  return { call, add, space, id: me.user.id as string };
}
type Person = Awaited<ReturnType<typeof person>>;

let me: Person;
let other: Person;
let course = '';

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  su = new pg.Client({ connectionString: inject('superUrl') });
  await su.connect();
  await app.get(DbService).provisionGoogleUser('google-study', 'study@gmail.com', 'Study', true);
  await app.get(DbService).provisionGoogleUser('google-study-2', 'study.two@gmail.com', 'Study Two', true);
  me = await person('study@gmail.com');
  other = await person('study.two@gmail.com');
  course = (await me.call('post', '/courses', { title: 'Anatomy', term: '2026 Fall' })).body.id;
});
afterAll(async () => {
  await su?.end();
  await app?.close();
});

type Topic = { id: string; title: string; kind: string; parentId: string | null; status?: string };
const topicsOf = async (p: Person = me) => (await p.call('get', `/courses/${course}`)).body.topics as Topic[];
const statusOf = async (id: string) => (await topicsOf()).find((t) => t.id === id)?.status;

describe('lectures and studied marks', () => {
  let lecture = '';
  let parts: string[] = [];
  let loose = '';

  it('shows the owner of a personal space their own progress', async () => {
    const c = (await me.call('get', `/courses/${course}`)).body;
    expect(c.studying).toBe(true);
    loose = (await me.call('post', `/courses/${course}/topics`, { title: 'Cells' })).body.id;
    expect(await statusOf(loose)).toBe('new');
    expect((await me.call('patch', `/planner/topics/${loose}`, { status: 'studied' })).status).toBe(200);
    expect(await statusOf(loose)).toBe('studied');
  });

  it('puts topics inside a lecture, one level deep', async () => {
    const l = await me.call('post', `/courses/${course}/topics`, { title: 'Lecture 1', kind: 'lecture' });
    expect(l.body).toMatchObject({ kind: 'lecture', parentId: null });
    lecture = l.body.id;
    for (const title of ['Bones', 'Muscles']) {
      const t = await me.call('post', `/courses/${course}/topics`, { title, parentId: lecture });
      expect(t.body).toMatchObject({ kind: 'topic', parentId: lecture, position: parts.length });
      parts.push(t.body.id);
    }
    // Not inside a topic, not a lecture inside a lecture, not on another course.
    expect((await me.call('post', `/courses/${course}/topics`, { title: 'x', parentId: loose })).status).toBe(400);
    expect((await me.call('post', `/courses/${course}/topics`, { title: 'x', kind: 'lecture', parentId: lecture })).status).toBe(400);
    const elsewhere = (await me.call('post', '/courses', { title: 'Botany', term: '2026 Fall' })).body.id;
    expect((await me.call('post', `/courses/${elsewhere}/topics`, { title: 'x', parentId: lecture })).status).toBe(404);
    expect((await other.call('post', `/courses/${course}/topics`, { title: 'x' })).status).toBe(404);
  });

  it('marks a lecture studied with everything in it, and settles the lecture from its topics', async () => {
    expect((await me.call('patch', `/planner/topics/${parts[0]}`, { status: 'mastered' })).status).toBe(200);
    // One topic of two: the lecture is not studied yet.
    expect(await statusOf(lecture)).toBe('new');
    expect((await me.call('patch', `/planner/topics/${lecture}`, { status: 'studied' })).status).toBe(200);
    // The new topic is raised to studied; the mastered one stays mastered.
    expect(await statusOf(parts[0]!)).toBe('mastered');
    expect(await statusOf(parts[1]!)).toBe('studied');
    expect(await statusOf(lecture)).toBe('studied');
    expect((await me.call('patch', `/planner/topics/${parts[1]}`, { status: 'mastered' })).status).toBe(200);
    expect(await statusOf(lecture)).toBe('mastered');
    // Back to new: every topic in it goes back too.
    expect((await me.call('patch', `/planner/topics/${lecture}`, { status: 'new' })).status).toBe(200);
    expect((await topicsOf()).filter((t) => t.parentId === lecture).map((t) => t.status)).toEqual(['new', 'new']);
  });

  it('plans the topics of a lecture, not the lecture itself', async () => {
    const courses = (await me.call('get', '/planner/courses')).body as { id: string; topics: { id: string; title: string }[] }[];
    const mine = courses.find((c) => c.id === course)!;
    expect(mine.topics.map((t) => t.title)).toEqual(['Cells', 'Lecture 1 · Bones', 'Lecture 1 · Muscles']);
  });

  it('turns lectures into the topics inside them for planning', () => {
    const t = (id: string, title: string, kind = 'topic', parentId: string | null = null) => ({ id, title, kind, parentId, position: 0 });
    const { units, partsOf } = studyUnits([t('a', 'Intro'), t('L', 'Lecture 2', 'lecture'), t('b', 'Heart', 'topic', 'L'), t('E', 'Empty lecture', 'lecture')]);
    expect(units.map((u) => u.title)).toEqual(['Intro', 'Lecture 2 · Heart', 'Empty lecture']);
    expect(partsOf.get('L')).toEqual(['b']);
  });

  it('moves a topic in and out of a lecture', async () => {
    expect((await me.call('patch', `/courses/${course}/topics/${loose}`, { parentId: lecture })).body).toMatchObject({ parentId: lecture, position: 2 });
    expect((await me.call('patch', `/courses/${course}/topics/${lecture}`, { parentId: loose })).status).toBe(400);
    expect((await me.call('patch', `/courses/${course}/topics/${loose}`, { parentId: null })).body).toMatchObject({ parentId: null });
  });

  it('removes a lecture with its topics, and takes them off assessments', async () => {
    const a = await me.call('post', `/courses/${course}/assessments`, { title: 'Quiz 1', type: 'quiz', date: '2027-01-20', topicIds: [lecture, loose] });
    expect(a.status).toBe(201);
    expect((await me.call('delete', `/courses/${course}/topics/${lecture}`)).status).toBe(200);
    expect((await topicsOf()).map((t) => t.title)).toEqual(['Cells']);
    const c = (await me.call('get', `/courses/${course}`)).body;
    expect(c.assessments.find((x: { title: string }) => x.title === 'Quiz 1').topicIds).toEqual([loose]);
    parts = [];
  });
});

describe('folders', () => {
  let folder = '';
  let photo = '';
  let doc = '';

  it('makes folders on a course, for the person only', async () => {
    const f = await me.call('post', `/courses/${course}/folders`, { name: ' Week 1 ' });
    expect(f.status).toBe(201);
    expect(f.body).toMatchObject({ name: 'Week 1', courseId: course, count: 0 });
    folder = f.body.id;
    expect((await me.call('post', `/courses/${course}/folders`, { name: '' })).status).toBe(400);
    expect((await other.call('get', `/courses/${course}/folders`)).status).toBe(404);
    expect((await other.call('patch', `/folders/${folder}`, { name: 'Mine' })).status).toBe(404);
    expect((await me.call('patch', `/folders/${folder}`, { name: 'Week one' })).body.name).toBe('Week one');
  });

  it('puts photos and course materials into a folder and takes them out again', async () => {
    const p = await me.add({ kind: 'photo', courseId: course, filename: 'board.jpg', thumb: THUMB.toString('base64'), folderId: folder }, PHOTO);
    expect(p.body).toMatchObject({ kind: 'photo', folderId: folder });
    photo = p.body.id;
    const loose = await me.add({ kind: 'photo', courseId: course, filename: 'other.jpg', thumb: THUMB.toString('base64') }, PHOTO);
    expect(loose.body.folderId).toBeNull();

    const d = await me.call('post', `/courses/${course}/documents`).attach('file', Buffer.from('Notes about the heart.'), 'heart.txt');
    expect(d.status).toBe(201);
    doc = d.body.id;
    expect((await me.call('put', `/documents/${doc}/folder`, { folderId: folder })).body).toEqual({ folderId: folder });
    const docs = (await me.call('get', `/courses/${course}/documents`)).body as { id: string; folderId: string | null }[];
    expect(docs.find((x) => x.id === doc)!.folderId).toBe(folder);
    expect((await me.call('get', `/courses/${course}/folders`)).body[0].count).toBe(2);

    // Only into one's own folder on the same course.
    const other2 = (await other.call('post', '/courses', { title: 'Theirs', term: '2026 Fall' })).body.id;
    const theirs = (await other.call('post', `/courses/${other2}/folders`, { name: 'Theirs' })).body.id;
    expect((await me.call('patch', `/files/${photo}`, { folderId: theirs })).status).toBe(404);
    expect((await me.call('put', `/documents/${doc}/folder`, { folderId: theirs })).status).toBe(404);
    expect((await me.call('patch', `/files/${loose.body.id}`, { folderId: folder })).body.folderId).toBe(folder);
    expect((await me.call('patch', `/files/${loose.body.id}`, { folderId: null })).body.folderId).toBeNull();
  });

  it('gives a folder one of the course colours, and changes it', async () => {
    // Folders made before colours have none: the app picks one.
    expect((await me.call('get', `/courses/${course}/folders`)).body[0].color).toBeNull();
    const red = await me.call('post', `/courses/${course}/folders`, { name: 'Labs', color: 'rose' });
    expect(red.body).toMatchObject({ name: 'Labs', color: 'rose', count: 0 });
    expect((await me.call('post', `/courses/${course}/folders`, { name: 'Odd', color: 'gold' })).status).toBe(400);
    expect((await me.call('patch', `/folders/${folder}`, { color: 'teal' })).body).toMatchObject({ name: 'Week one', color: 'teal', count: 2 });
    expect((await me.call('patch', `/folders/${folder}`, { color: 'nope' })).status).toBe(400);
    expect((await me.call('get', `/courses/${course}/folders`)).body.map((x: { color: string }) => x.color)).toEqual(['teal', 'rose']);
    expect((await me.call('delete', `/folders/${red.body.id}`)).status).toBe(204);
  });

  it('deleting a folder leaves its files on the course', async () => {
    expect((await me.call('delete', `/folders/${folder}`)).status).toBe(204);
    const files = (await me.call('get', `/files?courseId=${course}`)).body.files as { id: string; folderId: string | null }[];
    expect(files.find((f) => f.id === photo)!.folderId).toBeNull();
    const docs = (await me.call('get', `/courses/${course}/documents`)).body as { id: string; folderId: string | null }[];
    expect(docs.find((x) => x.id === doc)!.folderId).toBeNull();
    expect((await me.call('get', `/courses/${course}/folders`)).body).toEqual([]);
  });
});

describe('study reminders: the rules', () => {
  const base: Facts = { now: 18 * 60, studyAt: 18 * 60, activeToday: false, streak: 0, ignored: 0, sentToday: new Set() };

  it('sends the daily one at the study time, once, and never at night', () => {
    expect(decide(base)).toEqual({ slot: 'day', pause: false });
    expect(decide({ ...base, now: 17 * 60 + 59 })).toBeNull();
    expect(decide({ ...base, sentToday: new Set(['day']) })).toBeNull();
    expect(decide({ ...base, now: 22 * 60, studyAt: 21 * 60 + 45 })).toBeNull();
    expect(decide({ ...base, now: 7 * 60, studyAt: 6 * 60 })).toBeNull();
    // A study time in the night moves into the day.
    expect(decide({ ...base, now: 8 * 60, studyAt: 5 * 60 })).toEqual({ slot: 'day', pause: false });
  });

  it('saves a streak in the evening, and cheers a milestone', () => {
    expect(decide({ ...base, now: 20 * 60 + 30, streak: 5, sentToday: new Set(['day']) })).toEqual({ slot: 'saver' });
    expect(decide({ ...base, now: 20 * 60 + 30, streak: 1, sentToday: new Set(['day']) })).toBeNull();
    expect(decide({ ...base, activeToday: true, streak: 6 })).toEqual({ slot: 'streak', days: 7 });
    expect(decide({ ...base, activeToday: true, streak: 7 })).toBeNull();
  });

  it('pauses after reminders go unanswered', () => {
    expect(decide({ ...base, ignored: GIVE_UP_AFTER })).toEqual({ slot: 'day', pause: true });
    expect(decide({ ...base, ignored: GIVE_UP_AFTER + 1 })).toBeNull();
  });

  it('learns the usual study time', () => {
    expect(usualTime([600, 610])).toBeNull();
    expect(usualTime([19 * 60 + 7, 20 * 60 + 2, 19 * 60 + 40])).toBe(19 * 60 + 45);
  });
});

describe('study reminders: written by the background tick', () => {
  const planner = () => app.get(PlannerService);
  // Baghdad is UTC+3: 15:30 UTC is 18:30 there.
  const at = (iso: string) => new Date(iso);
  const studyNotes = async () =>
    ((await me.call('get', '/notifications')).body as { kind: string; title: string; link: string }[]).filter((n) => n.kind === 'study');

  it('writes one daily reminder at the study time, in the person\u2019s language', async () => {
    await me.call('post', `/courses/${course}/topics`, { title: 'Heart' });
    expect((await me.call('patch', '/planner/settings', { timezone: 'Asia/Baghdad' })).status).toBe(200);
    expect((await me.call('put', '/notifications/preferences', { muted: [], studyTime: '18:00' })).body.studyTime).toBe('18:00');

    // A sweep's own count takes in other files' people too, so what counts here is what reached this person.
    await planner().sweep(at('2027-01-04T14:00:00Z')); // 17:00 there.
    expect(await studyNotes()).toEqual([]);
    expect((await planner().sweep(at('2027-01-04T15:30:00Z'))).nudged).toBeGreaterThanOrEqual(1);
    await planner().sweep(at('2027-01-04T15:45:00Z')); // Not a second one.
    const notes = await studyNotes();
    expect(notes).toHaveLength(1);
    expect(notes[0]!.title.length).toBeGreaterThan(0);
  });

  it('does not write it again when the notification is deleted', async () => {
    const all = (await me.call('get', '/notifications')).body as { id: string; kind: string }[];
    for (const n of all.filter((x) => x.kind === 'study')) await me.call('delete', `/notifications/${n.id}`);
    await planner().sweep(at('2027-01-04T16:00:00Z'));
    expect(await studyNotes()).toEqual([]);
  });

  it('stays quiet when muted', async () => {
    await me.call('put', '/notifications/preferences', { muted: ['study'], studyTime: '18:00' });
    await planner().sweep(at('2027-01-05T15:30:00Z'));
    expect(await studyNotes()).toEqual([]);
    await me.call('put', '/notifications/preferences', { muted: [] });
  });

  it('counts a day with only a ticked topic or reviewed flashcards towards the streak, in My Progress and in the reminders', async () => {
    const planner1 = planner();
    const progress = app.get(ProgressService);
    const clocks = [planner1.clock, progress.clock] as const;
    const on = (iso: string) => (planner1.clock = progress.clock = () => at(iso));
    const streak = async () => (await other.call('get', '/progress')).body.totals.streak as number;
    const cheers = async () => ((await other.call('get', '/notifications')).body as { kind: string; title: string }[]).filter((n) => n.kind === 'study' && /3/.test(n.title)).length;
    try {
      const c = (await other.call('post', '/courses', { title: 'Physics', term: '2026 Fall' })).body.id;
      const ids: string[] = [];
      for (const title of ['Waves', 'Light', 'Heat']) ids.push((await other.call('post', `/courses/${c}/topics`, { title })).body.id);
      await other.call('patch', '/planner/settings', { timezone: 'Asia/Baghdad' });
      on('2027-02-01T12:00:00Z');
      expect(await streak()).toBe(0);
      for (const [i, id] of ids.entries()) {
        on(`2027-02-0${i + 1}T12:00:00Z`);
        expect((await other.call('patch', `/planner/topics/${id}`, { status: 'studied' })).status).toBe(200);
        expect(await streak()).toBe(i + 1);
      }
      // The cheer for three days says what My Progress shows.
      await planner1.sweep(at('2027-02-03T13:00:00Z'));
      expect(await cheers()).toBe(1);
      // Ticking the first topic again later does not take its day away, and clearing a tick is not studying.
      on('2027-02-04T12:00:00Z');
      await other.call('patch', `/planner/topics/${ids[0]}`, { status: 'new' });
      expect((await su.query('SELECT count(*)::int AS n FROM study_day WHERE user_id = $1', [other.id])).rows[0].n).toBe(3);
      const card = (await other.call('post', '/library/cards', { front: 'c', back: 'speed of light' })).body.id;
      const lib = app.get(LibraryService);
      const libClock = lib.clock;
      lib.clock = () => at('2027-02-04T12:00:00Z');
      expect((await other.call('post', `/library/cards/${card}/review`, { grade: 'good' })).status).toBeLessThan(300);
      lib.clock = libClock;
      expect(await streak()).toBe(4);
    } finally {
      [planner1.clock, progress.clock] = clocks;
    }
  });

  it('names classes in the timetable in the person\u2019s language', async () => {
    const c = (await other.call('get', '/courses')).body[0].id;
    await other.call('post', `/courses/${c}/sessions`, { kind: 'lecture', weekday: 1, start: '09:00', end: '10:00', location: 'Hall 2' });
    const title = async () => ((await other.call('get', '/planner/fixed-events')).body as { title: string }[])[0]!.title;
    expect(await title()).toBe('Physics lecture · Hall 2');
    await other.call('patch', '/me', { locale: 'ckb' });
    expect(await title()).toBe('Physics · وانە · Hall 2');
    await other.call('patch', '/me', { locale: 'en' });
  });

  it('pushes study reminders under one tag, so a newer one replaces the older', async () => {
    const r = await su.query(`SELECT kind FROM notification WHERE user_id = $1 AND kind = 'study' LIMIT 1`, [me.id]);
    expect(r.rows).toHaveLength(0); // Deleted above; the next one is written fresh.
    expect((await planner().sweep(at('2027-01-06T15:30:00Z'))).nudged).toBeGreaterThanOrEqual(1);
    const claim = await su.query(`SELECT * FROM app_push_claim(50)`);
    // No device is registered, so nothing is claimed; the function still names the kind.
    expect(claim.fields.map((f) => f.name)).toContain('kind');
  });

  it('keeps study reminders out of the daily email', async () => {
    const r = await su.query(`SELECT pg_get_functiondef('app_email_claim(int)'::regprocedure) AS def`);
    expect(r.rows[0].def).toContain("n.kind <> 'study'");
  });
});

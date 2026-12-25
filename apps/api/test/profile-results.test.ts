import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { PHOTO, testConfig } from './helpers.js';

// Settings › Profile (a photo, their college, year and goal), and saying how a finished exam went.
let app: INestApplication;
let http: ReturnType<typeof request>;

/** Someone new with a personal space, so nothing here depends on what other tests keep. */
async function person(name: string) {
  const email = `${name}@gmail.com`;
  await app.get(DbService).provisionGoogleUser(`google-${name}`, email, name, true);
  const token = (await http.post('/auth/dev/login').send({ email })).body.accessToken as string;
  const h = (r: request.Test) => r.set('Authorization', `Bearer ${token}`).set('X-University-Id', uni);
  let uni = '';
  uni = (await http.get('/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].university.id;
  return {
    get: (p: string) => h(http.get(p)),
    post: (p: string, body: object = {}) => h(http.post(p)).send(body),
    patch: (p: string, body: object = {}) => h(http.patch(p)).send(body),
    del: (p: string) => h(http.delete(p)),
    photo: (bytes: Buffer) => h(http.put('/me/photo')).attach('file', bytes, 'me.jpg'),
    backup: async () => JSON.parse(gunzipSync((await h(http.get('/me/backup')).buffer(true).parse((res, done) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => done(null, Buffer.concat(parts)));
    })).body as Buffer).toString('utf8')),
    restore: (gz: Buffer) => h(http.post('/me/restore')).attach('file', gz, 'data.json.gz'),
  };
}
type Someone = Awaited<ReturnType<typeof person>>;
const soon = (days: number) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
});
afterAll(() => app?.close());

describe('the profile', () => {
  let ann: Someone;
  beforeAll(async () => { ann = await person('profile.ann'); });

  it('keeps where and what they study, and a goal', async () => {
    const r = await ann.patch('/me', { school: ' University of Duhok ', college: 'College of Engineering', studyYear: 3, goal: 'Pass every exam' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ school: 'University of Duhok', college: 'College of Engineering', studyYear: 3, goal: 'Pass every exam', photoAt: null });
    expect((await ann.get('/me')).body.user).toMatchObject({ college: 'College of Engineering', studyYear: 3, goal: 'Pass every exam' });
    expect((await ann.patch('/me', { college: '  ', studyYear: null })).body).toMatchObject({ college: null, studyYear: null, goal: 'Pass every exam' });
  });

  it('refuses a year that does not exist and words that are too long', async () => {
    expect((await ann.patch('/me', { studyYear: 9 })).status).toBe(400);
    expect((await ann.patch('/me', { goal: 'x'.repeat(161) })).status).toBe(400);
  });

  it('keeps a photo that only they can see', async () => {
    expect((await ann.get('/me/photo')).status).toBe(404);
    const set = await ann.photo(PHOTO);
    expect(set.status).toBe(200);
    expect(set.body.photoAt).toBeTruthy();
    const got = await ann.get('/me/photo');
    expect(got.headers['content-type']).toMatch(/^image\//);
    expect(Buffer.compare(got.body, PHOTO)).toBe(0);
    // A new one takes its place.
    expect((await ann.photo(PHOTO)).status).toBe(200);
    expect((await (await person('profile.bob')).get('/me/photo')).status).toBe(404);
  });

  it('refuses what is not a photo, and one that is too large', async () => {
    expect((await ann.photo(Buffer.from('%PDF-1.7 not a photo'))).status).toBe(415);
    expect((await ann.photo(Buffer.concat([PHOTO, Buffer.alloc(1024 * 1024)]))).status).toBe(413);
  });

  it('takes the photo away again', async () => {
    expect((await ann.del('/me/photo')).body.photoAt).toBeNull();
    expect((await ann.get('/me/photo')).status).toBe(404);
  });
});

describe('how an exam went', () => {
  let cem: Someone;
  let course: string;
  let quiz: string;
  let own: string;
  const inCourse = async (id = quiz) => (await cem.get(`/courses/${course}`)).body.assessments.find((a: { id: string }) => a.id === id);
  const inPlanner = async (id: string) => (await cem.get('/planner/assessments')).body.find((a: { id: string }) => a.id === id);
  beforeAll(async () => {
    cem = await person('results.cem');
    course = (await cem.post('/courses', { title: 'Circuits', term: '2026' })).body.id;
    quiz = (await cem.post(`/courses/${course}/assessments`, { title: 'Quiz 1', type: 'quiz', date: soon(-1), topicIds: [] })).body.id;
    const mine = (await cem.post('/planner/courses', { title: 'Own course' })).body.id;
    own = (await cem.post('/planner/assessments', { courseId: mine, title: 'Midterm', type: 'midterm', date: soon(5) })).body.id;
  });

  it('says nothing of an exam that is not finished', async () => {
    expect(await inCourse()).toMatchObject({ done: false, rating: null, mark: null, markOf: null });
    expect(await inPlanner(own)).toMatchObject({ done: false, rating: null, mark: null, markOf: null });
  });

  it('keeps the rating, and the mark when there is one, on a course and in the planner', async () => {
    for (const id of [quiz, own]) {
      expect((await cem.patch(`/planner/assessments/${id}`, { done: true })).body).toMatchObject({ done: true, rating: null, mark: null });
      expect((await cem.patch(`/planner/assessments/${id}`, { rating: 5 })).body).toMatchObject({ done: true, rating: 5, mark: null });
      // The mark can come days later, and leaves the rating.
      expect((await cem.patch(`/planner/assessments/${id}`, { mark: 17.456, markOf: 20 })).body).toMatchObject({ done: true, rating: 5, mark: 17.46, markOf: 20 });
      expect(await inPlanner(id)).toMatchObject({ done: true, rating: 5, mark: 17.46, markOf: 20 });
    }
    expect(await inCourse()).toMatchObject({ done: true, rating: 5, mark: 17.46, markOf: 20 });
  });

  it('finishes it when it is rated at once', async () => {
    const other = (await cem.post(`/courses/${course}/assessments`, { title: 'Quiz 2', type: 'quiz', date: soon(0), topicIds: [] })).body.id;
    expect((await cem.patch(`/planner/assessments/${other}`, { rating: 1 })).body).toMatchObject({ done: true, rating: 1 });
    expect(await inCourse(other)).toMatchObject({ done: true, rating: 1 });
  });

  it('takes the mark back alone, and everything when it is not finished after all', async () => {
    for (const id of [quiz, own]) {
      expect((await cem.patch(`/planner/assessments/${id}`, { mark: null, markOf: null })).body).toMatchObject({ done: true, rating: 5, mark: null, markOf: null });
      expect((await cem.patch(`/planner/assessments/${id}`, { done: false })).body).toMatchObject({ done: false, rating: null });
      expect((await cem.patch(`/planner/assessments/${id}`, { done: true })).body).toMatchObject({ done: true, rating: null });
    }
  });

  it('refuses a mark above what it is out of, half a mark, and a rating that does not exist', async () => {
    for (const id of [quiz, own]) {
      for (const body of [{ mark: 21, markOf: 20 }, { mark: 12 }, { mark: -1, markOf: 20 }, { mark: 1, markOf: 0 }, { rating: 6 }, { rating: 0 }, { done: false, rating: 3 }]) {
        expect((await cem.patch(`/planner/assessments/${id}`, body)).status, JSON.stringify(body)).toBe(400);
      }
    }
  });

  it('does not let anyone rate an exam that is not theirs', async () => {
    const dee = await person('results.dee');
    expect((await dee.patch(`/planner/assessments/${quiz}`, { rating: 3 })).status).toBe(404);
    expect((await dee.patch(`/planner/assessments/${own}`, { rating: 3 })).status).toBe(404);
  });

  it('goes into a backup with the profile, and comes back', async () => {
    await cem.patch(`/planner/assessments/${quiz}`, { rating: 4, mark: 9, markOf: 10 });
    await cem.patch(`/planner/assessments/${own}`, { rating: 2 });
    await cem.patch('/me', { college: 'Engineering', studyYear: 2, goal: 'Finish' });
    await cem.photo(PHOTO);
    const file = await cem.backup();
    expect(file.person).toMatchObject({ college: 'Engineering', studyYear: 2, goal: 'Finish', photo: PHOTO.toString('base64') });
    expect(file.results).toContainEqual({ assessmentId: quiz, rating: 4, mark: 9, markOf: 10 });

    const { gzipSync } = await import('node:zlib');
    const eve = await person('results.eve');
    const back = await eve.restore(gzipSync(JSON.stringify(file)));
    expect(back.status, JSON.stringify(back.body)).toBeLessThan(300);
    const all = (await eve.get('/planner/assessments')).body as { title: string }[];
    expect(all.find((a) => a.title === 'Quiz 1')).toMatchObject({ done: true, rating: 4, mark: 9, markOf: 10 });
    expect(all.find((a) => a.title === 'Midterm')).toMatchObject({ done: true, rating: 2, mark: null });
    expect((await eve.get('/me')).body.user).toMatchObject({ college: 'Engineering', studyYear: 2, goal: 'Finish' });
    expect(Buffer.compare((await eve.get('/me/photo')).body, PHOTO)).toBe(0);
  });
});

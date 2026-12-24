import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DbService } from '../src/common/db.service.js';
import { storable } from '../src/common/zod.pipe.js';
import { createApp } from '../src/create-app.js';
import { testConfig, WEB } from './helpers.js';

// Odd but real input: text with characters the database refuses, long notes, and a damaged sign-in cookie.
let app: INestApplication;
let http: ReturnType<typeof request>;
let token = '';
let space = '';
const post = (path: string, body: object) => http.post(path).set('Authorization', `Bearer ${token}`).set('X-University-Id', space).send(body);

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  await app.get(DbService).provisionGoogleUser('google-input', 'input@gmail.com', 'Input', true);
  token = (await http.post('/auth/dev/login').send({ email: 'input@gmail.com', mfa: false })).body.accessToken;
  space = (await http.get('/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].university.id;
});
afterAll(() => app?.close());

describe('text the database cannot keep', () => {
  it('takes out null characters and half emoji, and leaves everything else', () => {
    expect(storable({ a: 'x\u0000y', b: ['\ud83d', '😀 ژیان'], c: 5, d: null })).toEqual({ a: 'xy', b: ['\uFFFD', '😀 ژیان'], c: 5, d: null });
  });

  it('saves pasted text with a null character in it', async () => {
    const note = await post('/library/notes', { title: 'Lec\u0000ture 3', body: 'Heart\u0000 rate' });
    expect(note.status).toBe(201);
    expect(note.body).toMatchObject({ title: 'Lecture 3', body: 'Heart rate' });
    expect((await post('/planner/items', { date: '2027-01-10', start: '10:00', minutes: 30, title: 'Read\u0000' })).status).toBe(201);
    expect((await post('/library/notes', { title: '\u0000' })).status).toBe(400);
  });

  it('saves a quiz and an announcement with half an emoji in them', async () => {
    const quiz = await post('/library/quizzes', { title: 'Quiz', questions: [{ prompt: 'Ready \ud83d', choices: ['Yes', 'No \ud83d'], answerIndex: 0 }] });
    expect(quiz.status).toBe(201);
    const course = (await post('/courses', { title: 'Input', term: '2026 Fall' })).body.id;
    expect((await post(`/courses/${course}/announcements`, { title: 'Hello \ud83d', body: 'Exam \ud83d' })).status).toBe(201);
  });
});

describe('long notes', () => {
  it('saves the longest note allowed, in Arabic script too, and turns away a longer one', async () => {
    const body = 'ب'.repeat(200_000);
    const r = await post('/library/notes', { title: 'Long', body });
    expect(r.status).toBe(201);
    expect(r.body.body).toHaveLength(200_000);
    expect((await post('/library/notes', { title: 'Too long', body: body + 'ب' })).status).toBe(400);
  });
});

describe('a damaged sign-in cookie', () => {
  it('counts as signed out, and signing out still works', async () => {
    const damaged = (path: string) => http.post(path).set('Origin', WEB).set('Cookie', 'sc_refresh=%E0%A4%A');
    expect((await damaged('/auth/refresh')).status).toBe(401);
    expect((await damaged('/auth/logout')).status).toBe(204);
  });
});

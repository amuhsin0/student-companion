import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { LibraryService } from '../src/library/library.service.js';
import { PlannerService } from '../src/planner/planner.service.js';
import { testConfig } from './helpers.js';
import { SEED } from './seed.js';

// Wednesday 9 December 2026, 12:00 UTC. The student's zone is the default, UTC.
let NOW = new Date('2026-12-09T12:00:00Z');

let app: INestApplication;
let http: ReturnType<typeof request>;
const tokens = new Map<string, string>();

async function token(email: string) {
  if (!tokens.has(email)) {
    const r = await http.post('/auth/dev/login').send({ email, mfa: true });
    if (r.status !== 200) throw new Error('dev login failed: ' + r.status);
    tokens.set(email, r.body.accessToken);
  }
  return tokens.get(email)!;
}
type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
async function call(method: Method, path: string, body?: object, email = SEED.emails.studentA2) {
  const r = http[method](path).set('Authorization', 'Bearer ' + (await token(email))).set('X-University-Id', SEED.uniA);
  return body ? r.send(body) : r;
}

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  app.get(LibraryService).clock = () => NOW;
  app.get(PlannerService).clock = () => NOW;
});
afterAll(async () => {
  await app?.close();
});

describe('Study Library API', () => {
  let courseId = '';
  let topicId = '';

  it('starts empty', async () => {
    const r = await call('get', '/library');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ today: '2026-12-09', cardsDue: 0, cards: 0, notes: 0, quizzes: 0, openMistakes: 0 });
    courseId = (await call('post', '/planner/courses', { title: 'Signals', difficulty: 3 })).body.id;
    topicId = (await call('post', `/planner/courses/${courseId}/topics`, { title: 'Fourier series' })).body.id;
  });

  it('keeps notes', async () => {
    const n = await call('post', '/library/notes', { title: 'Fourier', body: 'Any periodic signal is a sum of sines.', courseId });
    expect(n.status).toBe(201);
    expect((await call('patch', `/library/notes/${n.body.id}`, { title: 'Fourier series' })).body.title).toBe('Fourier series');
    const list = await call('get', '/library/notes');
    expect(list.body).toMatchObject([{ title: 'Fourier series', excerpt: 'Any periodic signal is a sum of sines.' }]);
    expect((await call('post', '/library/notes', { title: 'x', courseId: SEED.courseA })).status).toBe(404);
  });

  it('adds and imports cards, which are due at once and show up in My Planner', async () => {
    const c = await call('post', '/library/cards', { front: 'Period of sin(2πft)', back: '1/f', courseId, topicId });
    expect(c.body).toMatchObject({ due: true, dueDate: '2026-12-09', reps: 0, ease: 2.5 });
    const imp = await call('post', '/library/cards/import', { text: 'Nyquist rate :: twice the highest frequency\nskip me\nDC term\ta0' });
    expect(imp.body).toEqual({ added: 2 });
    expect((await call('post', '/library/cards/import', { text: 'nothing here' })).status).toBe(400);
    expect((await call('get', '/library')).body).toMatchObject({ cards: 3, cardsDue: 3 });

    const plan = await call('get', '/planner?from=2026-12-09&to=2026-12-09');
    expect(plan.body.items.some((x: { kind: string; why: string }) => x.kind === 'flashcards' && x.why.startsWith('3 cards due'))).toBe(true);
  });

  it('schedules a card after review', async () => {
    const due = (await call('get', '/library/cards?due=true')).body as { id: string }[];
    expect(due).toHaveLength(3);
    const r = await call('post', `/library/cards/${due[0]!.id}/review`, { grade: 'good' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ due: false, dueDate: '2026-12-10', reps: 1, intervalDays: 1 });
    const again = await call('post', `/library/cards/${due[1]!.id}/review`, { grade: 'again' });
    expect(again.body).toMatchObject({ dueDate: '2026-12-10', lapses: 1 });
    expect((await call('post', `/library/cards/${due[2]!.id}/review`, { grade: 'meh' })).status).toBe(400);
    expect((await call('get', '/library')).body.cardsDue).toBe(1);
  });

  let quizId = '';
  it('scores a quiz, files the wrong answers and marks the topic mastered at 80%', async () => {
    const q = await call('post', '/library/quizzes', {
      title: 'Fourier check',
      courseId,
      topicId,
      questions: [
        { prompt: 'sin is', choices: ['odd', 'even'], answerIndex: 0 },
        { prompt: 'cos is', choices: ['odd', 'even'], answerIndex: 1, explanation: 'cos(−x) = cos(x)' },
      ],
    });
    expect(q.status).toBe(201);
    quizId = q.body.id;
    expect((await call('post', '/library/quizzes', { title: 'bad', questions: [{ prompt: 'x', choices: ['a', 'b'], answerIndex: 2 }] })).status).toBe(400);

    const a1 = await call('post', `/library/quizzes/${quizId}/attempts`, { answers: [0, 0] });
    expect(a1.body).toMatchObject({ score: 1, total: 2, mastered: false, newMistakes: 1 });
    const m = (await call('get', '/library/mistakes?resolved=false')).body;
    expect(m).toMatchObject([{ source: 'quiz_question', question: 'cos is', wrongAnswer: 'odd', rightAnswer: 'even', note: 'cos(−x) = cos(x)' }]);

    // Wrong again: no second copy of the same open mistake.
    expect((await call('post', `/library/quizzes/${quizId}/attempts`, { answers: [0, 0] })).body.newMistakes).toBe(0);
    expect((await call('post', `/library/quizzes/${quizId}/attempts`, { answers: [0] })).status).toBe(400);

    const a3 = await call('post', `/library/quizzes/${quizId}/attempts`, { answers: [0, 1] });
    expect(a3.body).toMatchObject({ score: 2, mastered: true, putRight: 1 });
    expect((await call('get', '/library/mistakes?resolved=false')).body).toEqual([]);
    const courses = (await call('get', '/planner/courses')).body as { id: string; topics: { id: string; status: string }[] }[];
    expect(courses.find((c) => c.id === courseId)!.topics[0]!.status).toBe('mastered');
    expect((await call('get', '/library/quizzes')).body).toMatchObject([{ id: quizId, questions: 2, last: { score: 2, total: 2 } }]);
  });

  it('keeps a mistake notebook', async () => {
    const m = await call('post', '/library/mistakes', { question: 'Unit of frequency', rightAnswer: 'Hz', wrongAnswer: 'rad' });
    expect(m.status).toBe(201);
    expect((await call('get', '/library')).body.openMistakes).toBe(1);
    const r = await call('patch', `/library/mistakes/${m.body.id}`, { resolved: true });
    expect(r.body).toMatchObject({ resolved: true });
    expect(r.body.resolvedAt).toBeTruthy();
    expect((await call('get', '/library')).body.openMistakes).toBe(0);
  });

  it("keeps each student's library to themself", async () => {
    const other = SEED.emails.studentA;
    expect((await call('get', '/library/notes', undefined, other)).body).toEqual([]);
    expect((await call('get', `/library/quizzes/${quizId}`, undefined, other)).status).toBe(404);
    expect((await call('post', `/library/quizzes/${quizId}/attempts`, { answers: [0, 1] }, other)).status).toBe(404);
  });

  it('brings cards back when they are due', async () => {
    NOW = new Date('2026-12-10T08:00:00Z');
    expect((await call('get', '/library')).body).toMatchObject({ today: '2026-12-10', cardsDue: 3 });
  });
});

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { LibraryService } from '../src/library/library.service.js';
import { PlannerService } from '../src/planner/planner.service.js';
import { ProgressService } from '../src/progress/progress.service.js';
import { testConfig } from './helpers.js';
import { SEED } from './seed.js';

// Wednesday 9 December 2026, 12:00 UTC. The student's zone is the default, UTC.
const NOW = new Date('2026-12-09T12:00:00Z');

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
async function call(method: Method, path: string, body?: object, email = SEED.emails.studentA4) {
  const r = http[method](path).set('Authorization', 'Bearer ' + (await token(email))).set('X-University-Id', SEED.uniA);
  return body ? r.send(body) : r;
}

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  app.get(LibraryService).clock = () => NOW;
  app.get(PlannerService).clock = () => NOW;
  app.get(ProgressService).clock = () => NOW;
});
afterAll(async () => {
  await app?.close();
});

describe('My Progress API', () => {
  it('starts empty, with weeks starting on Monday', async () => {
    const r = await call('get', '/progress');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      today: '2026-12-09',
      from: '2026-10-19',
      weeks: 8,
      weeklyTarget: 180 * 7,
      totals: { minutes: 0, sessions: 0, activeDays: 0, streak: 0, quizzes: 0, quizPercent: null, openMistakes: 0, topics: 0 },
      courses: [],
      weakTopics: [],
      recentQuizzes: [],
    });
    expect(r.body.weekly).toHaveLength(8);
    expect(r.body.weekly[7].weekStart).toBe('2026-12-07');
    expect(r.body.days).toHaveLength(52);
    expect(r.body.days.at(-1)).toEqual({ date: '2026-12-09', minutes: 0, quizzes: 0 });
    expect((await call('get', '/progress?weeks=2')).body.from).toBe('2026-11-30');
  });

  it('rejects a bad number of weeks', async () => {
    for (const w of ['0', '27', '1.5', 'x']) expect((await call('get', `/progress?weeks=${w}`)).status).toBe(400);
  });

  it('adds up finished sessions, quizzes, mistakes and topics', async () => {
    const courseId = (await call('post', '/planner/courses', { title: 'Signals', difficulty: 3 })).body.id;
    const fourier = (await call('post', `/planner/courses/${courseId}/topics`, { title: 'Fourier series' })).body.id;
    await call('post', `/planner/courses/${courseId}/topics`, { title: 'Sampling' });

    const sessions = [
      { date: '2026-12-01', minutes: 50, done: true },
      { date: '2026-12-07', minutes: 60, done: true },
      { date: '2026-12-08', minutes: 45, done: true },
      { date: '2026-12-08', minutes: 40, done: false },
      { date: '2026-12-09', minutes: 30, done: true },
    ];
    for (const [i, x] of sessions.entries()) {
      expect((await call('post', '/planner/items', { date: x.date, start: '09:00', minutes: x.minutes, title: `Session ${i}`, courseId })).status).toBe(201);
    }
    const items = (await call('get', '/planner?from=2026-11-25&to=2026-12-09')).body.items as { id: string; title: string }[];
    for (const [i, x] of sessions.entries()) {
      if (!x.done) continue;
      const id = items.find((it) => it.title === `Session ${i}`)!.id;
      expect((await call('patch', `/planner/items/${id}`, { done: true })).status).toBe(200);
    }

    const quiz = await call('post', '/library/quizzes', {
      title: 'Fourier check',
      courseId,
      topicId: fourier,
      questions: [
        { prompt: 'sin is', choices: ['odd', 'even'], answerIndex: 0 },
        { prompt: 'cos is', choices: ['odd', 'even'], answerIndex: 1 },
      ],
    });
    expect((await call('post', `/library/quizzes/${quiz.body.id}/attempts`, { answers: [0, 0] })).status).toBe(200);

    const r = (await call('get', '/progress')).body;
    expect(r.totals).toMatchObject({ minutes: 185, sessions: 4, activeDays: 4, streak: 3, quizzes: 1, quizPercent: 50, openMistakes: 1, topics: 2, mastered: 0 });
    expect(r.weekly.at(-1)).toEqual({ weekStart: '2026-12-07', minutes: 135, quizzes: 1, quizPercent: 50 });
    expect(r.weekly.at(-2)).toEqual({ weekStart: '2026-11-30', minutes: 50, quizzes: 0, quizPercent: null });
    expect(r.days.at(-1)).toEqual({ date: '2026-12-09', minutes: 30, quizzes: 1 });
    expect(r.courses).toEqual([
      expect.objectContaining({
        id: courseId,
        title: 'Signals',
        official: false,
        topics: { total: 2, new: 2, studied: 0, mastered: 0 },
        minutes: 185,
        quizzes: 1,
        quizPercent: 50,
        lastQuizPercent: 50,
        openMistakes: 1,
        fixedMistakes: 0,
      }),
    ]);
    expect(r.weakTopics).toEqual([expect.objectContaining({ topicId: fourier, title: 'Fourier series', courseTitle: 'Signals', openMistakes: 1, lastQuizPercent: 50 })]);
    expect(r.recentQuizzes).toEqual([expect.objectContaining({ title: 'Fourier check', courseTitle: 'Signals', score: 1, total: 2, percent: 50, date: '2026-12-09' })]);

    // Putting the mistake right counts as fixed this period and clears the weak topic once the quiz is passed.
    const mistake = (await call('get', '/library/mistakes')).body[0];
    expect((await call('patch', `/library/mistakes/${mistake.id}`, { resolved: true })).status).toBe(200);
    expect((await call('post', `/library/quizzes/${quiz.body.id}/attempts`, { answers: [0, 1] })).status).toBe(200);
    const after = (await call('get', '/progress')).body;
    expect(after.totals).toMatchObject({ mistakesFixed: 1, openMistakes: 0, quizzes: 2, quizPercent: 75, mastered: 1 });
    expect(after.weakTopics).toEqual([]);
    expect(after.recentQuizzes.map((q: { percent: number }) => q.percent)).toEqual([100, 50]);
  });

  it('counts mistakes and quizzes saved for a whole course, or for none, as weak spots', async () => {
    const who = SEED.emails.studentA3;
    type Weak = { courseId: string | null; topicId: string | null; title: string | null; openMistakes: number };
    // Other tests may have saved things for this student already.
    const loose = (r: { weakTopics: Weak[] }) => r.weakTopics.find((w) => !w.courseId)?.openMistakes ?? 0;
    const before = (await call('get', '/progress', undefined, who)).body;
    const courseId = (await call('post', '/planner/courses', { title: 'Circuits', difficulty: 3 }, who)).body.id;
    for (const labels of [{ courseId }, { courseId }, {}]) expect((await call('post', '/library/mistakes', { question: 'Q', rightAnswer: 'A', ...labels }, who)).status).toBe(201);
    const quiz = await call('post', '/library/quizzes', { title: 'Check', courseId, questions: [{ prompt: 'P', choices: ['a', 'b'], answerIndex: 0 }] }, who);
    await call('post', `/library/quizzes/${quiz.body.id}/attempts`, { answers: [1] }, who);
    const r = (await call('get', '/progress', undefined, who)).body;
    // The failed quiz saved a mistake of its own for the course.
    expect(r.totals.openMistakes).toBe(before.totals.openMistakes + 4);
    expect(r.totals.activeToday).toBe(true);
    expect(r.weakTopics).toContainEqual({ topicId: null, title: 'Circuits', courseId, courseTitle: null, status: null, openMistakes: 3, lastQuizPercent: 0 });
    expect(r.weakTopics).toContainEqual(expect.objectContaining({ topicId: null, title: null, courseId: null, openMistakes: loose(before) + 1 }));
  });

  it('shows enrolled official courses beside the student’s own', async () => {
    // The seed enrols adminA as a student on SEED101 and marks its topic studied.
    const r = (await call('get', '/progress', undefined, SEED.emails.adminA)).body;
    expect(r.courses).toContainEqual(
      expect.objectContaining({ id: SEED.officialA, title: 'Seed course A', official: true, topics: { total: 1, new: 0, studied: 1, mastered: 0 } }),
    );
    expect(r.totals).toMatchObject({ studied: 1 });
  });

  it('keeps each student’s progress to themselves', async () => {
    const mine = (await call('get', '/progress')).body;
    const other = (await call('get', '/progress', undefined, SEED.emails.studentA3)).body;
    const myIds = new Set(mine.courses.map((c: { id: string }) => c.id));
    expect(other.courses.filter((c: { id: string; official: boolean }) => !c.official && myIds.has(c.id))).toEqual([]);
    expect(other.totals.minutes).not.toBe(185);
  });
});

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { LibraryService } from '../src/library/library.service.js';
import { PlannerService } from '../src/planner/planner.service.js';
import { testConfig } from './helpers.js';
import { SEED } from './seed.js';

// Wednesday 9 December 2026, 12:00 UTC.
const NOW = new Date('2026-12-09T12:00:00Z');
const E = SEED.emails;

let app: INestApplication;
let http: ReturnType<typeof request>;
const tokens = new Map<string, string>();

async function token(email: string, mfa = true) {
  const key = email + mfa;
  if (!tokens.has(key)) {
    const r = await http.post('/auth/dev/login').send({ email, mfa });
    if (r.status !== 200) throw new Error('dev login failed: ' + r.status);
    tokens.set(key, r.body.accessToken);
  }
  return tokens.get(key)!;
}
type Method = 'get' | 'post' | 'patch' | 'delete';
async function call(email: string, method: Method, path: string, body?: object, mfa = true) {
  const r = http[method](path).set('Authorization', 'Bearer ' + (await token(email, mfa))).set('X-University-Id', SEED.uniA);
  return body ? r.send(body) : r;
}
const admin = (m: Method, p: string, b?: object) => call(E.adminA, m, p, b);
/** Someone with an account who is not in university A. Not admin B: api.test.ts adds them to A. */
const OUTSIDER = 'course.outsider@gmail.com';
const lecturer = (m: Method, p: string, b?: object) => call(E.lecturerA, m, p, b);
const student = (m: Method, p: string, b?: object) => call(E.studentA3, m, p, b);

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  await app.get(DbService).provisionGoogleUser('google-outsider', OUTSIDER, 'Outsider', true);
  http = request(app.getHttpServer());
  app.get(PlannerService).clock = () => NOW;
  app.get(LibraryService).clock = () => NOW;
});
afterAll(async () => {
  await app?.close();
});

describe('My Courses API', () => {
  let id = '';
  const topics: string[] = [];

  it('lets admins create courses, and nobody else', async () => {
    const r = await admin('post', '/courses', { code: 'ee201', title: 'Signals and Systems', term: '2026 Fall', difficulty: 4, departmentId: SEED.deptA });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ code: 'EE201', title: 'Signals and Systems', term: '2026 Fall' });
    id = r.body.id;
    expect((await admin('post', '/courses', { code: 'EE201', title: 'Again', term: '2026 Fall' })).status).toBe(409);
    expect((await student('post', '/courses', { code: 'X1', title: 'x', term: 't' })).status).toBe(403);
    expect((await lecturer('post', '/courses', { code: 'X1', title: 'x', term: 't' })).status).toBe(403);
    // Admin powers need a two-factor sign-in.
    expect((await call(E.adminA, 'post', '/courses', { code: 'X2', title: 'x', term: 't' }, false)).status).toBe(403);
  });

  it('enrols members by email and reports the rest', async () => {
    const l = await admin('post', `/courses/${id}/enrollments`, { emails: [E.lecturerA], role: 'LECTURER' });
    expect(l.body).toEqual({ added: [E.lecturerA], already: [], notMembers: [] });
    const s = await admin('post', `/courses/${id}/enrollments`, { emails: [E.studentA3, 'nobody@a.example.edu', OUTSIDER, E.studentA3] });
    expect(s.body).toEqual({ added: [E.studentA3], already: [], notMembers: ['nobody@a.example.edu', OUTSIDER] });
    expect((await admin('post', `/courses/${id}/enrollments`, { emails: [E.studentA3] })).body.already).toEqual([E.studentA3]);
    expect((await lecturer('post', `/courses/${id}/enrollments`, { emails: [E.studentA] })).status).toBe(403);
  });

  it('lets the lecturer build the course, but not change what only admins may', async () => {
    for (const title of ['Fourier series', 'Laplace transform']) {
      const t = await lecturer('post', `/courses/${id}/topics`, { title });
      expect(t.status).toBe(201);
      topics.push(t.body.id);
    }
    const a = await lecturer('post', `/courses/${id}/assessments`, { title: 'Midterm', type: 'midterm', date: '2026-12-16', time: '10:00', weightPercent: 30, topicIds: topics });
    expect(a.body).toMatchObject({ title: 'Midterm', weightPercent: 30, topicIds: topics });
    expect((await lecturer('post', `/courses/${id}/assessments`, { title: 'Bad', type: 'quiz', date: '2026-12-20', topicIds: [SEED.officialTopicA] })).status).toBe(400);
    const s = await lecturer('post', `/courses/${id}/sessions`, { kind: 'lecture', weekday: 4, start: '16:00', end: '18:00', location: 'Room 2.14' });
    expect(s.status).toBe(201);
    expect((await lecturer('patch', `/courses/${id}`, { description: 'Continuous and discrete signals.' })).body.description).toBe('Continuous and discrete signals.');
    expect((await lecturer('patch', `/courses/${id}`, { code: 'EE999' })).status).toBe(403);
    expect((await student('post', `/courses/${id}/topics`, { title: 'x' })).status).toBe(403);
  });

  it('shows each person the courses they belong to', async () => {
    const mine = (await student('get', '/courses')).body as { id: string; myRole: string }[];
    expect(mine.find((c) => c.id === id)).toMatchObject({ myRole: 'student' });
    expect(mine.some((c) => c.id === SEED.officialA)).toBe(false);
    expect((await lecturer('get', '/courses')).body.find((c: { id: string }) => c.id === id)).toMatchObject({ myRole: 'lecturer', students: 1, topics: 2 });
    expect((await admin('get', '/courses')).body.find((c: { id: string }) => c.id === id)).toMatchObject({ myRole: 'admin' });

    const d = await student('get', `/courses/${id}`);
    expect(d.body).toMatchObject({ myRole: 'student', canEdit: false, lecturers: [{ email: E.lecturerA }] });
    expect(d.body.topics).toEqual([expect.objectContaining({ title: 'Fourier series', status: 'new' }), expect.objectContaining({ title: 'Laplace transform', status: 'new' })]);
    expect(d.body.students).toBeUndefined();
    expect((await lecturer('get', `/courses/${id}`)).body.students).toEqual([expect.objectContaining({ email: E.studentA3 })]);
    // Not enrolled: as if it did not exist.
    expect((await call(E.studentA, 'get', `/courses/${id}`)).status).toBe(404);
  });

  it("puts an enrolled course into the student's planner", async () => {
    const courses = (await student('get', '/planner/courses')).body as { id: string; title: string; official: boolean; topics: { id: string }[] }[];
    expect(courses.find((c) => c.id === id)).toMatchObject({ title: 'Signals and Systems', official: true });
    const fixed = (await student('get', '/planner/fixed-events')).body as { title: string; weekday: number; official?: boolean }[];
    expect(fixed).toContainEqual(expect.objectContaining({ title: 'Signals and Systems lecture · Room 2.14', weekday: 4, official: true }));
    const plan = await student('get', '/planner?from=2026-12-09&to=2026-12-15');
    const forCourse = plan.body.items.filter((x: { courseId?: string }) => x.courseId === id);
    expect(forCourse.length).toBeGreaterThan(0);
    // Thursday's lecture (16:00–18:00) stays free.
    for (const x of plan.body.items.filter((y: { date: string }) => y.date === '2026-12-10')) {
      const st = Number(x.start.slice(0, 2)) * 60 + Number(x.start.slice(3));
      expect(st + x.minutes <= 16 * 60 - 10 || st >= 18 * 60 + 10).toBe(true);
    }
  });

  it("keeps the student's own progress on official topics", async () => {
    const r = await student('patch', `/planner/topics/${topics[0]}`, { status: 'studied' });
    expect(r.status).toBe(200);
    expect((await student('patch', `/planner/topics/${topics[0]}`, { title: 'Renamed' })).status).toBe(400);
    expect((await call(E.studentA, 'patch', `/planner/topics/${topics[0]}`, { status: 'mastered' })).status).toBe(404);
    expect((await student('get', `/courses/${id}`)).body.topics[0]).toMatchObject({ status: 'studied' });

    // A quiz on an official topic at 80% or more marks it mastered.
    const q = await student('post', '/library/quizzes', { title: 'Laplace', courseId: id, topicId: topics[1], questions: [{ prompt: 'L{1}', choices: ['1/s', 's'], answerIndex: 0 }] });
    expect(q.status).toBe(201);
    expect((await student('post', `/library/quizzes/${q.body.id}/attempts`, { answers: [0] })).body.mastered).toBe(true);
    expect((await student('get', `/courses/${id}`)).body.topics[1]).toMatchObject({ status: 'mastered' });
  });

  it("rebuilds students' plans when the course changes", async () => {
    await lecturer('post', `/courses/${id}/assessments`, { title: 'Lab report', type: 'report', date: '2026-12-12', time: '23:59' });
    const plan = await student('get', '/planner?from=2026-12-09&to=2026-12-12');
    expect(plan.body.items.some((x: { title: string }) => x.title === 'Work on: Signals and Systems Lab report')).toBe(true);
  });

  it('unenrols', async () => {
    expect((await lecturer('delete', `/courses/${id}/enrollments/${SEED.studentA3}`)).status).toBe(403);
    expect((await admin('delete', `/courses/${id}/enrollments/${SEED.studentA3}`)).status).toBe(200);
    expect((await student('get', `/courses/${id}`)).status).toBe(404);
    const courses = (await student('get', '/planner/courses')).body as { id: string }[];
    expect(courses.some((c) => c.id === id)).toBe(false);
  });

  it('records changes in the audit log', async () => {
    const r = await admin('get', '/audit-events?limit=200');
    if (!Array.isArray(r.body)) throw new Error(JSON.stringify(r.body));
    const log = r.body as { action: string; targetId: string }[];
    const actions = log.filter((e) => e.targetId === id).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['course.create', 'course.enroll', 'course.topic.add', 'course.assessment.add', 'course.session.add', 'course.update', 'course.unenroll']));
  });
});

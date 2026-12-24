import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { LibraryService } from '../src/library/library.service.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { PlannerService } from '../src/planner/planner.service.js';
import { testConfig } from './helpers.js';
import { SEED } from './seed.js';

// Wednesday 11 December 2030, 12:00 UTC. Every user here is on the default zone, UTC. It is after today, as the database
// stamps changes with the real time, and nobody is reminded of what they changed after the reminder's time.
let NOW = new Date('2030-12-11T12:00:00Z');
const E = SEED.emails;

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
async function call(email: string, method: Method, path: string, body?: object) {
  const r = http[method](path).set('Authorization', 'Bearer ' + (await token(email))).set('X-University-Id', SEED.uniA);
  return body ? r.send(body) : r;
}
const admin = (m: Method, p: string, b?: object) => call(E.adminA, m, p, b);
const lecturer = (m: Method, p: string, b?: object) => call(E.lecturerA, m, p, b);
const student = (m: Method, p: string, b?: object) => call(E.studentA5, m, p, b);

type N = { id: string; kind: string; title: string; body: string | null; link: string | null; read: boolean; urgent: boolean };
const mine = async (q = '') => (await student('get', `/notifications${q}`)).body as N[];
const titles = (ns: N[], kind: string) => ns.filter((n) => n.kind === kind).map((n) => n.title);

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  for (const S of [PlannerService, LibraryService, NotificationsService]) app.get(S as typeof PlannerService).clock = () => NOW;
  // Other files leave settings of their own on this student.
  await student('put', '/notifications/preferences', { enabled: true, studyLead: 10, exams: true, assignments: true, quiet: { from: '22:00', to: '08:00' } });
});
afterAll(async () => {
  await app?.close();
});

describe('Notifications API', () => {
  let courseId = '';
  let quizId = '';

  it('says nothing about being enrolled', async () => {
    courseId = (await admin('post', '/courses', { code: 'ee410', title: 'Antennas', term: '2030 Fall', departmentId: SEED.deptA })).body.id;
    await admin('post', `/courses/${courseId}/enrollments`, { emails: [E.lecturerA], role: 'LECTURER' });
    await admin('post', `/courses/${courseId}/enrollments`, { emails: [E.studentA5] });
    expect(titles(await mine(), 'course')).toEqual([]);
  });

  it('lets course staff send announcements to the students on the course', async () => {
    const r = await lecturer('post', `/courses/${courseId}/announcements`, { title: 'Lab moved', body: 'This week’s lab is in room B12.' });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ sent: 1 });
    expect(await mine()).toContainEqual(expect.objectContaining({ kind: 'course', title: 'Antennas: Lab moved', body: 'This week’s lab is in room B12.', link: `/courses?course=${courseId}`, read: false }));
    expect((await student('get', '/notifications/count')).body.unread).toBe(1);
    // Whoever wrote it is not told.
    expect(titles((await call(E.lecturerA, 'get', '/notifications')).body, 'course')).toEqual([]);
    // Students cannot announce, and nobody can announce on a course they have no role on.
    expect((await student('post', `/courses/${courseId}/announcements`, { title: 'x', body: 'y' })).status).toBe(403);
    expect((await call(E.studentA2, 'post', `/courses/${courseId}/announcements`, { title: 'x', body: 'y' })).status).toBe(404);
    expect((await lecturer('post', `/courses/${courseId}/announcements`, { title: '', body: 'y' })).status).toBe(400);
    // It is in the audit log.
    const audit = (await admin('get', '/audit-events')).body as { action: string; after: { sent?: number } }[];
    expect(audit.find((a) => a.action === 'course.announce')?.after).toMatchObject({ title: 'Lab moved', sent: 1 });
  });

  it('tells students about new and moved exams, and reminds them as the day comes', async () => {
    const a = await lecturer('post', `/courses/${courseId}/assessments`, { title: 'Quiz 1', type: 'quiz', date: '2030-12-14', time: '09:00' });
    expect(a.status).toBe(201);
    quizId = a.body.id;
    let ns = await mine();
    expect(ns).toContainEqual(expect.objectContaining({ kind: 'course', title: 'New quiz in Antennas: Quiz 1', body: 'Sat 14 Dec at 09:00' }));
    // Three days out: the reminder, written once however often the list is read.
    expect(ns.filter((n) => n.kind === 'exam')).toEqual([expect.objectContaining({ title: 'Your Antennas Quiz 1 is approaching', body: 'Sat 14 Dec at 09:00. Time to review!', urgent: false })]);
    expect(titles(await mine(), 'exam')).toHaveLength(1);

    // Moved to tomorrow: the old reminder is taken back, and the one for tomorrow takes its place.
    await lecturer('patch', `/courses/${courseId}/assessments/${quizId}`, { date: '2030-12-12' });
    ns = await mine();
    expect(ns).toContainEqual(expect.objectContaining({ kind: 'course', title: 'Antennas Quiz 1 has moved', body: 'Now Thu 12 Dec at 09:00 (was Sat 14 Dec at 09:00)' }));
    expect(ns.filter((n) => n.kind === 'exam')).toEqual([expect.objectContaining({ title: 'Your Antennas Quiz 1 is tomorrow', body: 'It starts at 09:00. Review lightly today, then get a good night’s sleep.', urgent: true })]);
    // A change that does not move it sends nothing.
    await lecturer('patch', `/courses/${courseId}/assessments/${quizId}`, { weightPercent: 10 });
    expect(await mine()).toHaveLength(ns.length);
    // A new time of day is put right where it stands.
    await lecturer('patch', `/courses/${courseId}/assessments/${quizId}`, { time: '11:00' });
    expect((await mine()).filter((n) => n.kind === 'exam').map((n) => n.body)).toEqual(['It starts at 11:00. Review lightly today, then get a good night’s sleep.']);
  });

  it('says nothing about dates that have gone by', async () => {
    const before = (await mine()).length;
    await lecturer('post', `/courses/${courseId}/assessments`, { title: 'Old quiz', type: 'quiz', date: '2020-01-01' });
    expect(await mine()).toHaveLength(before);
  });

  it('lets a student say they have finished an exam or assignment on an official course, for themselves only', async () => {
    const done = await student('patch', `/planner/assessments/${quizId}`, { done: true });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ id: quizId, title: 'Quiz 1', done: true, official: true });
    expect(titles(await mine(), 'exam')).toEqual([]);
    const listed = (await student('get', '/planner/assessments')).body as { id: string; done: boolean }[];
    expect(listed.find((a) => a.id === quizId)?.done).toBe(true);
    expect((await student('get', `/courses/${courseId}`)).body.assessments.find((a: { id: string }) => a.id === quizId).done).toBe(true);
    // Nothing else about it is theirs to change, and it is not on someone else's plan.
    expect((await student('patch', `/planner/assessments/${quizId}`, { title: 'Easy quiz' })).status).toBe(404);
    expect((await student('patch', `/planner/assessments/${quizId}`, { done: true, date: '2031-01-01' })).status).toBe(404);
    expect((await call(E.studentA2, 'patch', `/planner/assessments/${quizId}`, { done: true })).status).toBe(404);
    expect((await lecturer('get', `/courses/${courseId}`)).body.assessments.find((a: { id: string }) => a.id === quizId)).not.toHaveProperty('done');
    // Not finished after all: its reminder is back, once.
    expect((await student('patch', `/planner/assessments/${quizId}`, { done: false })).body.done).toBe(false);
    expect(titles(await mine(), 'exam')).toEqual(['Your Antennas Quiz 1 is tomorrow']);
  });

  it('reminds students of their own deadlines too', async () => {
    const c = (await student('post', '/planner/courses', { title: 'Thesis' })).body.id;
    await student('post', '/planner/assessments', { courseId: c, title: 'Draft chapter', type: 'project', date: '2030-12-14' });
    expect(await mine()).toContainEqual(expect.objectContaining({ kind: 'assignment', title: 'Thesis Draft chapter is due soon', body: 'Sat 14 Dec. A good time to finish it.', link: '/planner' }));
    // The next day it is two days away: still the same reminder, not a second one.
    NOW = new Date('2030-12-12T12:00:00Z');
    expect(titles(await mine(), 'assignment')).toEqual(['Thesis Draft chapter is due soon']);
    NOW = new Date('2030-12-13T12:00:00Z');
    expect(titles(await mine(), 'assignment')).toEqual(['Thesis Draft chapter is due tomorrow']);
    // On the day itself it is no longer something to be reminded of.
    NOW = new Date('2030-12-14T00:00:00Z');
    expect(titles(await mine(), 'assignment')).toEqual([]);
    NOW = new Date('2030-12-11T12:00:00Z');
  });

  it('marks read, unread and all read, and removes', async () => {
    const [first, second] = await mine();
    expect((await student('post', `/notifications/${first!.id}/read`)).body.read).toBe(true);
    expect((await mine('?unread=false')).map((n) => n.id)).toEqual([first!.id]);
    expect((await mine('?unread=true')).map((n) => n.id)).not.toContain(first!.id);
    expect((await student('post', `/notifications/${first!.id}/unread`)).body.read).toBe(false);

    expect((await student('post', '/notifications/read-all')).body.updated).toBeGreaterThan(0);
    expect((await student('get', '/notifications/count')).body).toEqual({ unread: 0 });

    expect((await student('delete', `/notifications/${second!.id}`)).status).toBe(200);
    expect((await mine()).map((n) => n.id)).not.toContain(second!.id);
    expect((await student('delete', `/notifications/${second!.id}`)).status).toBe(404);
    expect((await student('post', `/notifications/${second!.id}/read`)).status).toBe(404);
    expect((await mine('?limit=1')).length).toBe(1);
  });

  it('keeps each person’s notifications to themselves', async () => {
    const [n] = await mine();
    expect((await call(E.studentA2, 'post', `/notifications/${n!.id}/read`)).status).toBe(404);
    expect((await call(E.studentA2, 'delete', `/notifications/${n!.id}`)).status).toBe(404);
    expect((await call(E.studentA2, 'get', '/notifications')).body.map((x: N) => x.id)).not.toContain(n!.id);
  });

  it('has a few simple settings, with sensible ones to start with', async () => {
    const start = { enabled: true, studyLead: 10, exams: true, assignments: true, quiet: { from: '22:00', to: '08:00' }, timezone: 'UTC', studyPaused: false };
    expect((await student('get', '/notifications/preferences')).body).toEqual(start);
    // Only what is sent changes.
    expect((await student('put', '/notifications/preferences', { studyLead: null })).body).toEqual({ ...start, studyLead: null });
    expect((await student('put', '/notifications/preferences', { quiet: null })).body).toEqual({ ...start, studyLead: null, quiet: null });
    expect((await student('put', '/notifications/preferences', { studyLead: 30, quiet: { from: '23:30', to: '06:00' } })).body).toEqual({ ...start, studyLead: 30, quiet: { from: '23:30', to: '06:00' } });
    for (const bad of [{ studyLead: 7 }, { exams: 'no' }, { quiet: { from: '25:00', to: '06:00' } }, { quiet: { from: '06:00', to: '06:00' } }, { quiet: { from: '06:00' } }]) {
      expect((await student('put', '/notifications/preferences', bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await student('get', '/notifications/preferences')).body.studyLead).toBe(30);
  });

  it('hides exam and assignment reminders that are turned off, and shows them again when they are back on', async () => {
    const c = (await student('post', '/planner/courses', { title: 'Quiet' })).body.id;
    await student('post', '/planner/assessments', { courseId: c, title: 'Oral exam', type: 'midterm', date: '2030-12-12' });
    expect(titles(await mine(), 'exam')).toContain('Your Quiet Oral exam is tomorrow');
    await student('put', '/notifications/preferences', { exams: false });
    let ns = await mine();
    expect(titles(ns, 'exam')).toEqual([]);
    expect(titles(ns, 'assignment').length).toBeGreaterThan(0);
    expect(titles(ns, 'course').length).toBeGreaterThan(0);
    await student('put', '/notifications/preferences', { exams: true });
    ns = await mine();
    expect(titles(ns, 'exam')).toContain('Your Quiet Oral exam is tomorrow');

    // All off: only what staff wrote stays in the list, and nothing asks for attention.
    await lecturer('post', `/courses/${courseId}/announcements`, { title: 'While off', body: 'Still here.' });
    await student('put', '/notifications/preferences', { enabled: false });
    ns = await mine();
    expect(new Set(ns.map((n) => n.kind))).toEqual(new Set(['course']));
    expect(titles(ns, 'course')).toContain('Antennas: While off');
    expect((await student('get', '/notifications/count')).body).toEqual({ unread: 0 });
    await student('put', '/notifications/preferences', { enabled: true });
    expect((await student('get', '/notifications/count')).body.unread).toBeGreaterThan(0);
  });

  it('writes course updates and reminders in each student’s language', async () => {
    expect((await student('patch', '/me', { locale: 'ckb' })).status).toBe(200);
    try {
      await lecturer('post', `/courses/${courseId}/assessments`, { title: 'Quiz 2', type: 'quiz', date: '2030-12-12', time: '11:00' });
      const ns = await mine();
      expect(ns).toContainEqual(expect.objectContaining({ kind: 'course', title: 'زیادکرا بۆ Antennas: Quiz 2 (کویز)', body: 'پێنجشەممە 12 کانوونی یەکەم کاتژمێر 11:00' }));
      expect(titles(ns, 'exam')).toContain('Antennas Quiz 2 سبەینێیە');
      // The ones written before are put into the new language too.
      expect(titles(ns, 'exam')).toContain('Quiet Oral exam سبەینێیە');
    } finally {
      expect((await student('patch', '/me', { locale: 'en' })).status).toBe(200);
    }
  });
});

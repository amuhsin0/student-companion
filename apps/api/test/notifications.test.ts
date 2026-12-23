import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { LibraryService } from '../src/library/library.service.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { PlannerService } from '../src/planner/planner.service.js';
import { testConfig } from './helpers.js';
import { SEED } from './seed.js';

// Wednesday 9 December 2026, 12:00 UTC. Every user here is on the default zone, UTC.
let NOW = new Date('2026-12-09T12:00:00Z');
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

type N = { id: string; kind: string; title: string; body: string | null; link: string | null; read: boolean };
const mine = async (q = '') => (await student('get', `/notifications${q}`)).body as N[];
const titles = (ns: N[], kind: string) => ns.filter((n) => n.kind === kind).map((n) => n.title);

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  for (const S of [PlannerService, LibraryService, NotificationsService]) app.get(S as typeof PlannerService).clock = () => NOW;
});
afterAll(async () => {
  await app?.close();
});

describe('Notifications API', () => {
  let courseId = '';
  let quizId = '';

  it('tells people when they are enrolled', async () => {
    courseId = (await admin('post', '/courses', { code: 'ee410', title: 'Antennas', term: '2026 Fall', departmentId: SEED.deptA })).body.id;
    await admin('post', `/courses/${courseId}/enrollments`, { emails: [E.lecturerA], role: 'LECTURER' });
    await admin('post', `/courses/${courseId}/enrollments`, { emails: [E.studentA5] });

    const ns = await mine();
    expect(ns).toContainEqual(
      expect.objectContaining({ kind: 'enrolled', title: 'You are enrolled on Antennas', link: `/courses?course=${courseId}`, read: false }),
    );
    expect(titles((await call(E.lecturerA, 'get', '/notifications')).body, 'enrolled')).toContain('You are enrolled on Antennas');
    expect((await student('get', '/notifications/count')).body.unread).toBeGreaterThan(0);
  });

  it('lets course staff send announcements to the students on the course', async () => {
    const r = await lecturer('post', `/courses/${courseId}/announcements`, { title: 'Lab moved', body: 'This week’s lab is in room B12.' });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ sent: 1 });
    expect(await mine()).toContainEqual(expect.objectContaining({ kind: 'announcement', title: 'Antennas: Lab moved', body: 'This week’s lab is in room B12.' }));
    // Students cannot announce, and nobody can announce on a course they have no role on.
    expect((await student('post', `/courses/${courseId}/announcements`, { title: 'x', body: 'y' })).status).toBe(403);
    expect((await call(E.studentA2, 'post', `/courses/${courseId}/announcements`, { title: 'x', body: 'y' })).status).toBe(404);
    expect((await lecturer('post', `/courses/${courseId}/announcements`, { title: '', body: 'y' })).status).toBe(400);
    // It is in the audit log.
    const audit = (await admin('get', '/audit-events')).body as { action: string; after: { sent?: number } }[];
    expect(audit.find((a) => a.action === 'course.announce')?.after).toMatchObject({ title: 'Lab moved', sent: 1 });
  });

  it('tells students about new and moved exams, and reminds them as the day comes', async () => {
    const a = await lecturer('post', `/courses/${courseId}/assessments`, { title: 'Quiz 1', type: 'quiz', date: '2026-12-11', time: '09:00' });
    expect(a.status).toBe(201);
    quizId = a.body.id;
    let ns = await mine();
    expect(titles(ns, 'course_change')).toContain('New quiz in Antennas: Quiz 1');
    // Two days out: the "in 2 days" reminder, written once however often the list is read.
    expect(titles(ns, 'deadline')).toEqual(['Antennas Quiz 1 is in 2 days']);
    expect(titles(await mine(), 'deadline')).toHaveLength(1);

    await lecturer('patch', `/courses/${courseId}/assessments/${quizId}`, { date: '2026-12-10' });
    ns = await mine();
    expect(ns).toContainEqual(expect.objectContaining({ kind: 'course_change', title: 'Antennas Quiz 1 has moved', body: 'Now Thu 10 Dec at 09:00 (was Fri 11 Dec at 09:00)' }));
    expect(titles(ns, 'deadline')).toEqual(['Antennas Quiz 1 is tomorrow', 'Antennas Quiz 1 is in 2 days']);
    // A change that does not move it sends nothing.
    const before = ns.length;
    await lecturer('patch', `/courses/${courseId}/assessments/${quizId}`, { weightPercent: 10 });
    expect((await mine()).filter((n) => n.kind === 'course_change')).toHaveLength(ns.filter((n) => n.kind === 'course_change').length);
    expect((await mine()).length).toBe(before);
  });

  it('reminds students of their own deadlines too', async () => {
    const c = (await student('post', '/planner/courses', { title: 'Thesis' })).body.id;
    await student('post', '/planner/assessments', { courseId: c, title: 'Draft chapter', type: 'project', date: '2026-12-12' });
    expect(await mine()).toContainEqual(expect.objectContaining({ kind: 'deadline', title: 'Draft chapter is in 3 days', body: 'Thesis', link: '/planner' }));
    // The next day it is two days away: still the same "3 days" reminder, not a second one.
    NOW = new Date('2026-12-10T12:00:00Z');
    expect(titles(await mine(), 'deadline').filter((t) => t.startsWith('Draft'))).toHaveLength(1);
    NOW = new Date('2026-12-11T12:00:00Z');
    expect(titles(await mine(), 'deadline').filter((t) => t.startsWith('Draft'))).toEqual(['Draft chapter is tomorrow', 'Draft chapter is in 3 days']);
    NOW = new Date('2026-12-09T12:00:00Z');
  });

  it('marks read, unread and all read, and deletes', async () => {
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
    expect((await mine('?limit=1')).length).toBe(1);
  });

  it('keeps each person’s notifications to themselves', async () => {
    const [n] = await mine();
    expect((await call(E.studentA2, 'post', `/notifications/${n!.id}/read`)).status).toBe(404);
    expect((await call(E.studentA2, 'delete', `/notifications/${n!.id}`)).status).toBe(404);
    expect((await call(E.studentA2, 'get', '/notifications')).body.map((x: N) => x.id)).not.toContain(n!.id);
  });

  it('hides the kinds a person turns off, and writes no reminders of those kinds', async () => {
    expect((await student('get', '/notifications/preferences')).body).toEqual({ kinds: ['study', 'announcement', 'course_change', 'enrolled', 'deadline', 'at_risk', 'ai_budget'], muted: [], studyTime: null });
    expect((await student('put', '/notifications/preferences', { muted: ['announcement', 'deadline'] })).body.muted).toEqual(['announcement', 'deadline']);
    expect((await student('put', '/notifications/preferences', { muted: ['spam'] })).status).toBe(400);
    // Every kind the API offers can be turned off (the database has its own list, which must keep up).
    const { kinds } = (await student('get', '/notifications/preferences')).body as { kinds: string[] };
    const all = await student('put', '/notifications/preferences', { muted: kinds });
    expect(all.status).toBe(200);
    expect(all.body.muted).toEqual(kinds);
    await student('put', '/notifications/preferences', { muted: ['announcement', 'deadline'] });

    await lecturer('post', `/courses/${courseId}/announcements`, { title: 'Muted', body: 'Not shown while muted.' });
    const c = (await student('post', '/planner/courses', { title: 'Quiet' })).body.id;
    await student('post', '/planner/assessments', { courseId: c, title: 'Muted deadline', type: 'quiz', date: '2026-12-10' });

    let ns = await mine();
    expect(titles(ns, 'announcement')).toEqual([]);
    expect(titles(ns, 'deadline')).toEqual([]);
    expect(titles(ns, 'course_change').length).toBeGreaterThan(0);

    await student('put', '/notifications/preferences', { muted: [] });
    ns = await mine();
    // Announcements from staff were kept and show again; the muted reminder was never written, so it is written now.
    expect(titles(ns, 'announcement')).toContain('Antennas: Muted');
    expect(titles(ns, 'deadline')).toContain('Muted deadline is tomorrow');
  });

  it('writes course notices and reminders in each student’s language', async () => {
    expect((await student('patch', '/me', { locale: 'ckb' })).status).toBe(200);
    try {
      await lecturer('post', `/courses/${courseId}/assessments`, { title: 'Quiz 2', type: 'quiz', date: '2026-12-10', time: '11:00' });
      const ns = await mine();
      expect(ns).toContainEqual(expect.objectContaining({ kind: 'course_change', title: 'زیادکرا بۆ Antennas: Quiz 2 (کویز)', body: 'پێنجشەممە 10 کانوونی یەکەم کاتژمێر 11:00' }));
      expect(titles(ns, 'deadline')).toContain('Antennas Quiz 2: سبەینێ');
    } finally {
      expect((await student('patch', '/me', { locale: 'en' })).status).toBe(200);
    }
  });
});

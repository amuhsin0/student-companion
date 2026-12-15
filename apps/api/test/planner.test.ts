import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { PlannerService } from '../src/planner/planner.service.js';
import { testConfig } from './helpers.js';
import { SEED } from './seed.js';

// Tuesday 8 December 2026, 13:00 UTC. The student's zone is left at the default, UTC.
const NOW = new Date('2026-12-08T13:00:00Z');

let app: INestApplication;
let http: ReturnType<typeof request>;
let planner: PlannerService;
const tokens = new Map<string, string>();

async function token(email: string) {
  if (!tokens.has(email)) {
    const r = await http.post('/auth/dev/login').send({ email, mfa: true });
    if (r.status !== 200) throw new Error('dev login failed: ' + r.status);
    tokens.set(email, r.body.accessToken);
  }
  return tokens.get(email)!;
}

type Method = 'get' | 'post' | 'patch' | 'delete';
async function call(method: Method, path: string, body?: object, email = SEED.emails.studentA) {
  const r = http[method](path).set('Authorization', 'Bearer ' + (await token(email))).set('X-University-Id', SEED.uniA);
  return body ? r.send(body) : r;
}

interface Item { id: string; date: string; start: string; minutes: number; title: string; kind: string; source: string; locked?: boolean; done?: boolean; why?: string; rescheduledFrom?: string }
const end = (x: Item) => Number(x.start.slice(0, 2)) * 60 + Number(x.start.slice(3)) + x.minutes;

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  planner = app.get(PlannerService);
  planner.clock = () => NOW;
});
afterAll(async () => {
  await app?.close();
});

describe('My Planner API', () => {
  it('makes the settings once when a first page load asks from several requests at once', async () => {
    const t = await token(SEED.emails.studentA6); // has no settings yet
    const rs = await Promise.all(Array.from({ length: 20 }, () => http.get('/planner').set('Authorization', 'Bearer ' + t).set('X-University-Id', SEED.uniA)));
    expect(rs.map((r) => r.status)).toEqual(Array(20).fill(200));
  });

  let courseId = '';
  let topicIds: string[] = [];

  it('starts with an empty plan and the default settings', async () => {
    const r = await call('get', '/planner');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ today: '2026-12-08', from: '2026-12-08', to: '2026-12-14', items: [], unplaced: [], atRisk: [] });
    expect(r.body.settings).toMatchObject({ timezone: 'UTC', startTime: '16:00', endTime: '23:00', dailyMinutes: 180, horizonDays: 14 });
  });

  it('checks input', async () => {
    expect((await call('patch', '/planner/settings', { startTime: '25:00' })).status).toBe(400);
    expect((await call('patch', '/planner/settings', { startTime: '20:00', endTime: '18:00' })).status).toBe(400);
    expect((await call('patch', '/planner/settings', { timezone: 'Mars/Olympus' })).status).toBe(400);
    expect((await call('post', '/planner/fixed-events', { title: 'x', kind: 'class' })).status).toBe(400);
    expect((await call('patch', '/planner/items/not-a-uuid', { done: true })).status).toBe(400);
  });

  it('plans study for a course and its midterm, around the day off', async () => {
    expect((await call('patch', '/planner/settings', { daysOff: [5] })).status).toBe(200);
    const c = await call('post', '/planner/courses', { title: 'Electronic Circuits', difficulty: 4 });
    expect(c.status).toBe(201);
    courseId = c.body.id;
    for (const title of ['BJT biasing', 'MOSFET amplifiers']) {
      const t = await call('post', `/planner/courses/${courseId}/topics`, { title });
      expect(t.status).toBe(201);
      topicIds.push(t.body.id);
    }
    const a = await call('post', '/planner/assessments', { courseId, title: 'Circuits midterm', type: 'midterm', date: '2026-12-15', time: '10:00', topicIds });
    expect(a.status).toBe(201);

    const r = await call('get', '/planner?to=2026-12-15');
    const items: Item[] = r.body.items;
    expect(items.length).toBeGreaterThan(3);
    expect(items.every((x) => x.source === 'auto')).toBe(true);
    expect(items.some((x) => x.date === '2026-12-11')).toBe(false); // Friday off
    expect(items.find((x) => x.date === '2026-12-14' && x.kind === 'mock-test')).toBeDefined();
    expect(items.find((x) => x.date === '2026-12-15' && x.kind === 'final-review')).toMatchObject({ start: '09:10', minutes: 30 });
  });

  it('refuses topics from another course on an assessment', async () => {
    const other = await call('post', '/planner/courses', { title: 'Signals' });
    const r = await call('post', '/planner/assessments', { courseId: other.body.id, title: 'Quiz', type: 'quiz', date: '2026-12-20', topicIds });
    expect(r.status).toBe(400);
    expect((await call('delete', `/planner/courses/${other.body.id}`)).status).toBe(200);
  });

  it('replans around a class added to the timetable', async () => {
    const f = await call('post', '/planner/fixed-events', { title: 'Circuits lab', kind: 'class', weekday: 2, start: '16:00', end: '19:00' });
    expect(f.status).toBe(201);
    const today: Item[] = (await call('get', '/planner?to=2026-12-08')).body.items;
    expect(today.length).toBeGreaterThan(0);
    for (const x of today) expect(x.start >= '19:10').toBe(true);
  });

  it('keeps free evenings free, keeps travel time, and saves a share of the grade', async () => {
    const s = await call('patch', '/planner/settings', { freeEvenings: [4], eveningStart: '18:00' });
    expect(s.status).toBe(200);
    expect(s.body.settings).toMatchObject({ freeEvenings: [4], eveningStart: '18:00' });
    const thu: Item[] = (await call('get', '/planner?from=2026-12-10&to=2026-12-10')).body.items;
    expect(thu.length).toBeGreaterThan(0);
    for (const x of thu) expect(end(x)).toBeLessThanOrEqual(18 * 60);

    const f = await call('post', '/planner/fixed-events', { title: 'Seminar across town', kind: 'personal', date: '2026-12-12', start: '18:00', end: '19:00', travelMinutes: 30 });
    expect(f.body).toMatchObject({ travelMinutes: 30 });
    const sat: Item[] = (await call('get', '/planner?from=2026-12-12&to=2026-12-12')).body.items;
    for (const x of sat) expect(end(x) + 10 + 30 <= 18 * 60 || x.start >= '19:40').toBe(true);

    const list = (await call('get', '/planner/assessments')).body as { id: string; weightPercent: number | null; topicIds: string[]; done: boolean }[];
    const withTopics = list.find((x) => x.topicIds.length > 0)!;
    const upd = await call('patch', `/planner/assessments/${withTopics.id}`, { weightPercent: 30 });
    expect(upd.body.weightPercent).toBe(30);
    // Fields left out of an edit stay as they were.
    expect(upd.body).toMatchObject({ topicIds: withTopics.topicIds, done: withTopics.done });
    expect((await call('patch', `/planner/assessments/${withTopics.id}`, { weightPercent: 130 })).status).toBe(400);
    await call('patch', '/planner/settings', { freeEvenings: [] });
    await call('delete', `/planner/fixed-events/${f.body.id}`);
  });

  it('keeps a done session and locks a moved one', async () => {
    const before: Item[] = (await call('get', '/planner?from=2026-12-09&to=2026-12-09')).body.items;
    const [first] = before;
    expect(before.length).toBeGreaterThan(1);
    const done = await call('patch', `/planner/items/${first!.id}`, { done: true });
    expect(done.status).toBe(200);
    // Marking one done can change the rest of the day, so take the plan the response returned.
    const next = (done.body.items as Item[]).find((x) => x.date === '2026-12-09' && !x.done)!;
    const moved = await call('patch', `/planner/items/${next.id}`, { start: '22:00', minutes: 45 });
    expect(moved.status).toBe(200);

    const after: Item[] = (await call('get', '/planner?from=2026-12-09&to=2026-12-09')).body.items;
    expect(after.find((x) => x.id === first!.id)).toMatchObject({ done: true, start: first!.start });
    // A finished Learn session marks its topic studied, so it is not planned to be learned again.
    if (first!.kind === 'learn') expect(after.filter((x) => x.title === first!.title)).toHaveLength(1);
    expect(after.find((x) => x.id === next.id)).toMatchObject({ locked: true, start: '22:00', minutes: 45 });
    // Nothing overlaps the moved session.
    const sorted = [...after].sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.start >= `${String(Math.floor(end(sorted[i - 1]!) / 60)).padStart(2, '0')}:${String(end(sorted[i - 1]!) % 60).padStart(2, '0')}`).toBe(true);
  });

  it('a replan that changes nothing keeps every session id', async () => {
    const one: Item[] = (await call('post', '/planner/replan')).body.items;
    const two: Item[] = (await call('post', '/planner/replan')).body.items;
    expect(two.map((x) => x.id)).toEqual(one.map((x) => x.id));
  });

  it("adds and removes the student's own sessions, but not the planner's", async () => {
    const add = await call('post', '/planner/items', { date: '2026-12-10', start: '16:00', minutes: 60, title: 'Group study', courseId });
    expect(add.status).toBe(201);
    const mine = (add.body.items as Item[]).find((x) => x.title === 'Group study')!;
    expect(mine).toMatchObject({ source: 'student', kind: 'student' });
    // The planner left room for it.
    const day = (await call('get', '/planner?from=2026-12-10&to=2026-12-10')).body.items as Item[];
    for (const x of day.filter((y) => y.id !== mine.id)) expect(x.start >= '17:10' || end(x) + 10 <= 16 * 60).toBe(true);

    const auto = day.find((x) => x.source === 'auto')!;
    expect((await call('delete', `/planner/items/${auto.id}`)).status).toBe(409);
    expect((await call('delete', `/planner/items/${mine.id}`)).status).toBe(200);
  });

  it("another member of the university cannot see or change the student's plan", async () => {
    const theirs: Item[] = (await call('get', '/planner?to=2026-12-15')).body.items;
    const target = theirs[0]!;
    const asAdmin = (m: Method, p: string, b?: object) => call(m, p, b, SEED.emails.adminA);
    expect((await asAdmin('patch', `/planner/items/${target.id}`, { done: true })).status).toBe(404);
    expect((await asAdmin('delete', `/planner/courses/${courseId}`)).status).toBe(404);
    const own = (await asAdmin('get', '/planner?to=2026-12-15')).body.items as Item[];
    expect(own.find((x) => x.id === target.id)).toBeUndefined();
    expect((await asAdmin('get', '/planner/courses')).body.map((c: { id: string }) => c.id)).not.toContain(courseId);
  });

  it('rolls the plan forward on a new day and moves what was missed', async () => {
    const tue: Item[] = (await call('get', '/planner?from=2026-12-08&to=2026-12-08')).body.items;
    const missed = tue.find((x) => !x.done)!;
    planner.clock = () => new Date('2026-12-09T08:00:00Z');
    try {
      const r = await call('get', '/planner?from=2026-12-08&to=2026-12-15');
      expect(r.body.today).toBe('2026-12-09');
      const moved = (r.body.items as Item[]).find((x) => x.rescheduledFrom === '2026-12-08' && x.title === missed.title);
      expect(moved).toMatchObject({ why: 'Moved from Tue 8 Dec (unfinished)' });
      expect(moved!.date >= '2026-12-09').toBe(true);
    } finally {
      planner.clock = () => NOW;
    }
  });

  it('writes the plan in the language the student chose, and again when they change it', async () => {
    expect((await call('patch', '/me', { locale: 'ar' })).body.locale).toBe('ar');
    try {
      const ar: Item[] = (await call('get', '/planner?to=2026-12-15')).body.items;
      expect(ar.find((x) => x.kind === 'final-review')?.title).toBe('مراجعة نهائية: Circuits midterm');
      const topical = ar.filter((x) => ['learn', 'practice', 'revise'].includes(x.kind));
      expect(topical.length).toBeGreaterThan(0);
      // Done sessions and the one moved by hand are named again too.
      expect(topical.filter((x) => !/^(تعلّم|تمرين|مراجعة): /.test(x.title)).map((x) => x.title)).toEqual([]);
    } finally {
      expect((await call('patch', '/me', { locale: 'en' })).status).toBe(200);
    }
    const en: Item[] = (await call('get', '/planner?to=2026-12-15')).body.items;
    expect(en.find((x) => x.kind === 'final-review')?.title).toBe('Final review: Circuits midterm');
    expect(en.filter((x) => ['learn', 'practice', 'revise'].includes(x.kind) && !/^(Learn|Practice|Revise): /.test(x.title))).toEqual([]);
  });

  it('the hourly sweep replans only plans whose day has turned over', async () => {
    const later = new Date('2026-12-10T01:00:00Z');
    const first = await planner.sweep(later);
    expect(first.failed).toBe(0);
    expect(first.replanned).toBeGreaterThan(0);
    const again = await planner.sweep(later);
    expect(again.replanned).toBe(0);
  });

  it('deleting a course removes its assessments and planner sessions', async () => {
    expect((await call('delete', `/planner/courses/${courseId}`)).status).toBe(200);
    expect((await call('get', '/planner/assessments')).body).toEqual([]);
    const items: Item[] = (await call('post', '/planner/replan')).body.items;
    expect(items.filter((x) => x.source === 'auto' && !x.done && !x.locked)).toEqual([]);
  });
});

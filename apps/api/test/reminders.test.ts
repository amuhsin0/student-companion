import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import webpush from 'web-push';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { BackgroundService } from '../src/notifications/background.service.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { WakeService } from '../src/notifications/wake.service.js';
import { PlannerService } from '../src/planner/planner.service.js';
import { PushService } from '../src/push/push.service.js';
import { testConfig } from './helpers.js';

// The whole way from a plan to a phone, with the clock set by the test. Baghdad is UTC+3. The days are after today, as
// the database stamps changes with the real time, and a reminder is not written for something changed after its moment.
const at = (local: string) => new Date(`${local}:00+03:00`);
const vapid = webpush.generateVAPIDKeys();
const FCM = 'https://fcm.googleapis.com/fcm/send/';

let app: INestApplication;
let http: ReturnType<typeof request>;
let su: pg.Client;
let clock = at('2030-01-06T12:00');
interface Sent {
  to: string;
  title: string;
  body: string;
  kind: string;
  link: string;
  tag: string;
  ids: string[];
  ttl: number;
  urgency: string;
}
const sent: Sent[] = [];

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
/** Signs someone in with a phone, in Baghdad, with a course of their own. */
async function person(name: string, { phone = true } = {}) {
  await app.get(DbService).provisionGoogleUser('google-' + name, name + '@gmail.com', name, true);
  const token = (await http.post('/auth/dev/login').send({ email: `${name}@gmail.com`, mfa: false })).body.accessToken as string;
  const me = (await http.get('/me').set('Authorization', `Bearer ${token}`)).body;
  const space = me.memberships[0].university.id as string;
  const call = async (m: Method, path: string, body?: object) => {
    const r = http[m](path).set('Authorization', `Bearer ${token}`).set('X-University-Id', space);
    const x = await (body ? r.send(body) : r);
    if (x.status >= 400) throw new Error(`${m} ${path}: ${x.status} ${JSON.stringify(x.body)}`);
    return x.body;
  };
  await call('patch', '/planner/settings', { timezone: 'Asia/Baghdad' });
  if (phone) await http.post('/push/subscriptions').set('Authorization', `Bearer ${token}`).send({ endpoint: FCM + name, keys: { p256dh: 'BPubKey', auth: 'AuthSecret' } });
  const course = (await call('post', '/planner/courses', { title: 'Electronic Circuits' })).id as string;
  const id = me.user?.id ?? (await su.query('SELECT id FROM users WHERE email = $1', [`${name}@gmail.com`])).rows[0].id;
  const pushes = () => sent.filter((s) => s.to === FCM + name);
  const list = async () => (await call('get', '/notifications')) as { id: string; kind: string; title: string; body: string; read: boolean }[];
  return { call, course, id: id as string, space, pushes, list };
}
type Person = Awaited<ReturnType<typeof person>>;

/** Runs the background work at this time, as the server does. */
async function tick(local: string) {
  clock = at(local);
  return app.get(BackgroundService).tick(clock);
}
/** Something for one person to be told, as if a lecturer had written it. */
const update = (p: Person, title: string, when: string) =>
  su.query(`INSERT INTO notification (id, university_id, user_id, kind, title, link, created_at) VALUES (gen_random_uuid(), $1, $2, 'course', $3, '/courses', $4)`, [p.space, p.id, title, at(when)]);
const studied = (p: Person, when: string) => su.query(`UPDATE planner_item SET done = true, updated_at = $2 WHERE user_id = $1 AND date < $2::date`, [p.id, at(when)]);

beforeAll(async () => {
  app = await createApp(testConfig({ VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey }));
  await app.init();
  http = request(app.getHttpServer());
  su = new pg.Client({ connectionString: inject('superUrl') });
  await su.connect();
  for (const S of [PlannerService, NotificationsService]) app.get(S as typeof PlannerService).clock = () => clock;
  app.get(PushService).send = async (s, payload, options) => {
    sent.push({ to: s.endpoint, ...JSON.parse(payload), ttl: options.TTL, urgency: options.urgency });
    return { statusCode: 201 };
  };
});
afterAll(async () => {
  // Nobody here should be looked at by other test files.
  await su?.query(`DELETE FROM push_subscription WHERE endpoint LIKE '${FCM}rem.%'`);
  await su?.end();
  await app?.close();
});

describe('reminders, from the plan to the phone', () => {
  it('reminds of a session 10 minutes before, once', async () => {
    clock = at('2030-01-06T12:00');
    const p = await person('rem.study');
    await p.call('post', '/planner/items', { date: '2030-01-06', start: '17:00', minutes: 50, title: 'Read chapter 3' });
    await tick('2030-01-06T16:49');
    expect(p.pushes()).toEqual([]);
    await tick('2030-01-06T16:50');
    expect(p.pushes()).toEqual([
      expect.objectContaining({ kind: 'study', title: 'Ready to study?', body: 'Your planned session is waiting: Read chapter 3 at 17:00.', link: '/planner', tag: 'study', urgency: 'high', ttl: 25 * 60 }),
    ]);
    await tick('2030-01-06T16:51');
    await p.list();
    await tick('2030-01-06T16:55');
    expect(p.pushes()).toHaveLength(1);
    // Once the session is long under way it is out of the list too.
    clock = at('2030-01-06T17:20');
    expect((await p.list()).filter((n) => n.kind === 'study')).toEqual([]);
  });

  it('follows a session that is moved, and forgets one that is finished or deleted', async () => {
    clock = at('2030-01-06T12:00');
    const p = await person('rem.move');
    const add = async (start: string, title: string) => {
      await p.call('post', '/planner/items', { date: '2030-01-06', start, minutes: 30, title });
      return (await p.call('get', '/planner?from=2030-01-06&to=2030-01-06')).items.find((x: { title: string }) => x.title === title) as { id: string };
    };
    const a = await add('14:00', 'First');
    const b = await add('17:00', 'Second');
    const c = await add('20:00', 'Third');
    await tick('2030-01-06T12:00');
    await p.call('patch', `/planner/items/${a.id}`, { start: '15:00' });
    await p.call('patch', `/planner/items/${b.id}`, { done: true });
    await p.call('delete', `/planner/items/${c.id}`);
    await tick('2030-01-06T13:50');
    expect(p.pushes()).toEqual([]);
    await tick('2030-01-06T14:50');
    await tick('2030-01-06T16:50');
    await tick('2030-01-06T19:50');
    expect(p.pushes().map((s) => s.body)).toEqual(['Your planned session is waiting: First at 15:00.']);
  });

  it('counts down to an exam, and stops when it is done or moved', async () => {
    clock = at('2030-01-06T12:00');
    const p = await person('rem.exam');
    await p.call('put', '/notifications/preferences', { studyLead: null });
    const exam = await p.call('post', '/planner/assessments', { courseId: p.course, title: 'Midterm', type: 'midterm', date: '2030-01-20', time: '10:00' });
    await tick('2030-01-13T08:59');
    expect(p.pushes()).toEqual([]);
    await tick('2030-01-13T09:00');
    expect(p.pushes()).toEqual([expect.objectContaining({ kind: 'exam', title: 'Your Electronic Circuits Midterm is approaching', body: 'Sun 20 Jan at 10:00. Time to review!', urgency: 'normal' })]);
    await tick('2030-01-17T09:00');
    expect(p.pushes()).toHaveLength(2);
    // Moved a week later: what was written is taken back, and the countdown starts again.
    await p.call('patch', `/planner/assessments/${exam.id}`, { date: '2030-01-27' });
    expect((await p.list()).filter((n) => n.kind === 'exam')).toEqual([]);
    await tick('2030-01-19T09:00');
    expect(p.pushes()).toHaveLength(2);
    await tick('2030-01-20T09:00');
    await tick('2030-01-24T09:00');
    expect(p.pushes()).toHaveLength(4);
    expect((await p.list()).filter((n) => n.kind === 'exam')).toHaveLength(1);
    await p.call('patch', `/planner/assessments/${exam.id}`, { done: true });
    expect((await p.list()).filter((n) => n.kind === 'exam')).toEqual([]);
    await tick('2030-01-26T09:00');
    expect(p.pushes()).toHaveLength(4);
  });

  it('says it once more the day before, whatever else was sent, and puts what comes together in one push', async () => {
    clock = at('2030-01-06T12:00');
    const p = await person('rem.day');
    await p.call('put', '/notifications/preferences', { studyLead: null });
    await p.call('post', '/planner/assessments', { courseId: p.course, title: 'Lab report', type: 'report', date: '2030-01-10' });
    await p.call('post', '/planner/assessments', { courseId: p.course, title: 'Final exam', type: 'final', date: '2030-01-10', time: '09:00' });
    for (const [n, when] of [['One', '08:05'], ['Two', '08:20']] as const) {
      await update(p, n, `2030-01-09T${when}`);
      await tick(`2030-01-09T${when}`);
    }
    await update(p, 'Three', '2030-01-09T08:40');
    await tick('2030-01-09T08:40');
    expect(p.pushes().map((s) => s.title)).toEqual(['One', 'Two']); // Two a day: the third waits.
    await tick('2030-01-09T09:00');
    const last = p.pushes().at(-1)!;
    expect(p.pushes()).toHaveLength(3);
    expect(last).toMatchObject({ kind: 'exam', label: 'ZANORA', mixed: true, title: '2 things to remember', link: '/notifications', urgency: 'high' });
    expect(last.body.split('\n')).toEqual(['Your Electronic Circuits Final exam is tomorrow', 'Electronic Circuits Lab report is due tomorrow']);
    // The one that waited comes the next morning, not before.
    await tick('2030-01-09T21:00');
    expect(p.pushes()).toHaveLength(3);
    await tick('2030-01-10T08:00');
    expect(p.pushes().slice(3).map((s) => s.title)).toEqual(['Three']);
  });

  it('is quiet at night, and at any hours the person chose', async () => {
    clock = at('2030-01-06T12:00');
    const p = await person('rem.quiet');
    await update(p, 'Late news', '2030-01-06T22:30');
    await tick('2030-01-06T22:30');
    await tick('2030-01-07T07:59');
    expect(p.pushes()).toEqual([]);
    await tick('2030-01-07T08:00');
    expect(p.pushes().map((s) => s.title)).toEqual(['Late news']);
    await p.call('put', '/notifications/preferences', { quiet: null });
    await update(p, 'Night owl', '2030-01-07T23:30');
    await tick('2030-01-07T23:30');
    expect(p.pushes().map((s) => s.title)).toEqual(['Late news', 'Night owl']);
  });

  it('does not push what was read, removed or turned off', async () => {
    clock = at('2030-01-06T22:30');
    const p = await person('rem.read');
    for (const t of ['Read', 'Removed', 'Kept']) await update(p, t, '2030-01-06T22:30');
    await tick('2030-01-06T22:30'); // Quiet: all three wait.
    const by = new Map((await p.list()).map((n) => [n.title, n.id]));
    await p.call('post', `/notifications/${by.get('Read')}/read`);
    await p.call('delete', `/notifications/${by.get('Removed')}`);
    await tick('2030-01-07T08:00');
    expect(p.pushes().map((s) => s.title)).toEqual(['Kept']);

    await p.call('put', '/notifications/preferences', { enabled: false });
    await update(p, 'While off', '2030-01-07T12:00');
    await tick('2030-01-07T12:00');
    expect(p.pushes()).toHaveLength(1);
    expect(await p.call('get', '/notifications/count')).toEqual({ unread: 0 });
    // Not sent late when they are turned on again, but it is in the list.
    await p.call('put', '/notifications/preferences', { enabled: true });
    await tick('2030-01-07T13:00');
    expect(p.pushes()).toHaveLength(1);
    expect((await p.list()).map((n) => n.title)).toContain('While off');
  });

  it('stops study reminders after three days without study, and starts again after it', async () => {
    clock = at('2030-02-01T12:00');
    const p = await person('rem.stop');
    for (let d = 3; d <= 9; d++) await p.call('post', '/planner/items', { date: `2030-02-0${d}`, start: '18:00', minutes: 50, title: 'Session' });
    for (let d = 3; d <= 7; d++) await tick(`2030-02-0${d}T17:50`);
    const study = () => p.pushes().filter((s) => s.kind === 'study');
    expect(study()).toHaveLength(3);
    expect(study()[2]!.body).toMatch(/last reminder for now/);
    expect((await p.call('get', '/notifications/preferences')).studyPaused).toBe(true);
    await studied(p, '2030-02-07T19:00');
    expect((await p.call('get', '/notifications/preferences')).studyPaused).toBe(false);
    await tick('2030-02-08T17:50');
    expect(study()).toHaveLength(4);
  });

  it('writes in the language they read', async () => {
    clock = at('2030-01-06T12:00');
    const p = await person('rem.lang');
    await p.call('patch', '/me', { locale: 'ckb' });
    await p.call('post', '/planner/items', { date: '2030-01-06', start: '17:00', minutes: 50, title: 'Physics' });
    await tick('2030-01-06T16:50');
    expect(p.pushes()).toEqual([expect.objectContaining({ title: '\u200fئامادەیت بۆ خوێندن؟', body: '\u200fکاتی خوێندنەکەت چاوەڕێتە: Physics کاتژمێر 17:00.', lang: 'ckb' })]);
  });

  it('shows reminders in the app to people without a phone turned on', async () => {
    clock = at('2030-01-06T12:00');
    const p = await person('rem.none', { phone: false });
    await p.call('post', '/planner/assessments', { courseId: p.course, title: 'Quiz 1', type: 'quiz', date: '2030-01-13' });
    clock = at('2030-01-06T12:30');
    const found = await p.list();
    expect(found).toEqual([expect.objectContaining({ kind: 'exam', title: 'Your Electronic Circuits Quiz 1 is approaching', body: 'Sun 13 Jan. Time to review!', read: false })]);
    // Removed, it does not come back.
    await p.call('delete', `/notifications/${found[0]!.id}`);
    clock = at('2030-01-06T12:40');
    await p.call('post', '/planner/items', { date: '2030-01-08', start: '17:00', minutes: 50, title: 'Anything' });
    expect(await p.list()).toEqual([]);
  });
});

describe('waking up for the next reminder, where no server runs all the time', () => {
  it('leaves the work to the version of the API that is online', async () => {
    const wake = app.get(WakeService);
    expect(await wake.isCurrent()).toBe(true); // Not on Vercel.
    vi.stubEnv('VERCEL_DEPLOYMENT_ID', 'dpl_old');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'api.example.test');
    const answers = [Response.json({ ok: true, version: 'dpl_old' }), Response.json({ ok: true, version: 'dpl_new' }), new Response('', { status: 503 })];
    const asked = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answers.shift()!);
    try {
      expect(await wake.isCurrent()).toBe(true);
      expect(await wake.isCurrent()).toBe(false);
      expect(await wake.isCurrent()).toBe(true); // No answer: the reminders still have to go.
      expect(asked.mock.calls[0]![0]).toBe('https://api.example.test/health');
    } finally {
      vi.unstubAllEnvs();
      asked.mockRestore();
    }
  });

  it('books one call at a time, for the soonest thing to do, and books again if booking fails', async () => {
    const wake = app.get(WakeService);
    const booked: { at: string; seconds: number }[] = [];
    let broken = false;
    wake.book = async (when, seconds) => {
      if (broken) throw new Error('queue is down');
      booked.push({ at: when.toISOString(), seconds });
    };
    expect(await wake.arm(at('2031-03-02T12:00'))).toBeNull(); // Off, except online.
    wake.enabled = true;
    try {
      // Only this person has a phone now.
      await su.query('DELETE FROM push_subscription');
      await su.query('UPDATE reminder_clock SET wake_at = NULL');
      clock = at('2031-03-02T12:00');
      const p = await person('rem.wake');
      await p.call('post', '/planner/items', { date: '2031-03-02', start: '17:00', minutes: 50, title: 'Later' });
      await tick('2031-03-02T12:00');
      expect(booked).toEqual([{ at: at('2031-03-02T16:50').toISOString(), seconds: 17_400 }]);
      await tick('2031-03-02T12:05');
      expect(booked).toHaveLength(1);
      // Something sooner needs its own call.
      await p.call('post', '/planner/items', { date: '2031-03-02', start: '14:00', minutes: 50, title: 'Sooner' });
      await tick('2031-03-02T12:06');
      expect(booked.at(-1)!.at).toBe(at('2031-03-02T13:50').toISOString());
      // The call comes: the reminder goes, and the next one is booked. It could not be: the following run books it.
      broken = true;
      await tick('2031-03-02T13:50');
      expect(p.pushes()).toHaveLength(1);
      expect(booked).toHaveLength(2);
      broken = false;
      await tick('2031-03-02T13:51');
      expect(booked.at(-1)!.at).toBe(at('2031-03-02T16:50').toISOString());
    } finally {
      wake.enabled = false;
    }
  });
});

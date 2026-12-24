import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import webpush from 'web-push';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { isPushEndpoint, PushService } from '../src/push/push.service.js';
import { makeTicket } from '../src/push/ticket.js';
import { testConfig } from './helpers.js';
import { SEED } from './seed.js';

const vapid = webpush.generateVAPIDKeys();
const KEY = randomBytes(32).toString('base64');
const FCM = 'https://fcm.googleapis.com/fcm/send/';

let app: INestApplication;
let http: ReturnType<typeof request>;
let su: pg.Client;
let push: PushService;
const sent: { endpoint: string; payload: Record<string, string> }[] = [];
let reply: (endpoint: string) => number = () => 201;

async function signIn(email: string) {
  const r = await http.post('/auth/dev/login').send({ email, mfa: true });
  return { token: r.body.accessToken as string, id: r.body.user?.id as string | undefined };
}
const as = (token: string) => ({
  get: (p: string) => http.get(p).set('Authorization', `Bearer ${token}`),
  post: (p: string, b: object) => http.post(p).set('Authorization', `Bearer ${token}`).send(b),
  delete: (p: string, b: object) => http.delete(p).set('Authorization', `Bearer ${token}`).send(b),
});
const userId = async (email: string) => (await su.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id as string;
const notify = (user: string, title: string, extra: { kind?: string; read?: boolean } = {}) =>
  su.query(
    `INSERT INTO notification (id, university_id, user_id, kind, title, body, link, read_at) VALUES (gen_random_uuid(), $1, $2, $3, $4, 'Body', '/planner', $5)`,
    [SEED.uniA, user, extra.kind ?? 'course', title, extra.read ? new Date() : null],
  );
const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: 'BPubKey', auth: 'AuthSecret' } });

beforeAll(async () => {
  app = await createApp(testConfig({ VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, SSO_SECRET_KEY: KEY }));
  await app.init();
  http = request(app.getHttpServer());
  su = new pg.Client({ connectionString: inject('superUrl') });
  await su.connect();
  push = app.get(PushService);
  push.send = async (s, payload) => {
    const status = reply(s.endpoint);
    if (status >= 400) throw Object.assign(new Error('push service said no'), { statusCode: status });
    sent.push({ endpoint: s.endpoint, payload: JSON.parse(payload) });
    return { statusCode: status };
  };
});
afterAll(async () => {
  await su?.end();
  await app?.close();
});

describe('push notifications', () => {
  it('only accepts addresses of real browser push services', () => {
    expect(isPushEndpoint(`${FCM}abc`)).toBe(true);
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true);
    expect(isPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
    expect(isPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=abc')).toBe(true);
    for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://169.254.169.254/x', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'nonsense']) {
      expect(isPushEndpoint(bad), bad).toBe(false);
    }
  });

  it('gives signed-in people the public key, and refuses other addresses', async () => {
    const { token } = await signIn('push.one@example.com');
    expect((await as(token).get('/push/key')).body).toEqual({ publicKey: vapid.publicKey });
    expect((await http.get('/push/key')).status).toBe(401);
    expect((await as(token).post('/push/subscriptions', sub('https://internal.example/hook'))).status).toBe(400);
  });

  it('sends a new notification once to each of the person’s devices, and nothing they read or turned off', async () => {
    const { token } = await signIn('push.two@example.com');
    const me = await userId('push.two@example.com');
    expect((await as(token).post('/push/subscriptions', sub(`${FCM}two-phone`))).status).toBe(204);
    expect((await as(token).post('/push/subscriptions', sub(`${FCM}two-laptop`))).status).toBe(204);
    await su.query(`INSERT INTO notification_preference (id, university_id, user_id, exams, quiet_from, quiet_to, updated_at) VALUES (gen_random_uuid(), $1, $2, false, NULL, NULL, now())`, [SEED.uniA, me]);
    await notify(me, 'Lab moved');
    await notify(me, 'Already seen', { read: true });
    await notify(me, 'Turned off', { kind: 'exam' });

    sent.length = 0;
    await push.tick();
    const mine = sent.filter((s) => s.endpoint.startsWith(`${FCM}two-`));
    expect(mine.map((s) => s.endpoint).sort()).toEqual([`${FCM}two-laptop`, `${FCM}two-phone`]);
    expect(mine[0]!.payload).toMatchObject({ title: 'Lab moved', body: 'Body', link: '/planner' });

    sent.length = 0;
    await push.tick();
    expect(sent.filter((s) => s.endpoint.startsWith(`${FCM}two-`))).toEqual([]);
    expect((await su.query('SELECT count(*)::int n FROM notification WHERE user_id = $1 AND push_due', [me])).rows[0].n).toBe(0);
  });

  it('forgets a device the push service says is gone', async () => {
    const { token } = await signIn('push.three@example.com');
    const me = await userId('push.three@example.com');
    await as(token).post('/push/subscriptions', sub(`${FCM}three-gone`));
    // Whatever the time is now, it is not in their quiet hours.
    await su.query(`INSERT INTO notification_preference (id, university_id, user_id, quiet_from, quiet_to, updated_at) VALUES (gen_random_uuid(), $1, $2, NULL, NULL, now())`, [SEED.uniA, me]);
    reply = (e) => (e === `${FCM}three-gone` ? 410 : 201);
    await notify(me, 'Hello');
    await push.tick();
    reply = () => 201;
    expect((await su.query('SELECT count(*)::int n FROM push_subscription WHERE endpoint = $1', [`${FCM}three-gone`])).rows[0].n).toBe(0);
  });

  it('moves a device to whoever signs in on it, and each person sees and removes only their own', async () => {
    const a = await signIn('push.four@example.com');
    const b = await signIn('push.five@example.com');
    const shared = `${FCM}shared-tablet`;
    await as(a.token).post('/push/subscriptions', sub(shared));
    await as(b.token).post('/push/subscriptions', sub(shared));
    const owner = (await su.query('SELECT user_id FROM push_subscription WHERE endpoint = $1', [shared])).rows;
    expect(owner).toEqual([{ user_id: await userId('push.five@example.com') }]);

    // A cannot remove B's device.
    expect((await as(a.token).delete('/push/subscriptions', { endpoint: shared })).status).toBe(204);
    expect((await su.query('SELECT count(*)::int n FROM push_subscription WHERE endpoint = $1', [shared])).rows[0].n).toBe(1);
    expect((await as(b.token).delete('/push/subscriptions', { endpoint: shared })).status).toBe(204);
    expect((await su.query('SELECT count(*)::int n FROM push_subscription WHERE endpoint = $1', [shared])).rows[0].n).toBe(0);
  });

  it('saves the Android app on a phone with a ticket from the page, and only as long as the ticket is good', async () => {
    const phone = 'phone-seven-0123456';
    const { token } = await signIn('push.seven@example.com');
    const me = await userId('push.seven@example.com');
    expect((await as(token).get(`/push/app/${phone}`)).body).toEqual({ on: false, endpoint: null, at: null });
    expect((await http.post('/push/app/ticket').send({ device: phone })).status).toBe(401);
    const { ticket } = (await as(token).post('/push/app/ticket', { device: phone })).body as { ticket: string };

    const app = (t: string, endpoint = `${FCM}seven-app`) => http.post('/push/app').send({ ticket: t, ...sub(endpoint) });
    // Someone else's id or another phone put into a real ticket, an old one, and an address that is not a push service.
    const other = await userId('push.two@example.com');
    for (const bad of [ticket.replace(me, other), ticket.replace(phone, 'phone-other-0123456'), makeTicket(KEY, me, phone, Date.now() - 16 * 60_000), makeTicket(randomBytes(32).toString('base64'), me, phone), 'nonsense']) {
      expect((await app(bad)).status, bad).toBe(403);
    }
    expect((await app(ticket, 'https://internal.example/hook')).status).toBe(400);
    expect((await as(token).get(`/push/app/${phone}`)).body.on).toBe(false);

    expect((await app(ticket)).status).toBe(204);
    const saved = (await as(token).get(`/push/app/${phone}`)).body as { on: boolean; endpoint: string; at: string };
    expect(saved).toEqual({ on: true, endpoint: `${FCM}seven-app`, at: expect.any(String) });
    // Nobody else sees it.
    expect((await as((await signIn('push.two@example.com')).token).get(`/push/app/${phone}`)).body.on).toBe(false);

    // Google gave the phone a new address: the page passes it on, and the phone still has one row.
    expect((await as(token).post('/push/subscriptions', { ...sub(`${FCM}seven-app-new`), device: phone })).status).toBe(204);
    expect((await su.query('SELECT endpoint FROM push_subscription WHERE user_id = $1', [me])).rows).toEqual([{ endpoint: `${FCM}seven-app-new` }]);
    expect((await as(token).delete('/push/subscriptions', { device: phone })).status).toBe(204);
    expect((await as(token).get(`/push/app/${phone}`)).body.on).toBe(false);
  });

  it('gives a phone to whoever turns it on last, and only they can turn it off', async () => {
    const phone = 'phone-eight-0123456';
    const a = await signIn('push.eight@example.com');
    const b = await signIn('push.nine@example.com');
    const turnOn = async (token: string) => {
      const { ticket } = (await as(token).post('/push/app/ticket', { device: phone })).body as { ticket: string };
      expect((await http.post('/push/app').send({ ticket, ...sub(`${FCM}eight-app`) })).status).toBe(204);
    };
    await turnOn(a.token);
    await turnOn(b.token);
    expect((await as(a.token).get(`/push/app/${phone}`)).body.on).toBe(false);
    await as(a.token).delete('/push/subscriptions', { device: phone });
    expect((await as(b.token).get(`/push/app/${phone}`)).body.on).toBe(true);
  });

  it('tells the browsers from before that the app took over, but not one turned on later', async () => {
    const phone = 'phone-ten-012345678';
    const { token } = await signIn('push.ten@example.com');
    const me = await userId('push.ten@example.com');
    await su.query(`INSERT INTO notification_preference (id, university_id, user_id, quiet_from, quiet_to, updated_at) VALUES (gen_random_uuid(), $1, $2, NULL, NULL, now())`, [SEED.uniA, me]);
    await as(token).post('/push/subscriptions', sub(`${FCM}ten-old`));
    const app = { ...sub(`${FCM}ten-app`), device: phone };
    await as(token).post('/push/subscriptions', app);
    await as(token).post('/push/subscriptions', sub(`${FCM}ten-tablet`));
    // Saved again, the same phone changes nothing for the others.
    await as(token).post('/push/subscriptions', app);

    sent.length = 0;
    await notify(me, 'Lab moved');
    await push.tick();
    const got = Object.fromEntries(sent.filter((s) => s.endpoint.startsWith(`${FCM}ten-`)).map((s) => [s.endpoint.slice(FCM.length), s.payload]));
    expect(Object.keys(got).sort()).toEqual(['ten-app', 'ten-old', 'ten-tablet']);
    expect(got['ten-old']).toMatchObject({ title: 'Lab moved', inApp: true });
    expect(got['ten-app']).toMatchObject({ title: 'Lab moved', kind: 'course', label: 'Course update' });
    expect(got['ten-app']).not.toHaveProperty('inApp');
    expect(got['ten-tablet']).not.toHaveProperty('inApp');
  });

  it('the API role cannot read other people’s devices or write subscriptions directly', async () => {
    const api = new pg.Client({ connectionString: inject('apiUrl') });
    await api.connect();
    try {
      await api.query('BEGIN');
      await api.query(`SELECT set_config('app.user_id', $1, true)`, [SEED.studentA]);
      expect((await api.query('SELECT count(*)::int n FROM push_subscription')).rows[0].n).toBe(0);
      await expect(api.query(`INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth) VALUES (gen_random_uuid(), $1, 'https://fcm.googleapis.com/x', 'k', 'a')`, [SEED.studentA])).rejects.toThrow(/permission denied/);
    } finally {
      await api.query('ROLLBACK');
      await api.end();
    }
  });
});

describe('push notifications when not set up', () => {
  it('says so, and refuses to save devices', async () => {
    const off = await createApp(testConfig());
    await off.init();
    try {
      const h = request(off.getHttpServer());
      const t = (await h.post('/auth/dev/login').send({ email: 'push.six@example.com', mfa: true })).body.accessToken;
      expect((await h.get('/push/key').set('Authorization', `Bearer ${t}`)).body).toEqual({ publicKey: null });
      expect((await h.post('/push/subscriptions').set('Authorization', `Bearer ${t}`).send(sub(`${FCM}off`))).status).toBe(400);
    } finally {
      await off.close();
    }
  });
});

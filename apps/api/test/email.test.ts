import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { digestMail } from '../src/email/digest.js';
import { EmailService, type OutgoingMail } from '../src/email/email.service.js';
import { testConfig, WEB } from './helpers.js';
import { SEED } from './seed.js';

const SMTP = { SMTP_USER: 'zanora.test@example.com', SMTP_PASS: 'not-a-real-password' };

let app: INestApplication;
let http: ReturnType<typeof request>;
let su: pg.Client;
let email: EmailService;
const sent: OutgoingMail[] = [];
let fail: (to: string) => object | null = () => null;

async function signIn(address: string) {
  const r = await http.post('/auth/dev/login').send({ email: address, mfa: true });
  return { token: r.body.accessToken as string, id: (await su.query('SELECT id FROM users WHERE email = $1', [address])).rows[0].id as string };
}
const to = (address: string) => sent.filter((m) => m.to === address);

/** A time zone where it is about this hour now, so tests do not depend on when they run. */
function zoneAt(hour: number) {
  let off = hour - new Date().getUTCHours();
  if (off > 14) off -= 24;
  if (off < -12) off += 24;
  return off === 0 ? 'Etc/UTC' : `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}`;
}
const setZone = (user: string, zone: string) =>
  su.query(
    `INSERT INTO planner_settings (id, university_id, user_id, timezone, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, now())
     ON CONFLICT (university_id, user_id) DO UPDATE SET timezone = EXCLUDED.timezone, updated_at = now()`,
    [SEED.uniA, user, zone],
  );
const notify = (user: string, title: string, extra: { kind?: string; read?: boolean; body?: string; link?: string } = {}) =>
  su.query(
    `INSERT INTO notification (id, university_id, user_id, kind, title, body, link, read_at, push_due) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, false)`,
    [SEED.uniA, user, extra.kind ?? 'course', title, extra.body ?? 'Body', extra.link ?? '/planner', extra.read ? new Date() : null],
  );
const digestAt = async (user: string) => (await su.query('SELECT email_digest_at FROM users WHERE id = $1', [user])).rows[0].email_digest_at as Date | null;

beforeAll(async () => {
  app = await createApp(testConfig(SMTP));
  await app.init();
  http = request(app.getHttpServer());
  su = new pg.Client({ connectionString: inject('superUrl') });
  await su.connect();
  email = app.get(EmailService);
  email.send = async (m) => {
    const e = fail(m.to);
    if (e) throw Object.assign(new Error('mail server said no'), e);
    sent.push(m);
    return {};
  };
});
afterAll(async () => {
  await su?.end();
  await app?.close();
});

describe('the daily email', () => {
  it('sends one summary a day, in the person’s language, with only what still matters to them', async () => {
    const a = await signIn('email.one@example.com');
    await su.query(`UPDATE users SET locale = 'ar', display_name = 'Sara Ali' WHERE id = $1`, [a.id]);
    await setZone(a.id, zoneAt(12));
    await su.query(`INSERT INTO notification_preference (id, university_id, user_id, exams, updated_at) VALUES (gen_random_uuid(), $1, $2, false, now())`, [SEED.uniA, a.id]);
    await notify(a.id, 'Lab <b>moved</b>', { body: '<script>alert(1)</script> Room 4' });
    await notify(a.id, 'Already seen', { read: true });
    await notify(a.id, 'Muted reminder', { kind: 'exam' });
    await notify(a.id, 'Study reminder', { kind: 'study' });
    await notify(a.id, 'Removed one');
    await notify(a.id, 'Past one', { kind: 'assignment' });
    await su.query(`UPDATE notification SET dismissed_at = now() WHERE user_id = $1 AND title = 'Removed one'`, [a.id]);
    await su.query(`UPDATE notification SET expires_at = now() WHERE user_id = $1 AND title = 'Past one'`, [a.id]);

    sent.length = 0;
    await email.tick();
    const [m, ...more] = to('email.one@example.com');
    expect(more).toEqual([]);
    expect(m!.subject).toBe('إشعار جديد في ZANORA');
    expect(m!.from).toBe('"ZANORA" <zanora.test@example.com>');
    expect(m!.html).toContain('dir="rtl"');
    expect(m!.html).toContain('مرحبًا Sara،');
    expect(m!.html).toContain('Lab &lt;b&gt;moved&lt;/b&gt;');
    expect(m!.html).toContain('&lt;script&gt;');
    expect(m!.html).not.toContain('<script>');
    expect(m!.html).not.toContain('Already seen');
    for (const t of ['Muted reminder', 'Study reminder', 'Removed one', 'Past one']) expect(m!.html).not.toContain(t);
    expect(m!.text).toContain(`${WEB}/planner`);
    expect(m!.headers['List-Unsubscribe']).toMatch(new RegExp(`^<http://api\\.test/email/unsubscribe\\?u=${a.id}&t=[\\w-]{32}>$`));
    expect(m!.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');

    // Not twice in a day, even with something new.
    await notify(a.id, 'Second');
    await email.tick();
    expect(to('email.one@example.com')).toHaveLength(1);

    // The next day: only what came after the last one.
    await su.query(`UPDATE notification SET created_at = now() - interval '2 days' WHERE user_id = $1 AND title LIKE 'Lab%'`, [a.id]);
    await su.query(`UPDATE users SET email_digest_at = now() - interval '1 day' WHERE id = $1`, [a.id]);
    sent.length = 0;
    await email.tick();
    const [next] = to('email.one@example.com');
    expect(next!.html).toContain('Second');
    expect(next!.html).not.toContain('Lab');
  });

  it('waits until 07:00 where the person is, and sends nothing to people who turned it off in Settings', async () => {
    const early = await signIn('email.two@example.com');
    await setZone(early.id, zoneAt(3));
    await notify(early.id, 'Too early');

    const off = await signIn('email.three@example.com');
    await setZone(off.id, zoneAt(12));
    await notify(off.id, 'Not wanted');
    const me = (await http.get('/me').set('Authorization', `Bearer ${off.token}`)).body;
    expect(me.user.emailDigest).toBe(true);
    expect(me.emailAvailable).toBe(true);
    const patched = await http.patch('/me').set('Authorization', `Bearer ${off.token}`).send({ emailDigest: false });
    expect(patched.status).toBe(200);
    expect(patched.body.emailDigest).toBe(false);

    sent.length = 0;
    await email.tick();
    expect(to('email.two@example.com')).toEqual([]);
    expect(to('email.three@example.com')).toEqual([]);
    expect(await digestAt(early.id)).toBeNull();
  });

  it('stops from the link in the email without signing in, and refuses a forged link', async () => {
    const d = await signIn('email.four@example.com');
    const other = await signIn('email.five@example.com');
    const link = new URL(email.stopLinks(d.id).oneClick);
    const u = link.searchParams.get('u')!;
    const t = link.searchParams.get('t')!;
    const on = async (id: string) => (await su.query('SELECT email_digest FROM users WHERE id = $1', [id])).rows[0].email_digest as boolean;

    expect((await http.post(`/email/unsubscribe?u=${u}&t=${t.replace(/^./, (c) => (c === 'A' ? 'B' : 'A'))}`).type('form').send('List-Unsubscribe=One-Click')).status).toBe(400);
    expect((await http.post(`/email/unsubscribe?u=${other.id}&t=${t}`).type('form').send('List-Unsubscribe=One-Click')).status).toBe(400);
    expect((await http.post('/email/unsubscribe').send({ u: 'not-an-id', t })).status).toBe(400);
    expect(await on(d.id)).toBe(true);
    expect(await on(other.id)).toBe(true);

    // A mail app's one-click button.
    expect((await http.post(`/email/unsubscribe?u=${u}&t=${t}`).type('form').send('List-Unsubscribe=One-Click')).status).toBe(200);
    expect(await on(d.id)).toBe(false);

    // The page the link in the email opens.
    await su.query('UPDATE users SET email_digest = true WHERE id = $1', [d.id]);
    expect((await http.post('/email/unsubscribe').send({ u, t })).status).toBe(200);
    expect(await on(d.id)).toBe(false);

    const opened = await http.get(`/email/unsubscribe?u=${u}&t=${t}`);
    expect(opened.status).toBe(302);
    expect(opened.headers.location).toBe(`${WEB}/unsubscribe?u=${u}&t=${t}`);
  });

  it('tries again on the next run when sending fails, and skips for today an address the mail server refuses', async () => {
    const e = await signIn('email.six@example.com');
    await setZone(e.id, zoneAt(12));
    await notify(e.id, 'Try again');
    fail = (address) => (address === 'email.six@example.com' ? { code: 'EAUTH', responseCode: 535 } : null);
    sent.length = 0;
    await email.tick();
    expect(to('email.six@example.com')).toEqual([]);
    expect(await digestAt(e.id)).toBeNull();
    fail = () => null;
    await email.tick();
    expect(to('email.six@example.com')).toHaveLength(1);

    const f = await signIn('email.seven@example.com');
    await setZone(f.id, zoneAt(12));
    await notify(f.id, 'Nobody home');
    fail = (address) => (address === 'email.seven@example.com' ? { code: 'EENVELOPE', responseCode: 550, rejected: [address] } : null);
    await email.tick();
    fail = () => null;
    expect(await digestAt(f.id)).not.toBeNull();
    await email.tick();
    expect(to('email.seven@example.com')).toEqual([]);
  });

  it('lists the newest and counts the rest, in each language', () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ title: `Item ${i}`, body: null, link: i ? '/planner' : 'https://evil.test/x' }));
    const en = digestMail({ lang: 'en', name: null, items, total: 25 }, { web: WEB, stop: `${WEB}/unsubscribe?u=x&t=y` });
    expect(en.subject).toBe('25 new notifications in ZANORA');
    expect(en.text).toContain('…and 5 more');
    expect(en.text).toContain(`${WEB}/notifications`);
    expect(en.html).not.toContain('evil.test');
    expect(en.html).toContain('dir="ltr"');
    expect(digestMail({ lang: 'ckb', name: null, items: items.slice(0, 1), total: 1 }, { web: WEB, stop: 's' }).subject).toBe('1 ئاگادارکردنەوەی نوێ لە ZANORA');
    expect(digestMail({ lang: 'kmr', name: null, items: items.slice(0, 2), total: 2 }, { web: WEB, stop: 's' }).html).toContain('lang="kmr-Arab"');
    expect(digestMail({ lang: 'xx', name: null, items: items.slice(0, 1), total: 1 }, { web: WEB, stop: 's' }).subject).toBe('1 new notification in ZANORA');
  });
});

describe('the daily email when not set up', () => {
  it('is not offered, and sends nothing', async () => {
    const off = await createApp(testConfig());
    await off.init();
    try {
      const h = request(off.getHttpServer());
      const t = (await h.post('/auth/dev/login').send({ email: 'email.eight@example.com', mfa: true })).body.accessToken;
      expect((await h.get('/me').set('Authorization', `Bearer ${t}`)).body.emailAvailable).toBe(false);
      expect(await off.get(EmailService).tick()).toBe(0);
    } finally {
      await off.close();
    }
  });

  it('needs both the address and the password', () => {
    expect(() => testConfig({ SMTP_USER: 'a@example.com' })).toThrow(/SMTP/);
  });
});

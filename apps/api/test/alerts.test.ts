import type { Server } from 'node:http';
import net from 'node:net';
import { Logger, type INestApplication } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { alertMail } from '../src/alerts/alert-mail.js';
import { AlertsService } from '../src/alerts/alerts.service.js';
import { clean, cleanPlace, describe as problemOf, device, frames, keyOf } from '../src/alerts/clean.js';
import { createApp } from '../src/create-app.js';
import { DbService } from '../src/common/db.service.js';
import { EmailService, type OutgoingMail } from '../src/email/email.service.js';
import { LibraryService } from '../src/library/library.service.js';
import { testConfig } from './helpers.js';

const SECRET = 'e'.repeat(40);
const SMTP = { SMTP_USER: 'zanora.test@example.com', SMTP_PASS: 'not-a-real-password' };
let app: INestApplication;
let http: ReturnType<typeof request>;
let su: pg.Client;
let alerts: AlertsService;
let sent: OutgoingMail[] = [];
let mailWorks = true;

type Row = { source: string; name: string; message: string; place: string; detail: string; count: number; unsent: number };
const saved = async () => {
  await alerts.settled();
  return (await su.query<Row>('SELECT source, name, message, place, detail, count, unsent FROM error_report ORDER BY first_at, key')).rows;
};
/** As if this much time had passed since the emails and problems so far. */
const later = (hours: number) => su.query(`UPDATE error_report SET emailed_at = emailed_at - make_interval(hours => $1), last_at = last_at - make_interval(hours => $1)`, [hours]);

beforeAll(async () => {
  app = await createApp(testConfig({ ...SMTP, CRON_SECRET: SECRET }));
  await app.init();
  http = request(app.getHttpServer());
  su = new pg.Client({ connectionString: inject('superUrl') });
  await su.connect();
  alerts = app.get(AlertsService);
  app.get(EmailService).send = async (m) => {
    if (!mailWorks) throw Object.assign(new Error('mail server said no'), { code: 'EAUTH' });
    sent.push(m);
  };
});
beforeEach(async () => {
  await alerts.settled();
  await su.query('DELETE FROM error_report');
  sent = [];
  mailWorks = true;
});
afterAll(async () => {
  await app?.close();
  await su?.end();
});

describe('what is left out of an alert', () => {
  it('takes out what people wrote, and who they are', () => {
    const secrets = ['Rahma', 'rahma@example.com', 'سارة', 'diary', '07501234567', '10.1.2.3', '0190a000-0000-7000-8000-000000000a01', 'eyJhbGciOiJFUzI1NiJ9abc123', 'token=abc'];
    const nasty = [
      `Unexpected token 'R', "Rahma "my diary" said" is not valid JSON`,
      `Unexpected token 'R', "Rahma my diary is long and cut off he`,
      `Bad value 'Rahma wrote a diary' for rahma@example.com from 10.1.2.3`,
      `Could not send to <rahma@example.com>, phone 07501234567`,
      `duplicate key value: سارة, id 0190a000-0000-7000-8000-000000000a01`,
      `Fetch https://site.example/x?token=abc&name=Rahma failed with eyJhbGciOiJFUzI1NiJ9abc123`,
      `invalid input syntax for type uuid: "Rahma"`,
      'Value `Rahma has a diary` is out of range',
      '“Rahma’s diary” is too long',
      '“Rahma’s diary with no end',
    ];
    for (const text of nasty) for (const s of secrets) expect(clean(text), text).not.toContain(s);
  });

  it('keeps what helps to find the fault', () => {
    expect(clean("Cannot read properties of undefined (reading 'title')")).toBe('Cannot read properties of undefined (reading title)');
    expect(clean("Can't find variable: foo, and it isn't here")).toBe("Can't find variable: foo, and it isn't here");
    expect(clean('null value in column "due_date" of relation "flashcard" violates not-null constraint')).toBe('null value in column due_date of relation flashcard violates not-null constraint');
  });

  it('takes only the last line of a Prisma error, which prints the whole row first', () => {
    const e = Object.assign(new Error('\nInvalid `prisma.studyNote.create()` invocation:\n\n{\n  data: {\n    title: "My diary",\n    body: "Dear Rahma"\n  }\n}\n\nUnique constraint failed on the fields: (`id`)'), { name: 'PrismaClientKnownRequestError', code: 'P2002' });
    const p = problemOf('server', e, 'POST /library/notes');
    expect(p).toMatchObject({ name: 'PrismaClientKnownRequestError P2002', message: 'Unique constraint failed on the fields: (id)' });
    expect(JSON.stringify(p)).not.toMatch(/diary|Rahma/);
  });

  it('takes function and file names from a stack, in every browser’s way of writing one, and nothing else', () => {
    const chrome = 'TypeError: "Dear Rahma"\n    at saveNote (/var/task/apps/api/dist/library/library.service.js:88:11)\n    at async Object.run (C:\\code\\x.ts:4:2)\n    at next (/var/task/node_modules/express/lib/router.js:1:2)';
    expect(frames(chrome)).toEqual(['saveNote (library.service.js:88)', 'Object.run (x.ts:4)']);
    expect(frames('r@https://site.example/_next/static/chunks/a1b2.js?dpl=secret:1:2345\nhttps://site.example/c.js:3:4')).toEqual(['r (a1b2.js:1:2345)', 'c.js:3']);
  });

  it('takes ids and searches out of addresses, and shortens the browser’s name', () => {
    expect(cleanPlace('GET /courses/0190a000-0000-7000-8000-000000000a01/topics?name=Rahma#x')).toBe('GET /courses/:id/topics');
    expect(device('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36')).toBe('Android, Chrome 143');
    expect(device(undefined)).toBe('');
  });

  it('is quick with a huge message, and fits the table whatever comes', () => {
    const started = Date.now();
    const p = problemOf('server', { name: 'x'.repeat(5000), message: 'a-'.repeat(300_000), stack: 'at a (b.js:1:1)\n'.repeat(20_000) }, '/x'.repeat(5000));
    expect(Date.now() - started).toBeLessThan(1000);
    expect([p.name.length <= 100, p.message.length <= 400, p.place.length <= 200, p.detail.length <= 1000]).toEqual([true, true, true, true]);
    expect(problemOf('server', undefined, '')).toMatchObject({ name: 'Error', message: 'undefined', place: '/' });
  });

  it('counts the same problem as one, whatever its numbers', () => {
    const a = problemOf('server', new Error('Timed out after 5012 ms'), 'GET /planner');
    expect(keyOf(a)).toBe(keyOf(problemOf('server', new Error('Timed out after 31 ms'), 'GET /planner')));
    expect(keyOf(a)).not.toBe(keyOf(problemOf('server', new Error('Timed out after 31 ms'), 'GET /courses')));
  });
});

describe('noticing problems', () => {
  const signIn = async () => {
    await app.get(DbService).provisionGoogleUser('google-alerts', 'alerts.person@gmail.com', 'Alerts', true);
    const token = (await http.post('/auth/dev/login').send({ email: 'alerts.person@gmail.com', mfa: false })).body.accessToken as string;
    const uni = (await http.get('/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].university.id as string;
    return (r: request.Test) => r.set('Authorization', `Bearer ${token}`).set('X-University-Id', uni);
  };

  it('notes a request the server could not finish, by its route, and answers it as before', async () => {
    const as = await signIn();
    const lib = app.get(LibraryService);
    const real = lib.removeCard;
    lib.removeCard = () => {
      throw new TypeError('Cannot save "Dear Rahma" for rahma@example.com');
    };
    try {
      const r = await as(http.delete('/library/cards/0190a000-0000-7000-8000-000000000a01'));
      expect(r.status).toBe(500);
      expect(r.body).toEqual({ statusCode: 500, message: 'Internal server error' });
    } finally {
      lib.removeCard = real;
    }
    const rows = await saved();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: 'server', name: 'TypeError', message: 'Cannot save [...] for [email]', place: 'DELETE /library/cards/:id', count: 1 });
    expect(rows[0]!.detail).toContain('alerts.test.ts');
  });

  it('does not note answers: not found, not signed in, wrong input or too large', async () => {
    const as = await signIn();
    expect((await http.get('/nowhere')).status).toBe(404);
    expect((await http.get('/me')).status).toBe(401);
    expect((await as(http.post('/library/cards').send({ front: 5 }))).status).toBe(400);
    expect((await as(http.post('/library/cards').set('Content-Type', 'application/json').send('{"front": '))).status).toBe(400);
    expect((await as(http.post('/library/notes').send({ title: 'x'.repeat(2_200_000) }))).status).toBe(413);
    expect(await saved()).toEqual([]);
  });

  it('does not note an upload that breaks off halfway', async () => {
    const server = app.getHttpServer() as Server;
    await new Promise<void>((done) => server.listen(0, done));
    try {
      const failed = vi.spyOn(BaseExceptionFilter.prototype, 'catch');
      const socket = net.connect((server.address() as net.AddressInfo).port, 'localhost');
      await new Promise<void>((done) => socket.once('connect', done));
      socket.write(`POST /cron/backup HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${SECRET}\r\nContent-Type: multipart/form-data; boundary=b\r\nContent-Length: 100000\r\n\r\n--b\r\nContent-Disposition: form-data; name="file"; filename="f"\r\n\r\nhalf of it`);
      await new Promise((done) => setTimeout(done, 150));
      socket.destroy();
      await new Promise((done) => setTimeout(done, 300));
      expect(failed.mock.calls.map(([e]) => (e as Error).message)).toEqual(['Request aborted']);
      failed.mockRestore();
      expect(await saved()).toEqual([]);
    } finally {
      await new Promise((done) => server.close(done));
    }
  });

  it('notes errors background jobs log, but not their warnings', async () => {
    const log = new Logger('Planner');
    log.warn('Only a warning');
    log.error('Replan failed for one student: Cannot read "Dear Rahma"');
    expect(await saved()).toMatchObject([{ source: 'background', place: 'Planner', message: 'Replan failed for one student: Cannot read [...]' }]);
  });

  it('takes crash reports from the website without signing in, and says nothing about who sent them', async () => {
    const report = { name: 'TypeError', message: "Cannot read properties of null (reading 'day') for rahma@example.com", stack: 'TypeError: x\n    at r (https://site.example/_next/static/chunks/a1.js:1:99)', path: '/planner?day=1' };
    for (let i = 0; i < 2; i++) expect((await http.post('/problems').set('User-Agent', 'Mozilla/5.0 (iPhone) Version/19.1 Mobile Safari/604.1').send(report)).status).toBe(204);
    expect(await saved()).toEqual([
      { source: 'website', name: 'TypeError', message: 'Cannot read properties of null (reading day) for [email]', place: '/planner', detail: 'iPhone or iPad, Safari 19\nr (a1.js:1:99)', count: 2, unsent: 2 },
    ]);
    expect((await http.post('/problems').send({ path: '/x' })).status).toBe(400);
  });

  it('has room for 200 different reports from the website, and still notes the server’s own', async () => {
    await su.query(`INSERT INTO error_report (key, source, name, message, place, detail) SELECT 'made-up-' || n, 'website', 'E', 'm', '/', '' FROM generate_series(1, 200) n`);
    alerts.record(problemOf('website', new Error('one too many'), '/x'));
    alerts.record(problemOf('server', new Error('a real one'), '/y'));
    const rows = await saved();
    expect(rows).toHaveLength(201);
    expect(rows.filter((r) => r.source === 'server')).toHaveLength(1);
  });

  it('is limited per address', async () => {
    const limited = await createApp(testConfig({ RATE_LIMIT: 'on' }));
    await limited.init();
    try {
      const h = request(limited.getHttpServer());
      // The clock stands still: counts start over every five minutes.
      vi.useFakeTimers({ toFake: ['Date'] });
      const all = await Promise.all(Array.from({ length: 65 }, () => h.post('/problems').send({ message: 'flood', path: '/' })));
      expect(all.filter((r) => r.status === 429)).toHaveLength(5);
      await limited.get(AlertsService).settled();
    } finally {
      vi.useRealTimers();
      await limited.close();
      app.useLogger(false);
    }
  });

  it('the API’s own database role cannot read or change the list', async () => {
    const api = new pg.Client({ connectionString: inject('apiUrl') });
    await api.connect();
    try {
      await expect(api.query('SELECT * FROM error_report')).rejects.toThrow(/permission denied/);
      await expect(api.query('DELETE FROM error_report')).rejects.toThrow(/permission denied/);
    } finally {
      await api.end();
    }
  });
});

describe('the alert email', () => {
  const broken = (message: string) => alerts.record(problemOf('server', new Error(message), 'GET /planner'));

  it('gives times as they are in Baghdad, with the right day', () => {
    const at = (time: string) => alertMail([{ key: 'k', ...problemOf('website', new Error('x'), '/terms'), times: 1, total: 1, first_at: new Date(time), last_at: new Date(time), was: null }]);
    expect(at('2026-12-24T05:12:48Z').text).toContain('Once, last at 24 Dec, 08:12 Baghdad time');
    expect(at('2026-12-24T05:12:48Z').html).toContain('Once, last at 24 Dec, 08:12 Baghdad time');
    expect(at('2026-12-24T21:05:00Z').text).toContain('last at 25 Dec, 00:05 Baghdad time');
  });

  it('goes to the address the emails come from, once a day about the same problem', async () => {
    broken('It <b>broke</b>');
    broken('It <b>broke</b>');
    await alerts.settled();
    expect(await alerts.tick()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: SMTP.SMTP_USER, subject: 'ZANORA: a problem to look at' });
    expect(sent[0]!.text).toContain('GET /planner');
    expect(sent[0]!.text).toContain('2 times, last at');
    expect(sent[0]!.html).toContain('It &lt;b&gt;broke&lt;/b&gt;');

    broken('It <b>broke</b>');
    await alerts.settled();
    await later(5);
    expect(await alerts.tick()).toBe(0);
    await later(20);
    expect(await alerts.tick()).toBe(1);
    expect(sent[1]!.text).toContain('Once since the last email, 3 in all');
    // Nothing new since: nothing to say, however long it has been.
    await later(48);
    expect(await alerts.tick()).toBe(0);
  });

  it('sends at most one an hour, and then tells about everything new at once, the server’s first', async () => {
    broken('first');
    await alerts.settled();
    expect(await alerts.tick()).toBe(1);
    alerts.record(problemOf('website', new Error('on a screen'), '/courses'));
    broken('second');
    await alerts.settled();
    expect(await alerts.tick()).toBe(0);
    await later(1);
    expect(await alerts.tick()).toBe(2);
    expect(sent[1]!.subject).toBe('ZANORA: 2 problems to look at');
    expect(sent[1]!.text.indexOf('second')).toBeLessThan(sent[1]!.text.indexOf('on a screen'));
  });

  it('shows ten and counts the rest', async () => {
    for (const w of 'abcdefghijklm') broken(`problem ${w}`);
    await alerts.settled();
    expect(await alerts.tick()).toBe(13);
    expect(sent[0]!.text).toContain('…and 3 more.');
  });

  it('tells about it on the next run when the email could not be sent', async () => {
    broken('kept');
    await alerts.settled();
    mailWorks = false;
    expect(await alerts.tick()).toBe(0);
    mailWorks = true;
    expect(await alerts.tick()).toBe(1);
    expect(sent[0]!.text).toContain('kept');
  });

  it('two runs at once send one email', async () => {
    broken('once');
    await alerts.settled();
    const other = new (AlertsService as unknown as new (...a: unknown[]) => AlertsService)(testConfig(SMTP), Reflect.get(alerts, 'db'), app.get(EmailService));
    expect((await Promise.all([alerts.tick(), other.tick()])).sort()).toEqual([0, 1]);
    expect(sent).toHaveLength(1);
  });

  it('keeps a problem while the database is out of reach, and saves it on the next run', async () => {
    const db = Reflect.get(alerts, 'db') as { client: unknown };
    const real = db.client;
    Object.defineProperty(db, 'client', { value: { $executeRaw: () => Promise.reject(new Error('Can’t reach database server')) }, configurable: true, writable: true });
    broken('during an outage');
    await alerts.settled();
    Object.defineProperty(db, 'client', { value: real, configurable: true, writable: true });
    expect(await saved()).toEqual([]);
    expect(await alerts.tick()).toBe(1);
    expect(sent[0]!.text).toContain('during an outage');
  });

  it('is sent by the scheduled job, even when another job keeps failing, and forgets problems after 30 days', async () => {
    await su.query(`INSERT INTO error_report (key, source, name, message, place, detail, unsent, last_at) VALUES ('old', 'server', 'E', 'm', '/', '', 0, now() - interval '31 days')`);
    broken('from the job');
    await alerts.settled();
    const r = await http.post('/cron/tick').set('Authorization', `Bearer ${SECRET}`);
    expect(r.status).toBe(200);
    expect(r.body.alerted).toBe(1);
    expect((await saved()).map((x) => x.message)).toEqual(['from the job']);
  });

  it('goes to ALERT_EMAIL when that is set, and is off without email', async () => {
    expect(() => testConfig({ ALERT_EMAIL: 'not an address' })).toThrow();
    const email = app.get(EmailService);
    const make = (o: Record<string, string>) => new (AlertsService as unknown as new (...a: unknown[]) => AlertsService)(testConfig(o), Reflect.get(alerts, 'db'), email);
    broken('for someone else');
    await alerts.settled();
    expect(await make({ ...SMTP, ALERT_EMAIL: 'owner@example.com' }).tick()).toBe(1);
    expect(sent[0]!.to).toBe('owner@example.com');
    const off = await createApp(testConfig());
    await off.init();
    expect(await off.get(AlertsService).tick()).toBe(0);
    await off.close();
  });
});

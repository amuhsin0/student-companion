import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { codeAt, currentStep } from '../src/auth/totp.js';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { cookies, PHOTO, testConfig, WEB } from './helpers.js';
import { SEED } from './seed.js';

// Delete my account, and a Platform Owner resetting someone's two-step sign-in.
let app: INestApplication;
let http: ReturnType<typeof request>;
let su: pg.Client;

async function signIn(email: string, mfa = false) {
  const r = await http.post('/auth/dev/login').send({ email, mfa });
  return { token: r.body.accessToken as string, refresh: cookies(r).sc_refresh! };
}
const as = (token: string, uni?: string) => {
  const h = (r: request.Test) => (uni ? r.set('X-University-Id', uni) : r).set('Authorization', `Bearer ${token}`);
  return {
    get: (p: string) => h(http.get(p)),
    post: (p: string, body: object = {}) => h(http.post(p)).send(body),
    del: (p: string, body: object = {}) => h(http.delete(p)).send(body),
  };
};
/** Turns on two-step sign-in for whoever owns this token and returns their secret. */
async function turnOnTwoStep(token: string) {
  const secret = (await as(token).post('/me/mfa/setup')).body.secret.replace(/ /g, '');
  expect((await as(token).post('/me/mfa/confirm', { code: codeAt(secret, currentStep()) })).status).toBe(200);
  return secret;
}
const count = async (sql: string, ...args: unknown[]) => Number((await su.query(sql, args)).rows[0].n);

const TENANT_TABLES = [
  'study_file_part', 'study_file', 'course_cover', 'document_chunk', 'document_file', 'document', 'notification', 'enrollment', 'course_topic', 'course',
  'study_note', 'flashcard', 'planner_settings', 'membership', 'audit_event',
];

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  su = new pg.Client({ connectionString: inject('superUrl') });
  await su.connect();
});
afterAll(async () => {
  await su?.end();
  await app?.close();
});

describe('delete my account', () => {
  it('deletes a personal space with everything in it, and the account', async () => {
    // A school student who signed in with Google, so they have a personal space.
    const { userId } = await app.get(DbService).provisionGoogleUser('google-erase', 'erase.me@gmail.com', 'Erase Me', true);
    const first = await signIn('erase.me@gmail.com');
    const space = (await as(first.token).get('/me')).body.memberships[0].university.id as string;
    const course = (await as(first.token, space).post('/courses', { code: 'chem', title: 'Chemistry', term: 'Year 11' })).body.id;
    expect((await as(first.token, space).post(`/courses/${course}/topics`, { title: 'Atoms' })).status).toBe(201);
    const up = await http
      .post(`/courses/${course}/documents`)
      .set('Authorization', `Bearer ${first.token}`)
      .set('X-University-Id', space)
      .field('title', 'Notes')
      .attach('file', Buffer.from('Atoms have protons, neutrons and electrons.'), 'notes.txt');
    expect(up.status).toBe(201);
    await as(first.token, space).post('/library/notes', { title: 'Bonds', body: 'Ionic and covalent' });
    const send = (r: request.Test) => r.set('Authorization', `Bearer ${first.token}`).set('X-University-Id', space).attach('file', PHOTO, 'photo.jpg');
    expect((await send(http.put(`/courses/${course}/cover`))).status).toBe(200);
    const photo = (await as(first.token, space).post('/files', { kind: 'photo', title: 'Board', filename: 'b.jpg', size: PHOTO.length, courseId: course })).body.id;
    expect((await send(http.put(`/files/${photo}/parts/0`))).status).toBe(200);
    expect((await as(first.token, space).post(`/files/${photo}/complete`)).status).toBe(200);
    for (const t of TENANT_TABLES.filter((t) => !['audit_event', 'notification', 'flashcard', 'planner_settings'].includes(t))) {
      expect(await count(`SELECT count(*) n FROM ${t} WHERE university_id = $1`, space), t).toBeGreaterThan(0);
    }

    expect((await as(first.token).del('/me', { confirm: 'someone.else@gmail.com' })).body.code).toBe('confirm_mismatch');

    // With two-step sign-in on, a session that has not passed it is asked for a code.
    const secret = await turnOnTwoStep(first.token);
    const second = await signIn('erase.me@gmail.com');
    const blocked = await as(second.token).del('/me', { confirm: 'Erase.Me@gmail.com' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('mfa_required');
    const ok = await as(second.token).post('/me/mfa/verify', { code: codeAt(secret, currentStep() + 1) });
    expect((await as(ok.body.accessToken).del('/me', { confirm: 'Erase.Me@gmail.com' })).status).toBe(204);

    for (const t of TENANT_TABLES) expect(await count(`SELECT count(*) n FROM ${t} WHERE university_id = $1`, space), t).toBe(0);
    expect(await count('SELECT count(*) n FROM university WHERE id = $1', space)).toBe(0);
    expect(await count('SELECT count(*) n FROM users WHERE id = $1', userId)).toBe(0);
    expect(await count('SELECT count(*) n FROM session WHERE user_id = $1', userId)).toBe(0);
    expect(await count('SELECT count(*) n FROM user_totp WHERE user_id = $1', userId)).toBe(0);
    expect((await http.post('/auth/refresh').set('Origin', WEB).set('Cookie', `sc_refresh=${first.refresh}`)).status).toBe(401);
  });

  it('in a university, deletes only their own data and leaves the university', async () => {
    const admin = (await signIn(SEED.emails.adminA, true)).token;
    expect((await as(admin, SEED.uniA).post('/memberships', { email: 'leaver@a.example.edu', role: 'STUDENT' })).status).toBe(201);
    const leaver = (await signIn('leaver@a.example.edu')).token;
    await as(leaver, SEED.uniA).post('/library/notes', { title: 'Mine', body: 'only mine' });
    const id = (await as(leaver).get('/me')).body.user.id;
    const notesBefore = await count('SELECT count(*) n FROM study_note WHERE university_id = $1', SEED.uniA);

    expect((await as(leaver).del('/me', { confirm: 'leaver@a.example.edu' })).status).toBe(204);
    expect(await count('SELECT count(*) n FROM membership WHERE user_id = $1', id)).toBe(0);
    expect(await count('SELECT count(*) n FROM study_note WHERE university_id = $1', SEED.uniA)).toBe(notesBefore - 1);
    expect(await count('SELECT count(*) n FROM university WHERE id = $1', SEED.uniA)).toBe(1);
  });

  it('is refused for the last admin of a university', async () => {
    // University B's only admin. Refused, so nothing changes for the other test files.
    const lone = (await signIn(SEED.emails.adminB, true)).token;
    const r = await as(lone).del('/me', { confirm: SEED.emails.adminB });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('last_admin');
    expect((await as(lone).get('/me')).status).toBe(200);
  });

  it('cannot be run on anyone else through the database', async () => {
    // The function only ever deletes the signed-in person (app.user_id), and nobody without it.
    await expect(su.query("SET ROLE app_rls; SELECT app_delete_me()")).rejects.toThrow(/not signed in/);
    await su.query('RESET ROLE');
  });
});

describe('two-step reset by a Platform Owner', () => {
  it('turns it off for someone who lost their phone; nobody else may', async () => {
    const person = (await signIn('lost.phone@a.example.edu')).token;
    await turnOnTwoStep(person);
    expect((await as(person).post('/platform/users/two-step/reset', { email: 'lost.phone@a.example.edu' })).status).toBe(403);
    const admin = (await signIn(SEED.emails.adminA, true)).token;
    expect((await as(admin).post('/platform/users/two-step/reset', { email: 'lost.phone@a.example.edu' })).status).toBe(403);

    const owner = (await signIn(SEED.emails.owner, true)).token;
    const r = await as(owner).post('/platform/users/two-step/reset', { email: 'Lost.Phone@a.example.edu' });
    expect(r.body).toEqual({ reset: true });
    expect((await as(person).get('/me/mfa')).body.enabled).toBe(false);
    expect((await as(owner).post('/platform/users/two-step/reset', { email: 'lost.phone@a.example.edu' })).status).toBe(404);
  });
});

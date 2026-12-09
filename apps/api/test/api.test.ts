import type { INestApplication } from '@nestjs/common';
import { generateKeyPair } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { rawToken, testConfig } from './helpers.js';
import { SEED } from './seed.js';

let app: INestApplication;
let http: ReturnType<typeof request>;
const cache = new Map<string, string>();
const bearer = (t: string) => 'Bearer ' + t;

/** Signs in through the development login (admins with two-factor unless mfa is false). */
async function token(email: string, mfa = true) {
  const key = email + mfa;
  if (!cache.has(key)) {
    const r = await http.post('/auth/dev/login').send({ email, mfa });
    if (r.status !== 200) throw new Error('dev login failed: ' + r.status + ' ' + JSON.stringify(r.body));
    cache.set(key, r.body.accessToken);
  }
  return cache.get(key)!;
}

async function call(method: 'get' | 'post', path: string, who?: string, uni?: string, body?: object) {
  let r = http[method](path);
  if (who) r = r.set('Authorization', bearer(await token(who)));
  if (uni) r = r.set('X-University-Id', uni);
  return body ? r.send(body) : r;
}

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
});
afterAll(async () => {
  await app?.close();
});

const E = SEED.emails;

describe('sign-in', () => {
  it('health needs no sign-in', async () => {
    const r = await call('get', '/health');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true });
  });

  it('rejects requests without a token, with a bad signature or for another audience', async () => {
    expect((await call('get', '/me')).status).toBe(401);
    const { privateKey: otherKey } = await generateKeyPair('ES256');
    expect((await http.get('/me').set('Authorization', bearer(await rawToken({ key: otherKey })))).status).toBe(401);
    expect((await http.get('/me').set('Authorization', bearer(await rawToken({ audience: 'someone-else' })))).status).toBe(401);
  });

  it('admin routes need a two-factor sign-in', async () => {
    const plain = await token(E.adminA, false);
    const r = await http.get('/audit-events').set('Authorization', bearer(plain)).set('X-University-Id', SEED.uniA);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('mfa_required');
    // Member routes do not.
    expect((await http.get('/departments').set('Authorization', bearer(plain)).set('X-University-Id', SEED.uniA)).status).toBe(200);
  });

  it('links the sign-in to the invited user by email and lists only their own universities', async () => {
    const r = await call('get', '/me', E.adminA);
    expect(r.status).toBe(200);
    expect(r.body.user.id).toBe(SEED.adminA);
    expect(r.body.memberships.map((m: { university: { id: string } }) => m.university.id)).toEqual([SEED.uniA]);
  });
});

describe('university boundary', () => {
  it('needs the X-University-Id header on university routes', async () => {
    expect((await call('get', '/departments', E.adminA)).status).toBe(400);
  });

  it('refuses a university the user does not belong to', async () => {
    expect((await call('get', '/departments', E.adminA, SEED.uniB)).status).toBe(403);
    expect((await call('get', '/departments', E.adminA, '0190ffff-0000-7000-8000-000000000000')).status).toBe(403);
  });

  it('a Platform Owner cannot open a university they are not a member of', async () => {
    expect((await call('get', '/departments', E.owner, SEED.uniA)).status).toBe(403);
  });

  it("returns only the university's own departments", async () => {
    const r = await call('get', '/departments', E.studentA, SEED.uniA);
    expect(r.status).toBe(200);
    expect(r.body.map((d: { code: string }) => d.code)).toEqual(['MATH']);
  });
});

describe('roles and audit log', () => {
  it('a student cannot create departments or read the audit log', async () => {
    expect((await call('post', '/departments', E.studentA, SEED.uniA, { name: 'Physics', code: 'PHYS' })).status).toBe(403);
    expect((await call('get', '/audit-events', E.studentA, SEED.uniA)).status).toBe(403);
  });

  it('validates input', async () => {
    const r = await call('post', '/departments', E.adminA, SEED.uniA, { name: '', code: 'bad code!' });
    expect(r.status).toBe(400);
    expect(r.body.issues.length).toBeGreaterThan(0);
  });

  it('a University Admin creates a department and it is audited', async () => {
    const r = await call('post', '/departments', E.adminA, SEED.uniA, { name: 'Physics', code: 'phys' });
    expect(r.status).toBe(201);
    expect(r.body.code).toBe('PHYS');
    expect((await call('post', '/departments', E.adminA, SEED.uniA, { name: 'Physics 2', code: 'PHYS' })).status).toBe(409);

    const log = await call('get', '/audit-events', E.adminA, SEED.uniA);
    expect(log.status).toBe(200);
    const entry = log.body.find((e: { action: string }) => e.action === 'department.create');
    expect(entry).toMatchObject({ actorId: SEED.adminA, targetId: r.body.id, universityId: SEED.uniA });
    expect(log.body.every((e: { universityId: string }) => e.universityId === SEED.uniA)).toBe(true);
  });

  it('a University Admin adds a member by email, once', async () => {
    const body = { email: 'New.Student@A.example.edu', role: 'STUDENT' };
    expect((await call('post', '/memberships', E.adminA, SEED.uniA, body)).status).toBe(201);
    expect((await call('post', '/memberships', E.adminA, SEED.uniA, body)).status).toBe(409);
    const list = await call('get', '/memberships', E.adminA, SEED.uniA);
    expect(list.body.map((m: { user: { email: string } }) => m.user.email)).toContain('new.student@a.example.edu');
  });

  it('can add someone who already belongs to another university without exposing them', async () => {
    const r = await call('post', '/memberships', E.adminA, SEED.uniA, { email: E.adminB, role: 'LECTURER' });
    expect(r.status).toBe(201);
    expect(r.body.userId).toBe(SEED.adminB);
  });
});

describe('platform', () => {
  it('only a Platform Owner can create universities', async () => {
    const body = { name: 'University C', slug: 'uni-c', region: 'uk', firstAdminEmail: 'admin@c.example.edu' };
    expect((await call('post', '/platform/universities', E.adminA, undefined, body)).status).toBe(403);
    const r = await call('post', '/platform/universities', E.owner, undefined, body);
    expect(r.status).toBe(201);
    expect((await call('post', '/platform/universities', E.owner, undefined, body)).status).toBe(409);

    const list = await call('get', '/platform/universities', E.owner);
    expect(list.body.map((u: { slug: string }) => u.slug)).toEqual(['uni-a', 'uni-b', 'uni-c']);

    // The first admin can sign in and sees the new university.
    const me = await call('get', '/me', 'admin@c.example.edu');
    expect(me.body.memberships[0]).toMatchObject({ role: 'UNIVERSITY_ADMIN', university: { id: r.body.id } });
    const log = await call('get', '/audit-events', 'admin@c.example.edu', r.body.id);
    expect(log.body.map((e: { action: string }) => e.action)).toEqual(['university.create']);
  });
});

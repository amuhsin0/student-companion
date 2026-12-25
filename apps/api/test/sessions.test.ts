import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/create-app.js';
import { cookies, signingJwk, ssoKey, testConfig, WEB } from './helpers.js';
import { SEED } from './seed.js';

// Sessions, the admin two-factor rule and configuration checks. People sign in with the development login here;
// the Google round trip itself is in google.test.ts.
let app: INestApplication;
let http: ReturnType<typeof request>;
let adminToken: string;

const bearer = (t: string) => 'Bearer ' + t;

/** Signs in and returns the refresh cookie. */
async function devSignIn(email: string, mfa = false) {
  const r = await http.post('/auth/dev/login').send({ email, mfa });
  expect(r.status).toBe(200);
  return cookies(r).sc_refresh;
}

async function refresh(cookie: string | undefined, origin = WEB) {
  let r = http.post('/auth/refresh');
  if (origin) r = r.set('Origin', origin);
  if (cookie) r = r.set('Cookie', `sc_refresh=${cookie}`);
  return r;
}

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  adminToken = (await http.post('/auth/dev/login').send({ email: SEED.emails.adminA, mfa: true })).body.accessToken;
});
afterAll(async () => {
  await app?.close();
});

describe('two-factor for admins', () => {
  it('an admin signed in without a second factor cannot use admin routes; with one they can', async () => {
    const invite = await http
      .post('/memberships')
      .set('Authorization', bearer(adminToken))
      .set('X-University-Id', SEED.uniA)
      .send({ email: 'sso.admin@a.example.edu', role: 'UNIVERSITY_ADMIN' });
    expect(invite.status).toBe(201);

    const weak = await refresh(await devSignIn('sso.admin@a.example.edu', false));
    const r1 = await http.get('/audit-events').set('Authorization', bearer(weak.body.accessToken)).set('X-University-Id', SEED.uniA);
    expect(r1.status).toBe(403);
    expect(r1.body.code).toBe('mfa_required');

    const strong = await refresh(await devSignIn('sso.admin@a.example.edu', true));
    const r2 = await http.get('/audit-events').set('Authorization', bearer(strong.body.accessToken)).set('X-University-Id', SEED.uniA);
    expect(r2.status).toBe(200);
  });
});

describe('sessions', () => {
  it('each refresh replaces the cookie; reusing an old one ends the session everywhere', async () => {
    const first = await devSignIn('rotate@a.example.edu');
    const r1 = await refresh(first);
    expect(r1.status).toBe(200);
    const second = cookies(r1).sc_refresh;
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    const third = cookies(await refresh(second)).sc_refresh;
    expect(third).toBeTruthy();

    expect((await refresh(first)).status).toBe(401); // a copied token: its replacement has been used
    expect((await refresh(third)).status).toBe(401); // so the newest one is ended too
  });

  it('a phone that never got the new cookie can come back with the old one, more than once', async () => {
    const first = await devSignIn('lost@a.example.edu');
    const lost = cookies(await refresh(first)).sc_refresh; // the app was closed before this arrived
    const again = await refresh(first);
    expect(again.status).toBe(200);
    const lostToo = cookies(again).sc_refresh;
    const r = await refresh(first);
    expect(r.status).toBe(200);
    expect(r.body.user.email).toBe('lost@a.example.edu');
    const kept = cookies(r).sc_refresh;
    expect(new Set([first, lost, lostToo, kept]).size).toBe(4);

    const next = await refresh(kept);
    expect(next.status).toBe(200);
    expect((await refresh(first)).status).toBe(401); // the new one was used by now, so this is a copy
    expect((await refresh(cookies(next).sc_refresh)).status).toBe(401);
  });

  it('a replaced cookie that turns up after all ends the session everywhere', async () => {
    const first = await devSignIn('twocopies@a.example.edu');
    const second = cookies(await refresh(first)).sc_refresh;
    const third = cookies(await refresh(first)).sc_refresh;
    expect(third).toBeTruthy();
    expect((await refresh(second)).status).toBe(401); // two copies are in use
    expect((await refresh(third)).status).toBe(401);
  });

  it('signing out ends the cookies from before too', async () => {
    const first = await devSignIn('outafter@a.example.edu');
    const second = cookies(await refresh(first)).sc_refresh;
    await http.post('/auth/logout').set('Origin', WEB).set('Cookie', `sc_refresh=${second}`);
    expect((await refresh(first)).status).toBe(401);
  });

  it('refresh and logout only accept the web app as origin', async () => {
    const cookie = await devSignIn('origin@a.example.edu');
    expect((await refresh(cookie, '')).status).toBe(403);
    expect((await refresh(cookie, 'https://evil.example')).status).toBe(403);
    expect((await refresh(cookie)).status).toBe(200);
  });

  it('logging out ends the session', async () => {
    const cookie = await devSignIn('logout@a.example.edu');
    const out = await http.post('/auth/logout').set('Origin', WEB).set('Cookie', `sc_refresh=${cookie}`);
    expect(out.status).toBe(204);
    expect((await refresh(cookie)).status).toBe(401);
  });

  it('publishes only the public half of the signing key', async () => {
    const r = await http.get('/auth/jwks');
    expect(r.body.keys).toHaveLength(1);
    expect(r.body.keys[0]).toMatchObject({ kty: 'EC', crv: 'P-256', alg: 'ES256' });
    expect(r.body.keys[0].d).toBeUndefined();
  });
});

describe('configuration safety', () => {
  const base = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://x',
    AUTH_ISSUER: 'i',
    AUTH_AUDIENCE: 'a',
    AUTH_SIGNING_KEY: JSON.stringify(signingJwk),
    SSO_SECRET_KEY: ssoKey,
  };

  it('refuses the development login and plain-http providers in production', () => {
    expect(() => loadConfig({ ...base, AUTH_DEV_LOGIN: 'true' })).toThrow(/AUTH_DEV_LOGIN/);
    expect(() => loadConfig({ ...base, SSO_ALLOW_HTTP: 'true' })).toThrow(/SSO_ALLOW_HTTP/);
    expect(() => loadConfig(base)).not.toThrow();
  });

  it('refuses weak or malformed keys', () => {
    expect(() => loadConfig({ ...base, SSO_SECRET_KEY: 'short' })).toThrow(/SSO_SECRET_KEY/);
    expect(() => loadConfig({ ...base, AUTH_SIGNING_KEY: '{"kty":"EC"}' })).toThrow(/AUTH_SIGNING_KEY/);
  });

  it('the development login does not exist when switched off', async () => {
    const off = await createApp(testConfig({ AUTH_DEV_LOGIN: 'false' }));
    await off.init();
    expect((await request(off.getHttpServer()).post('/auth/dev/login').send({ email: 'x@a.example.edu' })).status).toBe(404);
    await off.close();
  });
});

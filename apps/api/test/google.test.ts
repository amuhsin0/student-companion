import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { cookies, testConfig, WEB } from './helpers.js';
import { startMockIdp, type Login } from './mock-idp.js';
import { SEED } from './seed.js';

// Sign-in with Google, against a mock Google, and the personal spaces it creates.
const CLIENT = { id: 'google-client', secret: 'google-secret' };

let app: INestApplication;
let http: ReturnType<typeof request>;
let google: Awaited<ReturnType<typeof startMockIdp>>;

const cookieHeader = (c: Record<string, string>) => Object.entries(c).map(([k, v]) => `${k}=${v}`).join('; ');

/** The browser round trip through Google. Returns where the browser lands and the refresh cookie. */
async function googleSignIn(login: Login, returnTo = '/dashboard', opts: { tamperState?: boolean; dropCookie?: boolean } = {}) {
  google.state.nextLogin = login;
  const start = await http.get('/auth/google/start').query({ returnTo });
  expect(start.status).toBe(302);
  const authorize = await fetch(start.headers.location, { redirect: 'manual' });
  const back = new URL(authorize.headers.get('location')!);
  if (opts.tamperState) back.searchParams.set('state', 'not-the-state');
  const cb = await http.get(back.pathname + back.search).set('Cookie', opts.dropCookie ? '' : cookieHeader(cookies(start)));
  expect(cb.status).toBe(302);
  return { location: new URL(cb.headers.location), refresh: cookies(cb).sc_refresh };
}

/** Trades the refresh cookie for an access token, as the web app does on load. */
async function accessToken(refresh: string | undefined) {
  const r = await http.post('/auth/refresh').set('Origin', WEB).set('Cookie', `sc_refresh=${refresh}`);
  return r.status === 200 ? (r.body.accessToken as string) : null;
}
const as = (token: string, uni?: string) => {
  const h = (r: request.Test) => (uni ? r.set('Authorization', `Bearer ${token}`).set('X-University-Id', uni) : r.set('Authorization', `Bearer ${token}`));
  return {
    get: (p: string) => h(http.get(p)),
    post: (p: string, b?: object) => h(http.post(p)).send(b ?? {}),
    patch: (p: string, b: object) => h(http.patch(p)).send(b),
  };
};

const ANA: Login = { sub: 'google-ana', email: 'ana.student@gmail.com', email_verified: true, name: 'Ana' };

beforeAll(async () => {
  google = await startMockIdp(CLIENT);
  app = await createApp(testConfig({ GOOGLE_CLIENT_ID: CLIENT.id, GOOGLE_CLIENT_SECRET: CLIENT.secret, GOOGLE_ISSUER: google.issuer }));
  await app.init();
  http = request(app.getHttpServer());
});
afterAll(async () => {
  await app?.close();
  await google?.close();
});

describe('Sign-in with Google', () => {
  let anaToken = '';
  let anaSpace = '';
  let anaId = '';
  let noteId = '';

  it('is offered only when it is set up', async () => {
    expect((await http.get('/auth/providers')).body).toEqual({ google: true, dev: true });
    const off = await createApp(testConfig());
    await off.init();
    expect((await request(off.getHttpServer()).get('/auth/providers')).body.google).toBe(false);
    const r = await request(off.getHttpServer()).get('/auth/google/start');
    expect(r.headers.location).toBe(`${WEB}/sign-in?error=google_off`);
    await off.close();
  });

  it('gives someone with no university their own private study space', async () => {
    const { location, refresh } = await googleSignIn(ANA, '/planner');
    expect(location.toString()).toBe(`${WEB}/planner`);
    anaToken = (await accessToken(refresh))!;
    const me = (await as(anaToken).get('/me')).body;
    anaId = me.user.id;
    expect(me.user).toMatchObject({ email: 'ana.student@gmail.com', displayName: 'Ana' });
    expect(me.signIn).toEqual({ google: true, dev: false });
    expect(me.memberships).toHaveLength(1);
    expect(me.memberships[0]).toMatchObject({ role: 'UNIVERSITY_ADMIN', university: { kind: 'personal', name: 'My study space' } });
    anaSpace = me.memberships[0].university.id;
  });

  it('lets them run their own courses and materials there, without a second factor', async () => {
    const c = await as(anaToken, anaSpace).post('/courses', { code: 'bio', title: 'Biology', term: 'Year 10' });
    expect(c.status).toBe(201);
    const detail = (await as(anaToken, anaSpace).get(`/courses/${c.body.id}`)).body;
    expect(detail).toMatchObject({ myRole: 'admin', canEdit: true });
    // Enrolled as its student, so My Planner and the AI Tutor include it.
    expect(detail.students.map((s: { email: string }) => s.email)).toEqual(['ana.student@gmail.com']);
    const up = await as(anaToken, anaSpace).post(`/courses/${c.body.id}/topics`, { title: 'Cells' });
    expect(up.status).toBe(201);
  });

  it('keeps a personal space private', async () => {
    const courseId = (await as(anaToken, anaSpace).get('/courses')).body[0].id;
    const enrol = await as(anaToken, anaSpace).post(`/courses/${courseId}/enrollments`, { emails: ['someone@gmail.com'] });
    expect(enrol.status).toBe(403);
    // Adding members still needs two factors, which a Google sign-in here does not give.
    expect((await as(anaToken, anaSpace).post('/memberships', { email: 'friend@gmail.com', role: 'STUDENT' })).status).toBe(403);
    const ben = (await accessToken((await googleSignIn({ sub: 'google-ben', email: 'ben@gmail.com', email_verified: true })).refresh))!;
    expect((await as(ben, anaSpace).get('/courses')).status).toBe(403);
  });

  it('keeps everything they saved when they sign out and back in', async () => {
    noteId = (await as(anaToken, anaSpace).post('/library/notes', { title: 'Mitosis', body: 'Prophase, metaphase, anaphase, telophase' })).body.id;
    const first = await googleSignIn(ANA);
    const logout = await http.post('/auth/logout').set('Origin', WEB).set('Cookie', `sc_refresh=${first.refresh}`);
    expect(logout.status).toBe(204);
    expect(await accessToken(first.refresh)).toBeNull();

    const again = await googleSignIn(ANA);
    const token = (await accessToken(again.refresh))!;
    const me = (await as(token).get('/me')).body;
    expect(me.user.id).toBe(anaId);
    expect(me.memberships.map((m: { university: { id: string } }) => m.university.id)).toEqual([anaSpace]);
    const notes = (await as(token, anaSpace).get('/library/notes')).body as { id: string; title: string }[];
    expect(notes.map((n) => n.id)).toContain(noteId);
    anaToken = token;
  });

  it('opens a university student’s existing account when Google vouches for the address', async () => {
    // A Google Workspace sign-in for the university's own domain.
    const { refresh } = await googleSignIn({ sub: 'google-uni-student', email: SEED.emails.studentA, email_verified: true, hd: 'a.example.edu' });
    const me = (await as((await accessToken(refresh))!).get('/me')).body;
    expect(me.user.id).toBe(SEED.studentA);
    expect(me.memberships.map((m: { university: { id: string } }) => m.university.id)).toEqual([SEED.uniA]);
    expect(me.signIn.google).toBe(true);
  });

  it('will not open an existing account for an address Google does not vouch for', async () => {
    const { location } = await googleSignIn({ sub: 'google-imposter', email: SEED.emails.studentA2, email_verified: true });
    expect(location.toString()).toBe(`${WEB}/sign-in?error=use_university`);
  });

  it('refuses a callback whose state does not match, or without the sign-in cookie', async () => {
    expect((await googleSignIn({ sub: 'g-state', email: 'state@gmail.com', email_verified: true }, '/dashboard', { tamperState: true })).location.searchParams.get('error')).toBe('sso_failed');
    expect((await googleSignIn({ sub: 'g-cookie', email: 'cookie@gmail.com', email_verified: true }, '/dashboard', { dropCookie: true })).location.searchParams.get('error')).toBe('sso_expired');
  });

  it('never sends the browser to another site after sign-in', async () => {
    const { location } = await googleSignIn({ sub: 'g-redirect', email: 'redirect@gmail.com', email_verified: true }, '//evil.example/x');
    expect(location.origin + location.pathname).toBe(`${WEB}/dashboard`);
  });

  it('refuses unverified addresses and a second Google account for the same email', async () => {
    expect((await googleSignIn({ sub: 'g-x', email: 'new@gmail.com', email_verified: false })).location.searchParams.get('error')).toBe('email_unverified');
    expect((await googleSignIn({ ...ANA, sub: 'google-ana-2' })).location.searchParams.get('error')).toBe('account_conflict');
  });
});

describe('Settings', () => {
  let token = '';
  let space = '';
  let refresh = '';

  beforeAll(async () => {
    const s = await googleSignIn({ sub: 'google-cara', email: 'cara@gmail.com', email_verified: true, name: 'Cara' });
    refresh = s.refresh!;
    token = (await accessToken(refresh))!;
    space = (await as(token).get('/me')).body.memberships[0].university.id;
  });

  it('changes the name shown', async () => {
    expect((await as(token).patch('/me', { displayName: 'Cara M.' })).body.displayName).toBe('Cara M.');
    expect((await as(token).patch('/me', { displayName: '  ' })).status).toBe(400);
  });

  it('saves the app language on the account', async () => {
    expect((await as(token).get('/me')).body.user.locale).toBeNull();
    expect((await as(token).patch('/me', { locale: 'kmr' })).body).toMatchObject({ displayName: 'Cara M.', locale: 'kmr' });
    expect((await as(token).get('/me')).body.user.locale).toBe('kmr');
    expect((await as(token).patch('/me', { locale: 'fr' })).status).toBe(400);
    expect((await as(token).patch('/me', {})).status).toBe(400);
  });

  it('downloads their data as a file, with their rows only', async () => {
    await as(token, space).post('/library/notes', { title: 'Algebra', body: 'x + 2 = 5' });
    const r = await as(token, space).get('/me/export');
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toMatch(/attachment; filename="my-study-data-\d{4}-\d{2}-\d{2}\.json"/);
    const data = r.body;
    expect(data.user.displayName).toBe('Cara M.');
    expect(data.university.kind).toBe('personal');
    expect(data.studyNote.map((n: { title: string }) => n.title)).toEqual(['Algebra']);
  });

  it('signs out of every device without deleting anything', async () => {
    const other = await googleSignIn({ sub: 'google-cara', email: 'cara@gmail.com', email_verified: true });
    const r = await as(token).post('/me/sign-out-everywhere');
    expect(r.body.ended).toBeGreaterThanOrEqual(2);
    expect(await accessToken(refresh)).toBeNull();
    expect(await accessToken(other.refresh)).toBeNull();
    const back = (await accessToken((await googleSignIn({ sub: 'google-cara', email: 'cara@gmail.com', email_verified: true })).refresh))!;
    expect((await as(back, space).get('/library/notes')).body.map((n: { title: string }) => n.title)).toEqual(['Algebra']);
  });
});

describe('behind a web app that passes /api/* through to the API', () => {
  it('signs in with the /api path in the return address and the cookie paths', async () => {
    const proxied = await createApp(
      testConfig({ API_PUBLIC_URL: 'http://localhost:3000/api', GOOGLE_CLIENT_ID: CLIENT.id, GOOGLE_CLIENT_SECRET: CLIENT.secret, GOOGLE_ISSUER: google.issuer }),
    );
    await proxied.init();
    const via = request(proxied.getHttpServer());
    try {
      google.state.nextLogin = { sub: 'google-proxied', email: 'proxied.student@gmail.com', email_verified: true, name: 'Pro' };
      const start = await via.get('/auth/google/start').query({ returnTo: '/dashboard' });
      expect(new URL(start.headers.location).searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/auth/google/callback');
      expect(String(start.headers['set-cookie'])).toContain('Path=/api/auth/google');
      const back = new URL((await fetch(start.headers.location, { redirect: 'manual' })).headers.get('location')!);
      expect(back.pathname).toBe('/api/auth/google/callback');
      // The web app strips /api before passing the request on.
      const cb = await via.get(back.pathname.replace(/^\/api/, '') + back.search).set('Cookie', cookieHeader(cookies(start)));
      expect(cb.headers.location).toBe(`${WEB}/dashboard`);
      expect(String(cb.headers['set-cookie'])).toContain('Path=/api/auth;');
      const r = await via.post('/auth/refresh').set('Origin', WEB).set('Cookie', `sc_refresh=${cookies(cb).sc_refresh}`);
      expect(r.status).toBe(200);
    } finally {
      await proxied.close();
    }
  });
});

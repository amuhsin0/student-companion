import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codeAt, currentStep, matchStep } from '../src/auth/totp.js';
import { createApp } from '../src/create-app.js';
import { cookies, testConfig, WEB } from './helpers.js';
import { SEED } from './seed.js';

// Two-step sign-in with an authenticator app, which admin routes need.
let app: INestApplication;
let http: ReturnType<typeof request>;

const ADMIN = 'codes.admin@a.example.edu';

/** Signs in without a second factor, as Google does. Returns the access token and refresh cookie. */
async function signIn(email = ADMIN) {
  const r = await http.post('/auth/dev/login').send({ email, mfa: false });
  return { token: r.body.accessToken as string, refresh: cookies(r).sc_refresh! };
}
const as = (token: string) => ({
  get: (p: string, uni?: string) => (uni ? http.get(p).set('X-University-Id', uni) : http.get(p)).set('Authorization', `Bearer ${token}`),
  post: (p: string, body: object = {}) => http.post(p).set('Authorization', `Bearer ${token}`).send(body),
});
const auditLog = (token: string) => as(token).get('/audit-events', SEED.uniA);

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  const owner = (await http.post('/auth/dev/login').send({ email: SEED.emails.adminA, mfa: true })).body.accessToken;
  const invite = await as(owner).post('/memberships', { email: ADMIN, role: 'UNIVERSITY_ADMIN' }).set('X-University-Id', SEED.uniA);
  expect(invite.status).toBe(201);
});
afterAll(async () => {
  await app?.close();
});

describe('codes', () => {
  // RFC 6238, appendix B: the SHA-1 key "12345678901234567890", last six digits.
  const RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

  it('match the RFC test values', () => {
    expect(codeAt(RFC, Math.floor(59 / 30))).toBe('287082');
    expect(codeAt(RFC, Math.floor(1111111109 / 30))).toBe('081804');
    expect(codeAt(RFC, Math.floor(2000000000 / 30))).toBe('279037');
  });

  it('accept the step before and after, never an older one or a used one', () => {
    const now = 1111111109_000;
    const step = currentStep(now);
    expect(matchStep(RFC, codeAt(RFC, step - 1), 0, now)).toBe(step - 1);
    expect(matchStep(RFC, codeAt(RFC, step + 1), 0, now)).toBe(step + 1);
    expect(matchStep(RFC, codeAt(RFC, step - 2), 0, now)).toBeNull();
    expect(matchStep(RFC, codeAt(RFC, step), step, now)).toBeNull();
    expect(matchStep(RFC, '12345', 0, now)).toBeNull();
  });
});

describe('two-step sign-in for admins', () => {
  let secret = '';
  let confirmStep = 0;
  let recovery: string[] = [];

  it('an admin without it is asked for a code', async () => {
    const { token } = await signIn();
    const r = await auditLog(token);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: 'mfa_required', message: 'Enter a code from your authenticator app to do this' });
    expect((await as(token).post('/me/mfa/verify', { code: '123456' })).body.code).toBe('mfa_not_set_up');
    expect((await as(token).get('/me/mfa')).body).toEqual({ enabled: false, recoveryCodesLeft: 0, thisSession: false });
  });

  it('is set up by scanning a QR code and entering the first code, which also unlocks this session', async () => {
    const { token, refresh } = await signIn();
    const setup = await as(token).post('/me/mfa/setup');
    expect(setup.status).toBe(200);
    expect(setup.body.qrSvg).toMatch(/^<svg/);
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\/Student%20Companion%3Acodes\.admin%40a\.example\.edu\?secret=/);
    secret = setup.body.secret.replace(/ /g, '');
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);

    expect((await as(token).post('/me/mfa/confirm', { code: '000000' })).body.code).toBe('wrong_code');
    confirmStep = currentStep();
    const ok = await as(token).post('/me/mfa/confirm', { code: codeAt(secret, confirmStep) });
    expect(ok.status).toBe(200);
    recovery = ok.body.recoveryCodes;
    expect(recovery).toHaveLength(10);
    expect(recovery[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    expect((await auditLog(ok.body.accessToken)).status).toBe(200);

    // It lasts for the rest of the session: a refresh keeps it.
    const r = await http.post('/auth/refresh').set('Origin', WEB).set('Cookie', `sc_refresh=${refresh}`);
    expect((await auditLog(r.body.accessToken)).status).toBe(200);
    expect((await as(r.body.accessToken).get('/me/mfa')).body).toEqual({ enabled: true, recoveryCodesLeft: 10, thisSession: true });
    expect((await as(token).post('/me/mfa/setup')).status).toBe(409);
  });

  it('a new sign-in asks again; a code works once', async () => {
    const { token } = await signIn();
    expect((await auditLog(token)).status).toBe(403);
    // The code used to confirm cannot be used again.
    expect((await as(token).post('/me/mfa/verify', { code: codeAt(secret, confirmStep) })).body.code).toBe('wrong_code');
    const next = codeAt(secret, currentStep() + 1);
    const ok = await as(token).post('/me/mfa/verify', { code: next });
    expect(ok.status).toBe(200);
    expect((await auditLog(ok.body.accessToken)).status).toBe(200);
    const again = await signIn();
    expect((await as(again.token).post('/me/mfa/verify', { code: next })).body.code).toBe('wrong_code');
  });

  it('a recovery code works once, written any way', async () => {
    const { token } = await signIn();
    const ok = await as(token).post('/me/mfa/verify', { code: ` ${recovery[0]!.toUpperCase().replace('-', ' ')} ` });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ usedRecovery: true, recoveryCodesLeft: 9 });
    expect((await auditLog(ok.body.accessToken)).status).toBe(200);
    expect((await as((await signIn()).token).post('/me/mfa/verify', { code: recovery[0] })).body.code).toBe('wrong_code');
  });

  it('is nobody else’s business, and does not give anyone else admin access', async () => {
    const other = await signIn(SEED.emails.studentA);
    expect((await as(other.token).get('/me/mfa')).body.enabled).toBe(false);
    expect((await as(other.token).post('/me/mfa/verify', { code: recovery[1] })).body.code).toBe('mfa_not_set_up');
  });

  it('can only be turned off with a code', async () => {
    const { token } = await signIn();
    expect((await as(token).post('/me/mfa/disable', { code: '000000' })).body.code).toBe('wrong_code');
    expect((await as(token).post('/me/mfa/disable', { code: recovery[1] })).body).toEqual({ enabled: false });
    expect((await as(token).get('/me/mfa')).body.enabled).toBe(false);
    expect((await auditLog(token)).status).toBe(403);
  });
});

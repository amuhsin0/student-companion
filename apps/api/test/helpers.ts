import { randomBytes } from 'node:crypto';
import { exportJWK, generateKeyPair, importJWK, SignJWT, type CryptoKey } from 'jose';
import { inject } from 'vitest';
import { loadConfig } from '../src/config.js';

export const WEB = 'http://web.test';
export const API_PUBLIC = 'http://api.test';

const { privateKey } = await generateKeyPair('ES256', { extractable: true });
export const signingJwk = { ...(await exportJWK(privateKey)), kid: 'test-key' };
export const ssoKey = randomBytes(32).toString('base64');

/** The smallest things the API takes for a photo, a preview of one, and a recording: only their first bytes are read. */
export const PHOTO = Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.alloc(3000, 7)]);
export const THUMB = Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.alloc(100, 7)]);
export const AUDIO = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(2000, 3)]);

export function testConfig(overrides: Record<string, string> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: inject('apiUrl'),
    API_PUBLIC_URL: API_PUBLIC,
    WEB_ORIGIN: WEB,
    AUTH_ISSUER: 'test-issuer',
    AUTH_AUDIENCE: 'test-api',
    AUTH_SIGNING_KEY: JSON.stringify(signingJwk),
    SSO_SECRET_KEY: ssoKey,
    AUTH_DEV_LOGIN: 'true',
    SSO_ALLOW_HTTP: 'true',
    // Off for most tests, which send many requests from one address; rate-limit.test.ts turns it on.
    RATE_LIMIT: 'off',
    ...overrides,
  });
}

/** Signs a token with any key and claims, to test what the API rejects. */
export async function rawToken(opts: { key?: CryptoKey; audience?: string; sub?: string } = {}) {
  const key = opts.key ?? ((await importJWK(signingJwk, 'ES256')) as CryptoKey);
  return new SignJWT({ email: 'x@example.edu', mfa: true, sid: 's' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
    .setSubject(opts.sub ?? '0190a000-0000-7000-8000-000000000a01')
    .setIssuer('test-issuer')
    .setAudience(opts.audience ?? 'test-api')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);
}

/** "name=value" pairs from a response's Set-Cookie headers. */
export function cookies(res: { headers: Record<string, unknown> }): Record<string, string> {
  const out: Record<string, string> = {};
  const set = res.headers['set-cookie'];
  for (const line of Array.isArray(set) ? set : set ? [String(set)] : []) {
    const [pair] = String(line).split(';');
    const i = pair.indexOf('=');
    out[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return out;
}

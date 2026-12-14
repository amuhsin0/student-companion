import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { testConfig } from './helpers.js';

const SECRET = 'x'.repeat(40);
let app: INestApplication;
let http: ReturnType<typeof request>;

beforeAll(async () => {
  app = await createApp(testConfig({ PROXY_SECRET: SECRET }));
  await app.init();
  http = request(app.getHttpServer());
});
afterAll(async () => {
  await app?.close();
});

describe('only the website may call the API (PROXY_SECRET)', () => {
  it('refuses requests without the secret, or with a wrong one', async () => {
    expect((await http.get('/auth/providers')).status).toBe(403);
    expect((await http.get('/auth/providers').set('x-proxy-secret', 'y'.repeat(40))).status).toBe(403);
    expect((await http.get('/auth/providers').set('x-proxy-secret', 'short')).status).toBe(403);
  });

  it('lets the health check through without it', async () => {
    expect((await http.get('/health')).status).toBe(200);
  });

  it('passes requests that carry it', async () => {
    const r = await http.get('/me').set('x-proxy-secret', SECRET);
    expect(r.status).toBe(401); // reached the API, which wants a sign-in
  });

  it('takes the visitor address the website names, and only from the website', async () => {
    const su = new pg.Client({ connectionString: inject('superUrl') });
    await su.connect();
    const ipOf = async (email: string) =>
      (await su.query('SELECT s.ip FROM session s JOIN users u ON u.id = s.user_id WHERE u.email = $1 ORDER BY s.created_at DESC LIMIT 1', [email])).rows[0]?.ip;
    try {
      await http.post('/auth/dev/login').set('x-proxy-secret', SECRET).set('x-client-ip', '203.0.113.7').send({ email: 'ip.one@example.com' });
      expect(await ipOf('ip.one@example.com')).toBe('203.0.113.7');
      // Not an address: ignored.
      await http.post('/auth/dev/login').set('x-proxy-secret', SECRET).set('x-client-ip', 'evil; drop').send({ email: 'ip.two@example.com' });
      expect(await ipOf('ip.two@example.com')).not.toBe('evil; drop');
      // Without the secret the request never gets in.
      expect((await http.post('/auth/dev/login').set('x-client-ip', '203.0.113.8').send({ email: 'ip.three@example.com' })).status).toBe(403);
    } finally {
      await su.end();
    }
  });

  it('refuses a secret shorter than 32 characters in the config', () => {
    expect(() => testConfig({ PROXY_SECRET: 'too-short' })).toThrow();
  });
});

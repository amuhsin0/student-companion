import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

  it('refuses a secret shorter than 32 characters in the config', () => {
    expect(() => testConfig({ PROXY_SECRET: 'too-short' })).toThrow();
  });
});

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { testConfig } from './helpers.js';

const SECRET = 'c'.repeat(40);
const apps: INestApplication[] = [];
async function start(overrides: Record<string, string> = {}) {
  const app = await createApp(testConfig(overrides));
  await app.init();
  apps.push(app);
  return request(app.getHttpServer());
}
afterAll(async () => {
  await Promise.all(apps.map((a) => a.close()));
});

describe('POST /cron/tick (the scheduled job on hosts without an always-on server)', () => {
  it('is off without CRON_SECRET', async () => {
    const http = await start();
    expect((await http.post('/cron/tick').set('Authorization', `Bearer ${SECRET}`)).status).toBe(404);
  });

  it('needs the secret, then rolls plans forward and sends pushes', async () => {
    const http = await start({ CRON_SECRET: SECRET });
    expect((await http.post('/cron/tick')).status).toBe(403);
    expect((await http.post('/cron/tick').set('Authorization', `Bearer ${'d'.repeat(40)}`)).status).toBe(403);
    const r = await http.post('/cron/tick').set('Authorization', `Bearer ${SECRET}`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ checked: expect.any(Number), replanned: expect.any(Number), failed: 0, pushed: 0 });
  });

  it('refuses a short secret in the config', () => {
    expect(() => testConfig({ CRON_SECRET: 'short' })).toThrow();
  });
});

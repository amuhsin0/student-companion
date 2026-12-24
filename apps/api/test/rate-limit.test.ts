import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryCounter, RateLimited, RateLimiter, RULES } from '../src/common/rate-limit.js';
import { createApp } from '../src/create-app.js';
import { testConfig, WEB } from './helpers.js';
import { SEED } from './seed.js';

// Request limits, with the limiter on (other test files turn it off). Nothing here writes data.
let app: INestApplication;
let http: ReturnType<typeof request>;

const token = async (email: string) => (await http.post('/auth/dev/login').send({ email, mfa: true })).body.accessToken as string;

/** Sends n requests, a batch at a time, and returns their status codes. */
async function burst(n: number, send: () => request.Test) {
  const out: request.Response[] = [];
  for (let i = 0; i < n; i += 50) out.push(...(await Promise.all(Array.from({ length: Math.min(50, n - i) }, send))));
  return out;
}

beforeAll(async () => {
  app = await createApp(testConfig({ RATE_LIMIT: 'on', TUTOR: 'true' }));
  await app.init();
  http = request(app.getHttpServer());
});
afterAll(async () => {
  await app?.close();
});

describe('counting', () => {
  it('counts within a window and starts again in the next', async () => {
    const c = new MemoryCounter();
    expect([await c.hit('k', 40), await c.hit('k', 40), await c.hit('other', 40)]).toEqual([1, 2, 1]);
    await new Promise((r) => setTimeout(r, 60));
    expect(await c.hit('k', 40)).toBe(1);
  });

  it('lets requests through when the counter is down, rather than blocking everyone', async () => {
    const limiter = new RateLimiter(testConfig({ RATE_LIMIT: 'on' }));
    (limiter as unknown as { counter: unknown }).counter = { hit: () => Promise.reject(new Error('redis down')) };
    await expect(limiter.check(['aiMinute'], { user: 'u' })).resolves.toBeUndefined();
  });

  it('says how long to wait, in words', async () => {
    const limiter = new RateLimiter(testConfig({ RATE_LIMIT: 'on' }));
    for (let i = 0; i < RULES.export.limit; i++) await limiter.check(['export'], { user: 'u' });
    const err = await limiter.check(['export'], { user: 'u' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RateLimited);
    expect((err as RateLimited).retryAfter).toBeGreaterThan(0);
    expect((err as RateLimited).message).toMatch(/Try again in \d+ (seconds|minutes)/);
    // Someone else is not affected.
    await expect(limiter.check(['export'], { user: 'v' })).resolves.toBeUndefined();
  });
});

describe('limits on the API', () => {
  // Counts start over at each full minute, so the clock stands still: a burst that ran into the next one would get through.
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());

  it('sends a browser that starts too many sign-ins back to the sign-in page with a message', async () => {
    const all = await burst(RULES.signIn.limit + 1, () => http.get('/auth/google/start'));
    expect(all.filter((r) => r.headers.location === `${WEB}/sign-in?error=google_off`)).toHaveLength(RULES.signIn.limit);
    const last = all.find((r) => r.headers.location !== `${WEB}/sign-in?error=google_off`)!;
    expect(last.status).toBe(302);
    expect(last.headers.location).toBe(`${WEB}/sign-in?error=rate_limited`);
    expect(Number(last.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('limits AI Tutor questions per person', async () => {
    const t = await token(SEED.emails.studentA);
    const ask = () => http.post('/tutor/ask').set('Authorization', `Bearer ${t}`).set('X-University-Id', SEED.uniA).send({ question: 'What is AM?', mode: 'explain' });
    const all = await burst(RULES.aiMinute.limit + 1, ask);
    // No model is set up in tests, so the allowed ones answer 503; the one over the limit is refused before that.
    // Requests in a batch arrive in any order, so count rather than look at the last one.
    expect(all.filter((r) => r.status === 503)).toHaveLength(RULES.aiMinute.limit);
    const last = all.find((r) => r.status === 429)!;
    expect(last.status).toBe(429);
    expect(last.body).toMatchObject({ code: 'rate_limited', retryAfter: expect.any(Number) });
    expect(last.body.message).toMatch(/^Too many requests/);
    expect(last.headers['retry-after']).toBe(String(last.body.retryAfter));
  });

  it('limits everything one person does, without affecting anyone else', async () => {
    const t = await token(SEED.emails.studentA2);
    const all = await burst(RULES.user.limit + 1, () => http.get('/me').set('Authorization', `Bearer ${t}`));
    expect(all.filter((r) => r.status === 200)).toHaveLength(RULES.user.limit);
    expect(all.filter((r) => r.status === 429)).toHaveLength(1);
    const other = await token(SEED.emails.lecturerA);
    expect((await http.get('/me').set('Authorization', `Bearer ${other}`)).status).toBe(200);
  });

  it('never limits the health check', async () => {
    const all = await burst(120, () => http.get('/health'));
    expect(all.every((r) => r.status < 400)).toBe(true);
  });
});

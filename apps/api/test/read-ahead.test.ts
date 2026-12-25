import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { fakeBrowser } from './browser-shim.js';
import { testConfig } from './helpers.js';

// What Settings › Everything offline reads (apps/web/lib/read-ahead.ts) against the real API: all a person has must be in it,
// since nothing else can be opened without the internet.

/* eslint-disable @typescript-eslint/no-explicit-any */
// The website is built with other settings than the API, so its files are loaded as they are, without their types.
const web = (file: string): Promise<any> => import(/* @vite-ignore */ path.resolve(import.meta.dirname, `../../web/lib/${file}.ts`).replaceAll('\\', '/'));

let app: INestApplication;
let uni = '';
let ahead: any;
let network: any;
let call: (at: string, method?: string, body?: unknown) => Promise<any>;
const asked: string[] = [];
const direct = globalThis.fetch;

/** A photo of a few bytes, in a course or a note. */
async function photo(title: string, where: { courseId?: string; noteId?: string }) {
  const bytes = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==', 'base64');
  const { id } = await call('/files', 'POST', { kind: 'photo', title, filename: 'a.jpg', size: bytes.length, ...where });
  const form = new FormData();
  form.set('file', new Blob([bytes], { type: 'image/jpeg' }), 'part');
  await call(`/files/${id}/parts/0`, 'PUT', form);
  await call(`/files/${id}/complete`, 'POST');
  return id as string;
}

beforeAll(async () => {
  app = await createApp(testConfig());
  await app.listen(0);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  vi.stubEnv('NEXT_PUBLIC_API_URL', base);
  fakeBrowser();
  const email = 'read-ahead@test.dev';
  await app.get(DbService).provisionGoogleUser('read-ahead', email, 'Read Ahead', true);
  const signedIn = await (await direct(`${base}/auth/dev/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, mfa: true }) })).json() as { accessToken: string };
  const headers: Record<string, string> = { authorization: `Bearer ${signedIn.accessToken}` };
  call = async (at, method = 'GET', body) => {
    const form = body instanceof FormData;
    const r = await direct(`${base}${at}`, { method, headers: { ...headers, ...(body && !form ? { 'content-type': 'application/json' } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    if (!r.ok) throw new Error(`${method} ${at}: ${r.status} ${text}`);
    return text ? JSON.parse(text) : undefined;
  };
  uni = (await call('/me')).memberships[0].university.id;
  headers['x-university-id'] = uni;
  vi.stubGlobal('fetch', (at: string, init?: RequestInit) => {
    asked.push(String(at).replace(base, ''));
    return direct(at, init);
  });
  vi.resetModules();
  const auth = await web('auth');
  auth.adoptAccessToken(signedIn.accessToken);
  network = await web('network');
  ahead = await web('read-ahead');
});
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await app?.close();
});

describe('reading everything ahead', () => {
  it('finds the files of courses, archived courses and notes, and never goes backwards', async () => {
    const now = await call('/courses', 'POST', { title: 'Circuits', term: '2026 Fall' });
    const old = await call('/courses', 'POST', { title: 'Old Physics', term: '2025 Fall' });
    const note = await call('/library/notes', 'POST', { title: 'Diodes', body: 'One way.', courseId: now.id });
    const ids = [await photo('Board', { courseId: now.id }), await photo('Archived', { courseId: old.id }), await photo('In a note', { noteId: note.id })];
    await call(`/courses/${old.id}`, 'PATCH', { archived: true });

    const steps: number[] = [];
    const everything = await ahead.readAhead(uni, true, (share: number) => steps.push(share));
    expect(everything.files.map((f: any) => f.id).sort()).toEqual(ids.sort());
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    for (const at of ['/me', '/departments', '/notifications/preferences', `/library/notes/${note.id}`, `/courses/${old.id}`]) expect(asked).toContain(at);

    // By itself it reads only what is used most.
    const some = await ahead.readAhead(uni, false);
    expect(some.files.map((f: any) => f.id)).toEqual([ids[0]]);
  }, 40_000);

  it('says when it could not read everything, instead of leaving some out', async () => {
    await expect(ahead.readAhead(uni, true, () => {}, () => false)).rejects.toSatisfy((e: unknown) => network.isOfflineError(e));
  });
});

import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { testConfig } from './helpers.js';
import { SEED } from './seed.js';

// The app's search: the list the server gives (GET /search) and the matching done on the phone (apps/web/lib/search.ts).

/* eslint-disable @typescript-eslint/no-explicit-any */
// The website is built with other settings than the API, so its files are loaded as they are, without their types.
const web = (file: string): Promise<any> => import(/* @vite-ignore */ path.resolve(import.meta.dirname, `../../web/lib/${file}.ts`).replaceAll('\\', '/'));

let app: INestApplication;
let http: ReturnType<typeof request>;
interface Person { token: string; uni: string }
const people = new Map<string, Person>();
async function person(name: string): Promise<Person> {
  const known = people.get(name);
  if (known) return known;
  const email = `${name}@search.test`;
  await app.get(DbService).provisionGoogleUser(`search-${name}`, email, name, true);
  const token = (await http.post('/auth/dev/login').send({ email, mfa: true })).body.accessToken as string;
  const me = (await http.get('/me').set('Authorization', `Bearer ${token}`)).body;
  const p = { token, uni: me.memberships[0].university.id as string };
  people.set(name, p);
  return p;
}
async function call(who: Person, method: 'get' | 'post' | 'patch' | 'put' | 'delete', at: string, body?: object) {
  const r = http[method](at).set('Authorization', `Bearer ${who.token}`).set('X-University-Id', who.uni);
  const res = await (body ? r.send(body) : r);
  if (res.status >= 400) throw new Error(`${method} ${at}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

let lib: any;
const speech: Record<string, any> = {};
beforeAll(async () => {
  app = await createApp(testConfig());
  await app.init();
  http = request(app.getHttpServer());
  lib = await web('search');
  for (const lang of ['en', 'ar', 'ckb', 'kmr']) {
    speech[lang] = {
      t: Object.values(await web(`i18n/messages/${lang}`)).find((x: any) => x?.search),
      fill: (s: string) => s, day: (d: string) => d, date: (d: string) => d.slice(0, 10),
      parts: (x: unknown[]) => x.filter(Boolean).join(' · '), names: { days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] },
    };
  }
});
afterAll(async () => { await app?.close(); });

const HAS = { phone: true, email: true, spaces: true, owner: true };
const titles = (found: any) => found.hits.map((h: any) => h.entry.title);

describe('GET /search', () => {
  it('has everything a student made, and nobody else’s', async () => {
    const me = await person('one');
    const other = await person('two');
    const course = await call(me, 'post', '/courses', { title: 'Electronic Circuits', code: 'EE-204', term: '2026 Fall' });
    const lecture = await call(me, 'post', `/courses/${course.id}/topics`, { title: 'Week one', kind: 'lecture' });
    await call(me, 'post', `/courses/${course.id}/topics`, { title: 'Diodes', parentId: lecture.id });
    await call(me, 'post', `/courses/${course.id}/assessments`, { title: 'Midterm', type: 'midterm', date: '2027-01-20' });
    await call(me, 'post', `/courses/${course.id}/sessions`, { kind: 'lab', weekday: 2, start: '10:00', end: '12:00', location: 'Lab B12' });
    await call(me, 'post', `/courses/${course.id}/links`, { name: 'Multisim 14.2', url: 'https://www.ni.com/multisim' });
    await call(me, 'post', `/courses/${course.id}/folders`, { name: 'Past papers', color: 'orange' });
    await call(me, 'post', '/library/notes', { title: 'Rectifiers', body: 'Half wave and full wave.', courseId: course.id });
    await call(me, 'post', '/library/cards', { front: 'What is a diode?', back: 'It conducts one way.', courseId: course.id });
    await call(me, 'post', '/library/quizzes', { title: 'Quick check', questions: [{ prompt: 'Which way does it conduct?', choices: ['One', 'Two'], answerIndex: 0 }] });
    await call(me, 'post', '/library/mistakes', { question: 'Sign of the drop', rightAnswer: 'Minus' });
    await call(other, 'post', '/library/notes', { title: 'Somebody else’s note', body: 'Private.' });

    const got = await call(me, 'get', '/search');
    expect(got.courses).toMatchObject([{ id: course.id, title: 'Electronic Circuits', archived: false }]);
    expect(got.topics.map((x: any) => x.title).sort()).toEqual(['Diodes', 'Week one']);
    expect(got.exams).toMatchObject([{ title: 'Midterm', date: '2027-01-20' }]);
    expect(got.classes).toMatchObject([{ kind: 'lab', location: 'Lab B12' }]);
    expect(got.links).toMatchObject([{ name: 'Multisim 14.2' }]);
    expect(got.folders).toMatchObject([{ name: 'Past papers' }]);
    expect(got.notes).toMatchObject([{ title: 'Rectifiers', body: 'Half wave and full wave.' }]);
    expect(got.cards).toMatchObject([{ front: 'What is a diode?' }]);
    expect(got.quizzes).toMatchObject([{ title: 'Quick check', questions: 'Which way does it conduct?' }]);
    expect(got.mistakes).toMatchObject([{ question: 'Sign of the drop', resolved: false }]);
    expect(JSON.stringify(got)).not.toContain('Somebody else');

    const theirs = await call(other, 'get', '/search');
    expect(theirs.notes).toHaveLength(1);
    expect([theirs.courses, theirs.links, theirs.cards, theirs.quizzes, theirs.mistakes, theirs.folders].flat()).toEqual([]);
  }, 40_000);

  it('gives a university’s student only the courses they are on, and needs a university', async () => {
    const token = (await http.post('/auth/dev/login').send({ email: SEED.emails.studentA, mfa: true })).body.accessToken;
    const mine = await http.get('/search').set('Authorization', `Bearer ${token}`).set('X-University-Id', SEED.uniA);
    expect(mine.status).toBe(200);
    const shown = (await http.get('/courses').set('Authorization', `Bearer ${token}`).set('X-University-Id', SEED.uniA)).body as { id: string }[];
    const listed = new Set(mine.body.courses.map((c: any) => c.id));
    for (const c of shown) expect(listed).toContain(c.id);
    expect((await http.get('/search').set('Authorization', `Bearer ${token}`).set('X-University-Id', SEED.uniB)).status).toBeGreaterThanOrEqual(400);
    expect((await http.get('/search')).status).toBe(401);
  });

  it('is found by its name, by what is in it, by its course and with a slip of the finger', async () => {
    const me = await person('one');
    const entries = lib.entriesOf(await call(me, 'get', '/search'), [], speech.en);
    const ask = (q: string) => lib.search(entries, q);
    expect(titles(ask('circ'))[0]).toBe('Electronic Circuits');
    expect(titles(ask('multisim'))).toEqual(['Multisim 14.2']);
    expect(titles(ask('ni.com'))).toEqual(['Multisim 14.2']);
    expect(titles(ask('full wave'))).toEqual(['Rectifiers']);
    expect(titles(ask('note circuits'))).toEqual(['Rectifiers']);
    expect(titles(ask('b12'))).toEqual(['Lab · Lab B12']);
    // A code finds its course, but is not shown.
    expect(ask('ee 204').hits.map((h: any) => h.entry.under)).toEqual(['2026 Fall']);
    expect(ask('multisin')).toMatchObject({ close: true });
    expect(titles(ask('multisin'))).toEqual(['Multisim 14.2']);
    expect(titles(ask('zzzzz'))).toEqual([]);
    expect(ask('  ').hits).toEqual([]);
    // Each result opens where it is.
    expect(ask('past papers').hits[0].entry.open).toMatchObject({ do: 'go', target: { page: 'courses', thing: 'files' } });
    expect(ask('multisim').hits[0].entry.open).toMatchObject({ do: 'go', target: { page: 'courses', thing: expect.stringMatching(/^link-/) } });
  });
});

describe('the search on the phone', () => {
  it('finds the app’s screens and settings in every language, by what people call them', () => {
    const top = (lang: string, q: string) => lib.search(lib.appEntries(speech[lang], HAS), q).hits[0]?.entry.key;
    for (const [q, key] of [['dark', 'set-theme'], ['font', 'set-textSize'], ['rubellite', 'set-accent'], ['colour', 'set-accent'], ['background', 'set-background'], ['university', 'set-studies'], ['profile photo', 'set-profile'], ['countdown widget', 'set-widget'], ['log out', 'set-signIn'], ['offline', 'set-keepAll'], ['alarm', 'tool-alarm'], ['pomodoro', 'tool-timer'], ['notification sound', 'set-sound'], ['ringtone', 'tool-alarm'], ['widget', 'set-widget'], ['password', 'set-twoStep'], ['arabic', 'set-language'], ['calendar', 'page-planner'], ['scan', 'tool-pdf']]) expect([q, top('en', q!)]).toEqual([q, key]);
    for (const lang of ['ar', 'ckb', 'kmr']) {
      expect([lang, top(lang, 'dark mode')]).toEqual([lang, 'set-theme']);
      const { t } = speech[lang];
      // Every one of them by its own name, and none shown without one.
      for (const e of lib.appEntries(speech[lang], HAS)) {
        expect(e.title, `${lang} ${e.key}`).toBeTruthy();
        expect(lib.search(lib.appEntries(speech[lang], HAS), e.title).hits.map((h: any) => h.entry.key), `${lang} ${e.title}`).toContain(e.key);
      }
      expect(Object.keys(t.search.words).sort()).toEqual(Object.keys(speech.en.t.search.words).sort());
    }
  });

  it('finds a box in Settings for every setting', async () => {
    const { boxOf } = await web('settings-boxes');
    const things = lib.appEntries(speech.en, HAS).filter((e: any) => e.key.startsWith('set-')).map((e: any) => e.open.target.thing);
    expect(things.length).toBeGreaterThan(15);
    expect(things.filter((x: string) => !boxOf(x))).toEqual([]);
  });

  it('leaves out what a person does not have', () => {
    const keys = lib.appEntries(speech.en, { phone: false, email: false, spaces: false, owner: false }).map((e: any) => e.key);
    for (const k of ['tool-quiet', 'set-widget', 'set-email', 'set-spaces', 'set-reset']) expect(keys).not.toContain(k);
    expect(keys).toContain('set-keepAll');
  });

  it('reads letters that look alike as the same', () => {
    expect(lib.fold('كُردی')).toBe(lib.fold('کوردي').replace('و', ''));
    expect(lib.fold('ڕێکخستن')).toBe(lib.fold('ریکخستن'));
    expect(lib.fold('الهندسة')).toBe(lib.fold('الهندسه'));
    expect(lib.fold('أحمد إلى آخر')).toBe(lib.fold('احمد الي اخر'));
    expect(lib.fold('Café ٢٠٢٦')).toBe('cafe 2026');
    expect(lib.near('elecronic', 'electronic')).toBe(true);
    expect(lib.near('cat', 'electronic')).toBe(false);
  });

  it('marks what was typed in the text as it is written', () => {
    expect(lib.marked('Ohm’s Law and ohms', ['ohms'])).toEqual(['', 'Ohm’s', ' Law and ', 'ohms']);
    expect(lib.marked('الهندسة الكهربائية', ['هندسه']).join('')).toBe('الهندسة الكهربائية');
    expect(lib.marked('الهندسة', ['هندسه'])[1]).toBe('هندسة');
    expect(lib.marked('nothing', ['x'])).toEqual(['nothing']);
    const long = `${'word '.repeat(60)}rectifier ${'more '.repeat(60)}`;
    const piece = lib.glimpse(long, ['rectifier']);
    expect(piece).toContain('rectifier');
    expect(piece.length).toBeLessThan(120);
    expect(lib.glimpse('short', ['x'])).toBeNull();
  });

  it('has what was changed without the internet', async () => {
    const view = await web('changes-view');
    const empty = Object.fromEntries(['courses', 'topics', 'exams', 'classes', 'documents', 'folders', 'links', 'files', 'notes', 'cards', 'quizzes', 'mistakes', 'plans', 'planTopics', 'dues', 'events', 'sessions'].map((k) => [k, []]));
    const base = { userId: 'u', universityId: 'v', at: '2026-12-25T10:00:00.000Z', tries: 0, nextTry: 0, label: '' };
    const changes = [
      { ...base, id: '1', method: 'POST', path: '/library/notes', kind: 'note+', body: { title: 'Made offline', body: 'x' }, creates: 'n1', row: { id: 'n1', title: 'Made offline', body: 'x', courseId: null } },
      { ...base, id: '2', method: 'DELETE', path: '/library/notes/n0', kind: 'note-', body: null },
    ];
    const out = await view.show('/search', { ...empty, notes: [{ id: 'n0', title: 'Gone', body: '', courseId: null }] }, changes, { path: '/search', read: async () => null });
    expect(out.notes.map((n: any) => n.title)).toEqual(['Made offline']);
    expect(view.readsAfter(changes[0], new Date())).toContain('/search');
    expect(view.readsAfter({ kind: 'tick', method: 'POST', path: '/planner/items/a/done', body: { done: true } }, new Date())).not.toContain('/search');
  });
});

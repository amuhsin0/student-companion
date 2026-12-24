import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { DbService } from '../src/common/db.service.js';
import { createApp } from '../src/create-app.js';
import { fakeBrowser } from './browser-shim.js';
import { testConfig } from './helpers.js';

// The website's own offline code (apps/web/lib/changes.ts and changes-view.ts) against the real API: what is changed without
// the internet shows at once, outlives closing the app, and reaches the server once, in order, when the connection is back.

/* eslint-disable @typescript-eslint/no-explicit-any */
// The website is built with other settings than the API, so its files are loaded as they are, without their types.
const web = (file: string): Promise<any> => import(/* @vite-ignore */ path.resolve(import.meta.dirname, `../../web/lib/${file}.ts`).replaceAll('\\', '/'));

let app: INestApplication;
let base = '';
let phone: ReturnType<typeof fakeBrowser>;
let me: { id: string; email: string; token: string; uni: string };
let lib: Record<'auth' | 'changes' | 'ids' | 'planner' | 'courses' | 'library' | 'files' | 'store' | 'notifications' | 'network', any>;
let api: { planner: any; courses: any; library: any; files: any };

/** Opens the app on the phone: new code in memory, the same storage. */
async function openApp() {
  vi.resetModules();
  // One after another: when two files ask for a third at the same moment, Vitest can load it twice, and the phone would then
  // have two memories, one of them signed out.
  const opened = [];
  for (const file of ['auth', 'changes', 'pending-ids', 'planner', 'courses', 'library', 'files', 'offline-store', 'notifications', 'network']) opened.push(await web(file));
  const [auth, changes, ids, planner, courses, library, files, store, notifications, network] = opened;
  lib = { auth, changes, ids, planner, courses, library, files, store, notifications, network };
  auth.adoptAccessToken(me.token);
  await store.rememberUser({ id: me.id, email: me.email, displayName: null, isPlatformOwner: false });
  api = { planner: planner.plannerApi(me.uni), courses: courses.coursesApi(me.uni), library: library.libraryApi(me.uni), files: files.filesApi(me.uni) };
}
/** Straight from the server, past the phone. */
const server = async (at: string, init: { method?: string; body?: unknown } = {}): Promise<any> => {
  const r = await direct(`${base}${at}`, {
    method: init.method ?? 'GET', headers: { authorization: `Bearer ${me.token}`, 'x-university-id': me.uni, 'content-type': 'application/json' },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  });
  if (!r.ok) throw new Error(`${init.method ?? 'GET'} ${at}: ${r.status} ${await r.text()}`);
  const text = await r.text();
  return text ? JSON.parse(text) : undefined;
};
const direct = globalThis.fetch;
const upload = () => lib.changes.flushChanges(me.id, true) as Promise<void>;
const waiting = () => lib.changes.waitingChanges(me.id).length as number;
/** With those the server has, but whose new answers the phone has not read yet. */
const unfinished = () => lib.changes.unfinishedChanges(me.id).length as number;
/** The changes the server refused, as the notes on screen list them. */
const refused = (): any[] => phone.rows('zanora-changes', 'changes').filter((c) => c.refused);

let people = 0;
let anatomy = '';
beforeAll(async () => {
  app = await createApp(testConfig());
  await app.listen(0);
  base = `http://localhost:${(app.getHttpServer().address() as AddressInfo).port}`;
  process.env.NEXT_PUBLIC_API_URL = base;
});
afterAll(async () => { await app?.close(); });
// Each test: a new person with a course, on a new phone that has opened every screen once.
beforeEach(async () => {
  const n = ++people;
  const email = `offline.${n}@gmail.com`;
  await app.get(DbService).provisionGoogleUser(`google-offline-${n}`, email, 'Offline', true);
  const { accessToken: token } = (await (await direct(`${base}/auth/dev/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, mfa: false }) })).json()) as { accessToken: string };
  const who = (await (await direct(`${base}/me`, { headers: { authorization: `Bearer ${token}` } })).json()) as any;
  me = { id: who.id ?? who.user.id, email, token, uni: who.memberships[0].university.id };
  anatomy = (await server('/courses', { method: 'POST', body: { title: 'Anatomy', term: '2026 Fall' } })).id;
  await server(`/courses/${anatomy}/topics`, { method: 'POST', body: { title: 'Cells' } });
  await server('/planner/settings', { method: 'PATCH', body: { timezone: 'Asia/Baghdad' } });
  phone = fakeBrowser();
  await openApp();
  await everything();
});
afterEach(() => {
  phone.restore();
  expect(phone.broken).toEqual([]);
});

/** Every screen's answers, as the app shows them. */
async function everything() {
  const { widePlan } = await web('changes-view');
  const own = ((await api.courses.list()) as { id: string }[]).map((c) => c.id);
  return {
    plan: await lib.auth.api(widePlan(new Date()), { universityId: me.uni }),
    studied: await api.planner.courses(), due: await api.planner.assessments(), fixed: await api.planner.fixedEvents(),
    courses: await api.courses.list(), details: await Promise.all(own.map((id) => api.courses.get(id))), folders: await Promise.all(own.map((id) => api.courses.folders(id))), links: await Promise.all(own.map((id) => api.courses.links(id))),
    summary: await api.library.summary(), notes: await api.library.notes(), cards: await api.library.cards(), quizzes: await api.library.quizzes(),
    open: await api.library.mistakes(false), right: await api.library.mistakes(true),
  };
}
/** Without what only the server knows: times, sessions it planned, and the order of rows made in the same moment. */
const shape = (all: Awaited<ReturnType<typeof everything>>) => {
  const drop = new Set(['updatedAt', 'createdAt', 'resolvedAt', 'lastReviewedAt', 'nowMinutes', 'plannedAt']);
  const clean = (v: any): any => (Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, x]) => !drop.has(k) && x !== undefined).map(([k, x]) => [k, clean(x)])) : v);
  const byId = (rows: any[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
  const x = JSON.parse(lib.ids.realIds(JSON.stringify(clean(all))));
  return { ...x, plan: byId(x.plan.items.filter((i: any) => i.source === 'student')), notes: byId(x.notes), cards: byId(x.cards), quizzes: byId(x.quizzes), open: byId(x.open), right: byId(x.right), due: byId(x.due), fixed: byId(x.fixed) };
};

const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** A bit of everything a student does, without the internet. */
async function study() {
  const { planner, courses, library } = api;
  const lecture = await courses.addTopic(anatomy, 'Lecture 1', 'lecture');
  const heart = await courses.addTopic(anatomy, 'Heart', 'topic', lecture.id);
  await courses.addTopic(anatomy, 'Lungs', 'topic', lecture.id);
  await courses.setStatus(heart.id, 'mastered');
  await courses.addAssessment(anatomy, { title: 'Midterm', type: 'midterm', date: soon(9), time: '09:00', weightPercent: 30, topicIds: [lecture.id] });
  await courses.addAssessment(anatomy, { title: 'Quiz one', type: 'quiz', date: soon(9), time: null, weightPercent: null, topicIds: [] });
  const lab = await courses.addSession(anatomy, { kind: 'lab', weekday: 2, start: '10:00', end: '12:00', location: 'Room 4' });
  expect(lab.id).toMatch(/^pending-/);
  await courses.addSession(anatomy, { kind: 'lecture', weekday: 1, start: '08:00', end: '09:00', location: null });
  await courses.update(anatomy, { title: 'Anatomy I', difficulty: 4 });
  const folder = await courses.addFolder(anatomy, 'Week 1', 'teal');
  await courses.updateFolder(folder.id, { name: 'Week one' });
  const link = await courses.addLink(anatomy, { name: 'Multisim', url: 'https://www.ni.com/multisim' });
  await courses.addLink(anatomy, { name: 'Heart video', url: 'https://youtu.be/heart' });
  await courses.updateLink(link.id, { name: 'Multisim 14.2' });

  const maths = await planner.addCourse({ title: 'Maths', difficulty: 2 });
  await planner.addTopic(maths.id, 'Limits');
  await planner.addAssessment({ courseId: maths.id, title: 'Maths final', type: 'final', date: soon(12), time: null, topicIds: [], weightPercent: null });
  await planner.addFixedEvent({ title: 'Gym', kind: 'personal', weekday: 4, date: null, start: '17:00', end: '18:00', travelMinutes: 10 });
  const plan = await planner.addItem({ date: soon(1), start: '19:00', minutes: 45, title: 'Read chapter 2', courseId: anatomy });
  const task = plan.items.find((i: any) => i.title === 'Read chapter 2');
  expect(task.id).toMatch(/^pending-/);
  await planner.updateItem(task.id, { start: '20:00' });
  await planner.updateItem(task.id, { done: true });

  const note = await library.addNote({ title: 'Valves', body: 'Four of them', courseId: anatomy });
  await library.updateNote(note.id, { title: 'Heart valves', body: 'Four of them: mitral…', courseId: anatomy });
  const card = await library.addCard({ front: 'Left valve?', back: 'Mitral', courseId: anatomy, topicId: heart.id });
  await library.addCard({ front: 'Right valve?', back: 'Tricuspid' });
  await library.review(card.id, 'easy');
  const slip = await library.addMistake({ question: 'Which side?', rightAnswer: 'Left', wrongAnswer: 'Right' });
  await library.updateMistake(slip.id, { resolved: true });
  await library.addMistake({ question: 'How many?', rightAnswer: 'Four' });
  await library.addQuiz({ title: 'Heart quiz', courseId: anatomy, questions: [{ prompt: 'Valves?', choices: ['3', '4'], answerIndex: 1 }] });
  return { lecture, heart, folder, task, note, card };
}

describe('changes made without the internet', () => {
  it('show at once and after reopening the app, then are on the server exactly as shown', async () => {
    phone.connect(false);
    const made = await study();
    const before = await everything();
    expect(before.details[0].topics.map((t: any) => [t.title, t.status])).toEqual([['Cells', 'new'], ['Heart', 'mastered'], ['Lecture 1', 'new'], ['Lungs', 'new']]);
    expect(before.studied.map((c: any) => [c.title, c.topics.length])).toEqual([['Maths', 1], ['Anatomy I', 3]]);
    expect(before.due.map((a: any) => a.title).sort()).toEqual(['Maths final', 'Midterm', 'Quiz one']);
    expect(before.fixed.map((f: any) => f.title).sort()).toEqual(['Anatomy I lab · Room 4', 'Anatomy I lecture', 'Gym']);
    expect(before.summary).toMatchObject({ notes: 1, cards: 2, cardsDue: 1, quizzes: 1, openMistakes: 1 });
    expect(before.links[0].map((l: any) => [l.name, l.url])).toEqual([['Multisim 14.2', 'https://www.ni.com/multisim'], ['Heart video', 'https://youtu.be/heart']]);
    expect(phone.sent).toEqual([]);

    // Closed and opened again, still offline.
    await openApp();
    expect(shape(await everything())).toEqual(shape(before));
    expect((await api.library.note(made.note.id)).body).toBe('Four of them: mitral…');

    phone.connect(true);
    const synced = vi.fn();
    phone.on('zanora:synced', synced);
    await upload();
    expect(unfinished()).toBe(0);
    expect(synced).toHaveBeenCalled();
    const after = await everything();
    expect(shape(after)).toEqual(shape(before));
    expect(JSON.stringify(after)).not.toContain('pending-');
    // What a screen still holds from before goes on working.
    expect((await api.library.note(made.note.id)).title).toBe('Heart valves');
    await api.planner.updateItem(made.task.id, { done: false });
    expect((await server(`/planner?from=${soon(1)}&to=${soon(1)}`)).items.find((i: any) => i.title === 'Read chapter 2').done).toBeUndefined();
    // Offline again: the new answers were read, so all of it is still there.
    phone.connect(false);
    await openApp();
    expect(shape(await everything()).notes).toEqual(shape(after).notes);
    expect((await everything()).details).toEqual(after.details);
  });

  it('ticks off an exam without the internet, in the planner and on the course', async () => {
    const exam = await server(`/courses/${anatomy}/assessments`, { method: 'POST', body: { title: 'Final', type: 'final', date: soon(5) } });
    await everything();
    phone.connect(false);
    await api.planner.setAssessmentDone(exam.id, true);
    const before = await everything();
    expect(before.due.find((a: any) => a.id === exam.id).done).toBe(true);
    expect(before.details[0].assessments).toMatchObject([{ id: exam.id, done: true }]);
    phone.connect(true);
    await upload();
    expect(shape(await everything())).toEqual(shape(before));
    expect((await server(`/courses/${anatomy}`)).assessments[0].done).toBe(true);
  });

  it('reads, unreads and removes notifications without the internet, and the bell keeps count', async () => {
    // Only the four below: at some hours a reminder for the next planned session would come on top of them.
    await server('/notifications/preferences', { method: 'PUT', body: { studyLead: null } });
    const su = new pg.Client({ connectionString: inject('superUrl') });
    await su.connect();
    const made: Record<string, string> = {};
    await su.query('DELETE FROM notification WHERE user_id = $1', [me.id]);
    for (const [title, read] of [['Exam', false], ['Material', true], ['Report', false], ['Session', false]] as const) {
      const { rows } = await su.query(
        `INSERT INTO notification (id, university_id, user_id, kind, title, read_at, push_due) VALUES (gen_random_uuid(), $1, $2, 'course', $3, $4, false) RETURNING id`,
        [me.uni, me.id, title, read ? new Date() : null],
      );
      made[title] = rows[0].id;
    }
    await su.end();
    const notices = lib.notifications.notificationsApi(me.uni);
    const shown = async () => ({
      all: ((await notices.list({ limit: 30 })) as any[]).map((n) => `${n.title} ${n.read ? 'read' : 'new'}`).sort(),
      unread: ((await notices.list({ limit: 30, unread: true })) as any[]).map((n) => n.title).sort(),
      bell: (await notices.count()).unread,
    });
    expect(await shown()).toEqual({ all: ['Exam new', 'Material read', 'Report new', 'Session new'], unread: ['Exam', 'Report', 'Session'], bell: 3 });

    phone.connect(false);
    await notices.read(made.Session);
    await notices.read(made.Material, false);
    await notices.remove(made.Report);
    const after = { all: ['Exam new', 'Material new', 'Session read'], unread: ['Exam', 'Material'], bell: 2 };
    expect(await shown()).toEqual(after);
    phone.connect(true);
    await upload();
    expect(await shown()).toEqual(after);
    expect((await server('/notifications/count')).unread).toBe(2);

    phone.connect(false);
    await notices.readAll();
    expect(await shown()).toEqual({ all: ['Exam read', 'Material read', 'Session read'], unread: [], bell: 0 });
    phone.connect(true);
    await upload();
    expect((await server('/notifications?limit=30')).every((n: any) => n.read)).toBe(true);
    expect(waiting()).toBe(0);
  });

  it('adds nothing twice when an answer is lost on the way', async () => {
    phone.connect(false);
    await study();
    const before = await everything();
    phone.connect(true);
    // Every second change reaches the server, and its answer never comes back.
    let n = 0;
    phone.rule((method) => (method !== 'GET' && ++n % 2 ? 'lose the answer' : 'through'));
    for (let i = 0; i < 60 && waiting(); i++) await upload();
    phone.rule();
    await upload();
    expect(unfinished() + refused().length).toBe(0);
    expect(shape(await everything())).toEqual(shape(before));
  });

  it('sends nothing for what was made and deleted offline, with what was in it', async () => {
    phone.connect(false);
    const made = await study();
    await api.courses.removeTopic(anatomy, made.lecture.id);
    await api.library.removeNote(made.note.id);
    await api.courses.removeFolder(made.folder.id);
    for (const l of await api.courses.links(anatomy)) await api.courses.removeLink(l.id);
    await api.planner.removeItem(made.task.id);
    const before = await everything();
    expect(before.details[0].topics.map((t: any) => t.title)).toEqual(['Cells']);
    expect(before.due.find((a: any) => a.title === 'Midterm').topicIds).toEqual([]);
    expect(before.notes).toEqual([]);
    phone.connect(true);
    await upload();
    expect(phone.sent.some((s) => s.includes('/library/notes') || s.includes('/topics') && s.includes('/courses/') && !s.includes('/planner') || s.includes('folders') || s.includes('links') || s.includes('DELETE'))).toBe(false);
    expect(shape(await everything())).toEqual(shape(before));
  });

  it('keeps, changes and deletes useful links without the internet', async () => {
    const old = await server(`/courses/${anatomy}/links`, { method: 'POST', body: { name: 'Atlas', url: 'https://atlas.example/' } });
    const gone = await server(`/courses/${anatomy}/links`, { method: 'POST', body: { name: 'Old video', url: 'https://youtu.be/old' } });
    await everything();
    phone.connect(false);
    await api.courses.updateLink(old.id, { name: 'Atlas of bones', url: 'https://atlas.example/bones' });
    await api.courses.removeLink(gone.id);
    await api.courses.addLink(anatomy, { name: 'Group', url: 'https://t.me/anatomy' });
    // What the server would refuse is said at once.
    for (const url of ['javascript:alert(1)', 'www.ni.com', '']) await expect(api.courses.addLink(anatomy, { name: 'Odd', url })).rejects.toMatchObject({ status: 400 });
    const now = [['Atlas of bones', 'https://atlas.example/bones'], ['Group', 'https://t.me/anatomy']];
    const shown = async () => ((await api.courses.links(anatomy)) as any[]).map((l) => [l.name, l.url]);
    expect(await shown()).toEqual(now);
    await openApp();
    expect(await shown()).toEqual(now);
    phone.connect(true);
    await upload();
    expect(await shown()).toEqual(now);
    expect(((await server(`/courses/${anatomy}/links`)) as any[]).map((l) => [l.name, l.url])).toEqual(now);
  });

  it('finds the web address in what was pasted, and knows a video from a download', () => {
    const { webAddress, linkKind, siteOf } = lib.courses;
    const same = ['https://www.youtube.com/watch?v=abc&t=10s', 'http://ni.com', 'https://example.com/ڤیدیۆ', 'HTTPS://A.example/x'];
    for (const url of same) expect(webAddress(`  ${url} `)).toBe(url);
    expect(webAddress('Watch this: https://youtu.be/abc?si=1 now')).toBe('https://youtu.be/abc?si=1');
    expect(webAddress('www.ni.com/multisim')).toBe('https://www.ni.com/multisim');
    expect(webAddress('ni.com:8080/x')).toBe('https://ni.com:8080/x');
    for (const none of ['', 'multisim', 'multisim 14.2', '14.2', 'javascript:alert(1)', 'mailto:a@b.example', 'a@b.example', 'intent://x', 'https://', `https://a.example/${'x'.repeat(2000)}`]) expect(webAddress(none), none.slice(0, 30)).toBeNull();
    const kinds = {
      'https://m.youtube.com/watch?v=a': 'youtube', 'https://youtu.be/a': 'youtube', 'https://notyoutube.com/a': 'site', 'https://vimeo.com/1': 'video',
      'https://a.example/setup.EXE?v=1': 'download', 'https://drive.google.com/file/d/1': 'download', 'https://docs.google.com/document/d/1': 'document',
      'https://a.example/notes.pdf': 'document', 'https://t.me/group': 'chat', 'https://chat.whatsapp.com/x': 'chat', 'https://www.ni.com/': 'site', 'not a link': 'site',
    };
    expect(Object.fromEntries(Object.keys(kinds).map((u) => [u, linkKind(u)]))).toEqual(kinds);
    expect(siteOf('https://www.ni.com/x')).toBe('ni.com');
  });

  it('changes and deletes what was on the server already', async () => {
    const note = await server('/library/notes', { method: 'POST', body: { title: 'Old', body: 'one' } });
    const exam = await server(`/courses/${anatomy}/assessments`, { method: 'POST', body: { title: 'Final', type: 'final', date: soon(5) } });
    const cells = (await server(`/courses/${anatomy}`)).topics[0].id;
    await everything();
    await api.library.note(note.id);
    phone.connect(false);
    await api.library.updateNote(note.id, { title: 'Old', body: 'one two', courseId: null });
    await api.library.updateNote(note.id, { title: 'New', body: 'one two three', courseId: null });
    // Two savings of one note, one after the other, are one change.
    expect(waiting()).toBe(1);
    await api.planner.updateTopic(cells, 'studied');
    await api.courses.removeAssessment(anatomy, exam.id);
    const before = await everything();
    expect(before.details[0].topics[0].status).toBe('studied');
    expect(before.due).toEqual([]);
    phone.connect(true);
    await upload();
    expect(shape(await everything())).toEqual(shape(before));
    expect((await server(`/library/notes/${note.id}`)).body).toBe('one two three');
  });

  it('keeps what was written when what it points at is gone, and says what could not be saved', async () => {
    const old = await server('/library/notes', { method: 'POST', body: { title: 'Kept', body: 'before' } });
    const gone = (await server('/planner/courses', { method: 'POST', body: { title: 'Gone', difficulty: 3 } })).id;
    await everything();
    await api.library.note(old.id);
    phone.connect(false);
    await api.library.addNote({ title: 'About it', body: 'text', courseId: gone });
    await api.library.updateNote(old.id, { title: 'Kept', body: 'written offline', courseId: null });
    await api.planner.addAssessment({ courseId: gone, title: 'Its exam', type: 'final', date: soon(4), time: null, topicIds: [], weightPercent: null });
    await api.library.addCard({ front: 'After', back: 'all that' });
    // On another device meanwhile.
    await server(`/planner/courses/${gone}`, { method: 'DELETE' });
    await server(`/library/notes/${old.id}`, { method: 'DELETE' });
    phone.connect(true);
    await upload();
    expect((await server('/library/notes')).map((x: any) => [x.title, x.excerpt, x.courseId]).sort()).toEqual([['About it', 'text', null], ['Kept', 'written offline', null]]);
    expect((await server('/library/cards')).map((c: any) => c.front)).toEqual(['After']);
    const left = refused();
    expect(left.map((c: any) => [c.label, c.refused.status])).toEqual([['Its exam', 404]]);
    // Not shown as if it were saved; and put away, it is gone.
    expect(await api.planner.assessments()).toEqual([]);
    await lib.changes.dismissChange(left[0].n);
    expect(refused()).toEqual([]);
  });

  it('refuses a slip at once, as the server would', async () => {
    phone.connect(false);
    await expect(api.library.addNote({ title: '  ', body: 'x' })).rejects.toMatchObject({ status: 400, body: { issues: [{ path: 'title' }] } });
    await expect(api.courses.addSession(anatomy, { kind: 'lab', weekday: 1, start: '12:00', end: '10:00', location: null })).rejects.toMatchObject({ status: 400 });
    expect(waiting()).toBe(0);
  });

  it('needs the internet for what only the server can do', async () => {
    phone.connect(false);
    await expect(api.planner.replan()).rejects.toMatchObject({ offline: true });
    await expect(api.courses.create({ title: 'New', code: null, term: '', difficulty: 3, departmentId: null, color: 'blue' })).rejects.toMatchObject({ offline: true });
    expect(waiting()).toBe(0);
  });

  it('waits its turn while the server is in trouble, and keeps the order', async () => {
    phone.rule((method) => (method === 'POST' ? 503 : 'through'));
    const note = await api.library.addNote({ title: 'First', body: '' });
    expect(note.id).toMatch(/^pending-/);
    await upload();
    expect(waiting()).toBe(1);
    phone.rule();
    // Online, with one waiting: the next goes after it.
    await api.library.updateNote(note.id, { title: 'First', body: 'second' });
    expect(phone.sent).toEqual([]);
    await lib.changes.flushChanges(me.id);
    expect(phone.sent).toEqual([]);
    await upload();
    expect(phone.sent.map((s) => s.split(' ')[0])).toEqual(['POST', 'PATCH']);
    expect((await server('/library/notes')).map((x: any) => x.excerpt)).toEqual(['second']);
  });

  it('puts a photo added offline in the folder and note made offline', async () => {
    phone.connect(false);
    const folder = await api.courses.addFolder(anatomy, 'Photos', 'rose');
    const note = await api.library.addNote({ title: 'With a photo', body: '' });
    const jpeg = new Blob([Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.alloc(500, 7)])], { type: 'image/jpeg' });
    await api.files.send({ kind: 'photo', title: 'Board', filename: 'a.jpg', courseId: anatomy, folderId: folder.id }, jpeg);
    await api.files.send({ kind: 'photo', title: 'Page', filename: 'b.jpg', noteId: note.id }, jpeg);
    expect((await api.files.list({ noteId: note.id })).files.map((f: any) => f.title)).toEqual(['Page']);
    phone.connect(true);
    const { flush } = await web('outbox');
    await flush(me.id, true);
    const real = lib.ids.realId as (id: string) => string;
    expect((await server(`/files?courseId=${anatomy}`)).files.map((f: any) => [f.title, f.folderId])).toEqual([['Board', real(folder.id)]]);
    expect((await server(`/files?noteId=${real(note.id)}`)).files.map((f: any) => f.title)).toEqual(['Page']);
  });

  it('keeps a session ticked offline although the plan was rebuilt meanwhile', async () => {
    await server(`/courses/${anatomy}/assessments`, { method: 'POST', body: { title: 'Final', type: 'final', date: soon(6) } });
    const { plan } = await everything();
    const session = plan.items.find((i: any) => i.source === 'auto' && !i.done);
    expect(session).toBeDefined();
    phone.connect(false);
    const shown = await api.planner.updateItem(session.id, { done: true });
    expect(shown.items.find((i: any) => i.id === session.id)?.done ?? true).toBe(true);
    // Another exam, on another device: every session not done yet is planned again, under a new id.
    await server(`/courses/${anatomy}/assessments`, { method: 'POST', body: { title: 'Sooner', type: 'quiz', date: soon(3) } });
    await server('/planner/replan', { method: 'POST' });
    phone.connect(true);
    await upload();
    expect(refused()).toEqual([]);
    const now = await server(`/planner?from=${soon(-1)}&to=${soon(8)}`);
    expect(now.items.filter((i: any) => i.done)).toHaveLength(1);
  });

  it('forgets everything on sign-out', async () => {
    phone.connect(false);
    await api.library.addNote({ title: 'Mine', body: '' });
    await lib.changes.forgetChanges();
    expect(waiting()).toBe(0);
    expect(localStorage.getItem('zanora-ids')).toBeNull();
  });
});

'use client';

// Changes made without the internet (a task, an exam, a class, a tick, a note…) wait on this device, in IndexedDB, and are
// sent in the same order once the server can be reached: when the app opens, when the connection comes back, and every minute
// while any wait (components/offline.tsx asks). Until then every screen shows them as if they were saved: lib/auth.ts hands
// each request that changes something to save(), and each answer to view(), which puts the waiting changes in.
// lib/changes-view.ts knows which requests may wait, and what they look like meanwhile.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  isCreate, isRemoval, isShown, labelOf, likeIt, listOf, localNow, loosened, plainAnswer, planOf, problemIn, readsAfter, rowFor, sameSession, show, waitable,
  widePlan, without, type Body, type Change, type Kind, type Row,
} from './changes-view';
import type { CourseDetail, CourseLink, CourseSummary, Folder } from './courses';
import type { Storage } from './files';
import type { Card, LibrarySummary, NoteListItem } from './library';
import { isOffline, isOfflineError, offlineError, SAVED_HEADER } from './network';
import { remapWaiting, savedUser } from './offline-store';
import { forgetIds, isPendingId, newPendingId, pendingIn, realIds, rememberId, takenIds } from './pending-ids';
import type { Plan } from './planner';

type Init = { method?: string; universityId?: string; body?: string };
type Send = (path: string, init: Init) => Promise<Response>;
let send: Send = () => Promise.reject(offlineError());
let base = '';
/** Given by lib/auth.ts: how a request is sent, and where the server is. */
export function connectChanges(how: Send, server: string) {
  send = how;
  base = server;
}

// ---- The queue on this device -----------------------------------------------------------------

const DB = 'zanora-changes';
const STORE = 'changes';

function db(): Promise<IDBDatabase> {
  return new Promise((done, failed) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'n', autoIncrement: true });
    open.onerror = () => failed(open.error);
    open.onsuccess = () => done(open.result);
  });
}
/** Runs work in one transaction: what it reads cannot change before it writes. */
async function inStore<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore, give: (value: T) => void) => void): Promise<T | undefined> {
  const d = await db();
  return new Promise((done, failed) => {
    let out: T | undefined;
    const tx = d.transaction(STORE, mode);
    work(tx.objectStore(STORE), (value) => { out = value; });
    tx.oncomplete = () => { d.close(); done(out); };
    tx.onerror = tx.onabort = () => { d.close(); failed(tx.error); };
  });
}

let list: Change[] = [];
let loaded: Promise<void> | null = null;
let sending = false;
let version = 0;
const listeners = new Set<() => void>();
const changed = () => {
  version++;
  listeners.forEach((l) => l());
};
/** Other tabs of the app read the queue again when this one changes it. */
const channel = typeof BroadcastChannel === 'undefined' || typeof window === 'undefined' ? null : new BroadcastChannel(DB);
if (channel) {
  channel.onmessage = (e: MessageEvent) => {
    if (e.data !== 'synced') return void reload();
    // The other tab read newer answers than this one did.
    if (navigator.serviceWorker?.controller) recent.clear();
    reads.clear();
    allOld = clock();
    tellSynced(false);
  };
}

async function reload(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    list = (await inStore<Change[]>('readonly', (s, give) => { const r = s.getAll() as IDBRequest<Change[]>; r.onsuccess = () => give(r.result); })) ?? [];
  } catch { /* No storage here: nothing can wait. */ }
  changed();
}
/** Reads the queue from this device (once). */
export const loadChanges = () => (loaded ??= reload());
async function write(work: (s: IDBObjectStore) => void): Promise<void> {
  await inStore('readwrite', work);
  await reload();
  channel?.postMessage('changed');
}
const edit = (n: number, change: Partial<Change>) => write((s) => {
  const get = s.get(n) as IDBRequest<Change | undefined>;
  get.onsuccess = () => { if (get.result) s.put({ ...get.result, ...change }); };
});
const remove = (...ns: number[]) => write((s) => ns.forEach((n) => s.delete(n)));

const of = (user: string, uni?: string) => list.filter((c) => c.userId === user && (!uni || c.universityId === uni));
/** The person's changes the server does not have yet. */
export const waitingChanges = (user: string) => of(user).filter((c) => !c.sent && !c.refused);
/** With the ones it has, but whose new answers this device has not read yet. */
export const unfinishedChanges = (user: string) => of(user).filter((c) => !c.refused);

/** How many changes wait, whether they are being sent, and those the server refused. Re-renders when that changes. */
export function useChanges(user: string): { waiting: number; sending: boolean; refused: Change[] } {
  useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l); }, () => version, () => 0);
  return { waiting: waitingChanges(user).length, sending, refused: of(user).filter((c) => c.refused) };
}

/** Puts away the note that the server refused a change. */
export const dismissChange = (n: number) => remove(n);

const addedListeners = new Set<() => void>();
/** Calls fn each time a change starts waiting. Returns a function that stops it. */
export function onChangeAdded(fn: () => void) {
  addedListeners.add(fn);
  return () => void addedListeners.delete(fn);
}

/** On sign-out: every change still waiting, and the ids given to what was made offline. */
export async function forgetChanges(): Promise<void> {
  recent.clear();
  forgetIds();
  if (typeof indexedDB !== 'undefined') await write((s) => s.clear()).catch(() => {});
}

// ---- The answers this device saved ------------------------------------------------------------

const DATA = 'zanora-data-v1';
/** The last answers of this visit, as the server gave them: used where the browser runs no service worker to keep them. */
const recent = new Map<string, { data: unknown; at: number }>();
let recentOf: string | null = null;
let turn = 0;
/** Keeps an answer of this visit. Those of someone signed in here before are never shown to the next person. */
function note(user: string, uni: string, path: string, data: unknown, sent = clock()) {
  if (recentOf !== user) {
    recent.clear();
    reads.clear();
  }
  recentOf = user;
  const name = nameOf(uni, path);
  // An answer that was asked for earlier, and came later, is the older one.
  if ((reads.get(name)?.sent ?? 0) > sent) return;
  reads.set(name, { sent, got: clock() });
  recent.set(name, { data, at: Number.MAX_SAFE_INTEGER / 2 + ++turn });
}

/** The name the service worker (public/sw.js) keeps an answer under. */
function nameOf(uni: string, path: string): string {
  const url = new URL(base + path, window.location.origin);
  url.searchParams.set('__uni', uni);
  return url.href;
}
/** An answer this device saved, and when (only for telling which of two is newer). */
async function savedRow(uni: string, path: string): Promise<{ data: unknown; at: number } | undefined> {
  const name = nameOf(uni, path);
  const now = recentOf === savedUser()?.id ? recent.get(name) : undefined;
  if (now) return now;
  try {
    const r = await (await caches.open(DATA)).match(name, { ignoreVary: true });
    return r && { data: await r.json(), at: Date.parse(r.headers.get('date') ?? '') || 0 };
  } catch {
    return undefined;
  }
}
const savedAt = async (uni: string, path: string) => (await savedRow(uni, path))?.data;
/** Every saved answer whose address (without its question) fits, newest first (at most 60). */
async function savedLike(uni: string, re: RegExp): Promise<{ path: string; data: unknown }[]> {
  const root = new URL(base || '/', window.location.origin);
  const start = root.pathname.replace(/\/$/, '');
  const names = new Set<string>(recent.keys());
  try {
    for (const r of await (await caches.open(DATA)).keys()) names.add(r.url);
  } catch { /* None kept there. */ }
  const paths = [...names].flatMap((name) => {
    const url = new URL(name);
    if (url.origin !== root.origin || !url.pathname.startsWith(`${start}/`) || url.searchParams.get('__uni') !== uni) return [];
    const path = url.pathname.slice(start.length);
    if (!re.test(path)) return [];
    url.searchParams.delete('__uni');
    return [path + url.search];
  }).slice(-60);
  const all = await Promise.all(paths.map(async (path) => ({ path, ...((await savedRow(uni, path)) ?? { data: undefined, at: 0 }) })));
  return all.filter((x) => x.data !== undefined && x.data !== null).sort((a, b) => b.at - a.at);
}

/** A saved answer brought up to today: the plan of other days, the cards that have come due since. */
async function savedNow(uni: string, path: string): Promise<unknown> {
  const [at, query] = path.split('?');
  const now = new Date();
  if (at === '/planner') {
    const q = new URLSearchParams(query);
    const plans = (await savedLike(uni, /^\/planner$/)).map((x) => x.data as Plan);
    return planOf(plans, q.get('from'), q.get('to'), now);
  }
  if (at !== '/library/cards' && at !== '/library') return savedAt(uni, path);
  const { today } = localNow(undefined, now);
  const summary = at === '/library' ? savedAt(uni, path) : undefined;
  const cards = ((await savedAt(uni, '/library/cards')) as Card[] | undefined)?.map((c) => ({ ...c, due: c.dueDate <= today }));
  if (at === '/library/cards') return cards ? (query?.includes('due=true') ? cards.filter((c) => c.due) : cards) : savedAt(uni, path);
  const s = (await summary) as LibrarySummary | undefined;
  return s && cards && cards.length === s.cards ? { ...s, today, cardsDue: cards.filter((c) => c.due).length } : s;
}

/** A change with the server's ids put in, as far as they are known. */
const real = (c: Change): Change => {
  const s = JSON.stringify(c);
  const t = realIds(s);
  return s === t ? c : { ...(JSON.parse(t) as Change), creates: c.creates };
};
/** A saved answer with the person's changes in it. */
const look = (user: string, uni: string) => async function at(path: string): Promise<unknown> {
  return show(path, await savedNow(uni, path), of(user, uni).filter((c) => !c.refused).map(real), at);
};

/**
 * What a screen gets for a reading request: the server's answer, or the one this device saved (`saved`), with the waiting
 * changes in it. Undefined when there is nothing to show.
 */
export async function view(path: string, uni: string, data: unknown, saved: boolean, sent?: number): Promise<unknown> {
  const user = savedUser()?.id;
  if (user && data !== undefined && !saved && (isShown(path) || ALSO.test(path))) note(user, uni, path, data, sent);
  if (!isShown(path) || !user) return data;
  await loadChanges();
  // The files on a note made offline: only this device has any (lib/files.ts puts them in).
  if (path.startsWith('/files?') && pendingIn(path)) {
    const other = (await savedLike(uni, /^\/files$/))[0]?.data as { storage?: Storage } | undefined;
    return { files: [], storage: other?.storage ?? { used: 0, limit: 0 } };
  }
  // An answer straight from the server has what it was already sent.
  const cs = of(user, uni).filter((c) => !c.refused && (saved || !c.sent)).map(real);
  return show(path, saved ? (await savedNow(uni, path)) ?? data : data, cs, look(user, uni));
}
/** Whether an answer could be made up for a reading request the server did not answer. */
export const canView = isShown;

// ---- At once, then anew -----------------------------------------------------------------------
// A screen opens with the answer this device has, and the server is asked meanwhile. When it says something else, the screens
// read again (useSynced). After a change, what the change made old is waited for instead, so that nothing jumps back.

const clock = () => performance.now();
/** When each answer of this visit was asked for, and when it came. */
const reads = new Map<string, { sent: number; got: number }>();
/** When a change last made the answers of an address (without its question) old, all of them, and when one was last made. */
const oldOf = new Map<string, number>();
let allOld = 0;
let lastChange = -Infinity;
/** How many changes are on their way. */
let underWay = 0;
/** An answer this new is not asked for again. */
const NEW_MS = 20_000;
/** For this long after a change, whatever was read before it is waited for: the screen it was made on is reading again. */
const SETTLE_MS = 3000;
/** Answers waiting changes do not alter, which are also shown at once. */
const ALSO = /^\/(progress|notifications\/preferences)(\?|$)/;
const groupOf = (path: string) => path.split('?')[0]!;

/** An answer has to be newer than this to be shown at once. */
const oldBefore = (path: string) => Math.max(allOld, oldOf.get(groupOf(path)) ?? 0, clock() - lastChange < SETTLE_MS ? lastChange : 0);

/** Notes what a change makes old, as it is made and again when it is done. */
function makesOld(path: string, kind: Kind | undefined) {
  const now = clock();
  if (/^\/(me|push|tutor)(\/|$)/.test(path)) return;
  if (path.startsWith('/notifications/preferences')) oldOf.set('/notifications/preferences', now);
  // Ticking off or moving a session changes the plan, the study time and what the reminders say, and nothing else.
  else if (kind?.startsWith('item')) ['/planner', '/progress', '/library', '/notifications', '/notifications/count'].forEach((p) => oldOf.set(p, now));
  else if (kind) {
    lastChange = now;
    oldOf.set('/progress', now);
  } else allOld = now;
}
/** Runs a change, noting what it makes old. */
export async function changing<T>(method: string, path: string, run: () => Promise<T>): Promise<T> {
  const kind = waitable(method, path)?.kind;
  makesOld(path, kind);
  underWay++;
  try {
    return await run();
  } finally {
    underWay--;
    makesOld(path, kind);
  }
}

/** What this device has for a reading request, if none of it is too old. */
async function newEnough(uni: string, path: string): Promise<unknown> {
  const limit = oldBefore(path);
  const fits = (p: string) => !limit || (reads.get(nameOf(uni, p))?.sent ?? 0) > limit;
  if (groupOf(path) !== '/planner') return fits(sourceOf(path)) ? savedNow(uni, path) : undefined;
  const now = new Date();
  const q = new URLSearchParams(path.split('?')[1]);
  const make = (all: { data: unknown }[]) => planOf(all.map((x) => x.data as Plan), q.get('from'), q.get('to'), now, true);
  // The likeliest first: reading every plan ever saved takes a phone a while.
  const near = [...new Set([path, '/planner', widePlan(now)])].filter(fits);
  const rows = (await Promise.all(near.map((p) => savedRow(uni, p)))).flatMap((r) => (r?.data ? [r] : [])).sort((a, b) => b.at - a.at);
  return make(rows) ?? make((await savedLike(uni, /^\/planner$/)).filter((x) => fits(x.path)));
}
/** The answer another is made from: the cards that are due come out of all the cards. */
const sourceOf = (path: string) => (groupOf(path) === '/library/cards' ? '/library/cards' : path);
/** Whether two answers say the same. The time of day in a plan does not count. */
const alike = (a: unknown, b: unknown) => JSON.stringify(a, (k, v: unknown) => (k === 'nowMinutes' ? 0 : v)) === JSON.stringify(b, (k, v: unknown) => (k === 'nowMinutes' ? 0 : v));

let telling = 0;
/** Has the screens read again: the server's answer is another one than they show. Several close together count as one. */
function tellNew(wait = 40) {
  window.clearTimeout(telling);
  telling = window.setTimeout(() => (underWay ? tellNew(300) : tellSynced(false)), wait);
}

const asking = new Set<string>();
/** Asks the server for an answer that is already on show. */
async function askAnew(user: string, uni: string, path: string, had: unknown): Promise<void> {
  const from = sourceOf(path);
  const name = nameOf(uni, from);
  if (asking.has(name)) return;
  asking.add(name);
  const sent = clock();
  try {
    const r = await send(from, { universityId: uni });
    // The server is out of reach: what is on show is all there is.
    if (r.headers.has(SAVED_HEADER)) return;
    const data: unknown = await r.json();
    if (savedUser()?.id !== user) return;
    // Something was changed meanwhile, which this answer may not know of: once more, when that has settled.
    if (sent <= oldBefore(from)) return tellNew(SETTLE_MS);
    note(user, uni, from, data, sent);
    if (!alike(had, (await newEnough(uni, path)) ?? data)) tellNew();
  } catch (e) {
    if (statusOf(e) !== 404 && statusOf(e) !== 403) return;
    // It is gone: the screen finds that out for itself.
    recent.delete(name);
    await caches.open(DATA).then((c) => c.delete(name, { ignoreVary: true })).catch(() => false);
    tellNew();
  } finally {
    asking.delete(name);
  }
}

/** What a screen can show at once for a reading request; undefined when it has to wait for the server. */
export async function atOnce(path: string, uni: string): Promise<unknown> {
  const user = savedUser()?.id;
  if (!user || pendingIn(path) || !(isShown(path) || ALSO.test(path))) return undefined;
  await loadChanges();
  const had = await newEnough(uni, path);
  if (had === undefined || had === null) return undefined;
  const read = reads.get(nameOf(uni, sourceOf(path)));
  if (!(read && clock() - read.got < NEW_MS) && navigator.onLine !== false) void askAnew(user, uni, path, had);
  return isShown(path) ? show(path, had, of(user, uni).filter((c) => !c.refused).map(real), look(user, uni)) : had;
}

/** The signed-in person's account as this device has it, while the server is asked. `now` gets the new one, if it is another. */
export async function accountAtOnce(now: (data: unknown) => void): Promise<unknown> {
  const user = savedUser()?.id;
  if (!user) return undefined;
  try {
    const r = await (await caches.open(DATA)).match(nameOf('', '/me'), { ignoreVary: true });
    const had = (await r?.json()) as { user?: { id?: string }; memberships?: unknown[] } | undefined;
    if (had?.user?.id !== user || !had.memberships?.length) return undefined;
    if (navigator.onLine !== false) {
      send('/me', {}).then(async (fresh) => {
        if (fresh.headers.has(SAVED_HEADER)) return;
        const data = (await fresh.json()) as typeof had;
        if (data.user?.id !== user || alike(had, data)) return;
        now(data);
        tellNew();
      }).catch(() => {});
    }
    return had;
  } catch {
    return undefined;
  }
}

// ---- Making a change --------------------------------------------------------------------------

/** The row a change is about, as it is now. */
async function rowNow(user: string, uni: string, kind: Kind, ids: string[]): Promise<Row | undefined> {
  const at = look(user, uni);
  const [id, sub] = ids;
  const inList = async (path: string, want = id) => ((await at(path)) as Row[] | undefined)?.find((x) => x.id === want);
  const inAny = async (re: RegExp, rows: (data: unknown) => Row[]) => {
    for (const { path } of await savedLike(uni, re)) {
      const found = rows((await at(path)) ?? []).find((x) => x.id === id);
      if (found) return found;
    }
    return undefined;
  };
  switch (kind) {
    case 'item': case 'item-': return ((await at(widePlan(new Date()))) as Plan | undefined)?.items.find((x) => x.id === id) as unknown as Row | undefined;
    case 'own-': return inList('/planner/courses');
    case 'due': case 'due-': return inList('/planner/assessments');
    case 'event-': return inList('/planner/fixed-events');
    case 'tick': {
      for (const { path } of await savedLike(uni, /^\/courses\/[^/]+$/)) {
        const d = (await at(path)) as CourseDetail | undefined;
        const t = d?.topics.find((x) => x.id === id);
        if (d && t) return { id: t.id, courseId: d.id, title: t.title, status: t.status };
      }
      for (const c of ((await at('/planner/courses')) as Plan['items'] | undefined) as unknown as { id: string; official?: boolean; topics: Row[] }[] ?? []) {
        const t = c.topics.find((x) => x.id === id);
        if (t) return { ...t, ...(c.official ? { courseId: c.id } : {}) };
      }
      return undefined;
    }
    case 'course': return ((await inList('/courses')) ?? (await inList('/courses?archived=true'))) as (CourseSummary & Row) | undefined;
    case 'topic': case 'topic-': return (((await at(`/courses/${id}`)) as CourseDetail | undefined)?.topics as unknown as Row[] | undefined)?.find((x) => x.id === sub);
    case 'exam': case 'exam-': return (((await at(`/courses/${id}`)) as CourseDetail | undefined)?.assessments as unknown as Row[] | undefined)?.find((x) => x.id === sub);
    case 'link': case 'link-': return inAny(/^\/courses\/[^/]+\/links$/, (d) => d as (CourseLink & Row)[]);
    case 'folder': case 'folder-': return inAny(/^\/courses\/[^/]+\/folders$/, (d) => d as (Folder & Row)[]);
    case 'place': case 'doc': case 'doc-': return inAny(/^\/courses\/[^/]+\/documents$/, (d) => d as Row[]);
    case 'file': case 'file-': return inAny(/^\/files$/, (d) => (d as { files?: Row[] }).files ?? []);
    case 'note': case 'note-': return ((await at(`/library/notes/${id}`)) ?? (await inList('/library/notes'))) as (NoteListItem & Row) | undefined;
    case 'card-': case 'review': return (await inList('/library/cards')) ?? (await inList('/library/cards?due=true'));
    case 'mistake': case 'mistake-': return (await inList('/library/mistakes?resolved=false')) ?? (await inList('/library/mistakes?resolved=true'));
    case 'quiz-': return inList('/library/quizzes');
    case 'read': case 'notice-': return inAny(/^\/notifications$/, (d) => d as Row[]);
    default: return undefined;
  }
}

/** Two of these on the same thing, one right after the other, are sent as one. */
const JOINED: Kind[] = ['item', 'due', 'course', 'exam', 'link', 'folder', 'place', 'doc', 'file', 'note', 'mistake'];

/** Something made offline is deleted before it was sent: nothing is left to send of it. False when the server may have it. */
async function dropUnsent(user: string, id: string): Promise<boolean> {
  const mine = of(user).filter((c) => !c.refused && !c.sent);
  const made = mine.find((c) => c.creates === id);
  if (!made || made.unsure) return false;
  await leaveOut(mine, id, true);
  return true;
}
/** Takes something out of the queue, with every change about it, and out of the changes that point at it. */
async function leaveOut(mine: Change[], id: string, deleted: boolean, keep?: number): Promise<void> {
  const gone = [id];
  const next = new Map<number, Change | null>();
  for (let g = gone.shift(); g; g = gone.shift()) {
    for (const c of mine) {
      if (c.n === keep) continue;
      const now = next.has(c.n) ? next.get(c.n)! : c;
      if (!now) continue;
      const left = c.creates === g ? null : without(now, g, deleted);
      if (left !== now) next.set(c.n, left);
      if (!left && c.creates && c.creates !== g) gone.push(c.creates);
    }
    await remapWaiting(g, null, deleted);
  }
  await write((s) => next.forEach((c, n) => (c ? s.put(c) : s.delete(n))));
}

/** Keeps a change on this device, and answers it as the server would. */
async function keep(user: string, uni: string, req: { method: string; path: string; kind: Kind; ids: string[]; body: Body | null; unsure: boolean }): Promise<unknown> {
  const { method, path, kind, ids, body } = req;
  const problem = problemIn(kind, body);
  if (problem) throw Object.assign(new Error('API 400'), { status: 400, body: { message: 'Invalid request', issues: [problem] } });
  const at = look(user, uni);
  const now = new Date();
  const target = ids.at(-1) && kind !== 'read' ? ids.at(-1)! : ids[0] ?? '';

  if (!(isRemoval(kind) && isPendingId(target) && (await dropUnsent(user, target)))) {
    const creates = isCreate(kind) ? newPendingId() : undefined;
    const was = isCreate(kind) ? undefined : await rowNow(user, uni, kind, ids);
    const tz = kind === 'review' || kind === 'card+' ? ((await at('/planner')) as Plan | undefined)?.settings.timezone : undefined;
    const row = rowFor(kind, ids, body, { id: creates ?? target, was, now: now.toISOString(), today: localNow(tz, now).today });
    const entry: Omit<Change, 'n'> = {
      userId: user, universityId: uni, method, path, kind, body, ...(creates ? { creates } : {}), ...(was ? { was } : {}), ...(row ? { row } : {}),
      label: labelOf(kind, body, row, was), at: now.toISOString(), tries: 0, nextTry: 0, ...(req.unsure ? { unsure: true } : {}),
    };
    if (creates) entry.known = likeIt(entry as Change, await at(listOf(entry as Change)));
    try {
      await write((s) => {
        const all = s.getAll() as IDBRequest<Change[]>;
        all.onsuccess = () => {
          const last = all.result.filter((c) => c.userId === user && !c.refused).at(-1);
          if (last && !last.unsure && !last.sent && !req.unsure && JOINED.includes(kind) && last.path === path && last.method === method && last.universityId === uni) {
            s.put({ ...last, body: { ...last.body, ...body }, row: entry.row, label: entry.label, at: entry.at });
          } else {
            s.add(entry);
          }
        };
      });
    } catch (e) {
      // This device keeps nothing (a private window, or it is full): said as any change without the internet was before.
      throw offlineError(e);
    }
    addedListeners.forEach((l) => l());
    // Ask the browser not to clear this site's storage when the phone is short of space: this is work not saved anywhere else.
    void navigator.storage?.persist?.().catch(() => false);
    if (kind.startsWith('item')) return at('/planner');
    return (plainAnswer(kind, body) ?? { value: row ?? { id: target, ...body } }).value;
  }
  return kind.startsWith('item') ? at('/planner') : plainAnswer(kind, body)?.value;
}

/**
 * A request that changes something. Sent now when the server can be reached; one of the person's own study data waits on this
 * device when it cannot, or when others wait before it, so they reach the server in the order they were made.
 */
export async function save(method: string, path: string, uni: string | undefined, body: string | undefined, now: (path: string, body: string | undefined) => Promise<unknown>): Promise<unknown> {
  const user = savedUser()?.id;
  const may = user && uni && typeof window !== 'undefined' ? waitable(method, path) : null;
  if (user) await loadChanges();
  if (!may || !user || !uni) {
    // It needs the server. When it is about something made offline, that goes first.
    if (user && pendingIn(path + (body ?? ''))) {
      await flushChanges(user, true);
      if (pendingIn(path + (body ?? ''))) throw offlineError();
    }
    return changing(method, realIds(path), () => now(realIds(path), body && realIds(body)));
  }
  const p = realIds(path);
  const b = body && realIds(body);
  const parsed = b ? (JSON.parse(b) as Body) : null;
  const { kind, ids } = waitable(method, p) ?? may;
  const mustWait = isOffline() || navigator.onLine === false || unfinishedChanges(user).length > 0 || !!pendingIn(p + (b ?? ''));
  if (!mustWait) {
    try {
      const out = await changing(method, p, () => now(p, b));
      const at = clock();
      // Every change to a session answers with the plan as it now is.
      if (kind.startsWith('item') && out) note(user, uni, '/planner', out);
      void refreshLater(user, uni, { kind, method, path: p, body: parsed, row: out && typeof out === 'object' && 'id' in out ? (out as Row) : undefined }, ids, at);
      return out;
    } catch (e) {
      // Out of reach, or the server is down: it waits, and is sent again.
      if (!isOfflineError(e) && ![502, 503, 504].includes(statusOf(e) ?? 0)) throw e;
    }
  }
  return keep(user, uni, { method, path: p, kind, ids, body: parsed, unsure: !mustWait });
}

// ---- Sending ----------------------------------------------------------------------------------

/** Said in the page when there are newer answers than the screens show. */
export const SYNCED = 'zanora:synced';
function tellSynced(others = true) {
  window.dispatchEvent(new Event(SYNCED));
  if (others) channel?.postMessage('synced');
}
/** Runs fn each time there are newer answers than the screen shows (waiting changes reached the server, say), for it to read them again. */
export function useSynced(fn: () => void) {
  const latest = useRef(fn);
  useEffect(() => { latest.current = fn; });
  useEffect(() => {
    const l = () => latest.current();
    window.addEventListener(SYNCED, l);
    return () => window.removeEventListener(SYNCED, l);
  }, []);
}

/** Asks the server itself: an answer this device saved will not do. */
async function ask(uni: string, path: string): Promise<unknown> {
  const sent = clock();
  const r = await send(path, { universityId: uni });
  if (r.headers.has(SAVED_HEADER)) throw offlineError();
  const data: unknown = await r.json();
  const user = savedUser()?.id;
  if (user && isShown(path)) note(user, uni, path, data, sent);
  return data;
}
/** Reads answers again, a few at a time. One the server no longer has does not matter. */
async function readAgain(uni: string, paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += 3) {
    await Promise.all(paths.slice(i, i + 3).map((p) => ask(uni, p).catch((e) => { if (statusOf(e) !== 404) throw e; })));
  }
}

const statusOf = (e: unknown) => (e as { status?: number } | null)?.status;

/** After a change saved straight away: the other screens' answers are read again a little later, so offline they have it too. */
let later: { uni: string; paths: Set<string>; timer: number } | null = null;
async function refreshLater(user: string, uni: string, c: Pick<Change, 'kind' | 'method' | 'path' | 'body' | 'row' | 'was'>, ids: string[], at: number) {
  // Which course a link, file or folder is on, when the answer does not say.
  if (!c.row?.courseId && /^(link|folder|place|doc|file)/.test(c.kind)) c.was = await rowNow(user, uni, c.kind, ids).catch(() => undefined);
  if (later && later.uni !== uni) return;
  const paths = later?.paths ?? new Set<string>();
  readsAfter(c, new Date()).forEach((p) => {
    paths.add(p);
    oldOf.set(groupOf(p), at);
  });
  window.clearTimeout(later?.timer);
  const timer = window.setTimeout(() => {
    later = null;
    if (!isOffline() && savedUser()?.id === user) void readAgain(uni, [...paths]).catch(() => {});
  }, 1500);
  later = { uni, paths, timer };
}

/** What the server made of a change it may already have: its id for a new thing, true for a card already answered, else null. */
async function alreadyThere(c: Change): Promise<string | true | null> {
  if (c.kind === 'review') {
    const card = ((await ask(c.universityId, '/library/cards')) as Row[]).find((x) => x.id === c.was?.id);
    return card && c.was && ['ease', 'intervalDays', 'reps', 'lapses'].some((k) => card[k] !== c.was![k]) ? true : null;
  }
  if (!isCreate(c.kind)) return null;
  const taken = takenIds();
  return likeIt(c, await ask(c.universityId, listOf(c))).filter((id) => !c.known?.includes(id) && !taken.has(id)).at(-1) ?? null;
}

/** The server has it: noted, but still shown from here until the new answers are read. */
async function markSent(c: Change, id: string | null) {
  if (c.creates && id) {
    rememberId(c.creates, id);
    await remapWaiting(c.creates, id, false);
  }
  await edit(c.n, { sent: true, unsure: false });
}

/** Sends one change. False: stop here, and go on another time. */
async function sendOne(user: string, first: Change): Promise<boolean> {
  const c = real(first);
  const lost = pendingIn(c.path + JSON.stringify(c.body ?? null));
  if (lost) {
    // It is about something the server never took.
    await leaveOut(of(user).filter((x) => !x.refused && !x.sent), lost, false);
    const left = list.find((x) => x.n === c.n);
    if (left && pendingIn(left.path + JSON.stringify(left.body ?? null)) === lost) await refuse(user, c, 404, null);
    return true;
  }
  if (c.unsure) {
    const there = await alreadyThere(c);
    if (there) {
      await markSent(c, there === true ? null : there);
      return true;
    }
  }
  await edit(c.n, { unsure: true });
  // Joined with another meanwhile: what is sent is what is kept.
  const kept = list.find((x) => x.n === c.n);
  if (!kept) return true;
  const { path, body } = real(kept);
  try {
    const r = await send(path, { method: c.method, universityId: c.universityId, ...(body ? { body: JSON.stringify(body) } : {}) });
    let id: string | null = null;
    if (c.creates) {
      const answer = (await r.json().catch(() => null)) as Row | null;
      // Adding a session answers with the whole plan: the new one is looked for on its day.
      id = c.kind === 'item+' ? ((await alreadyThere(c)) as string | null) : answer?.id ?? null;
    }
    await markSent(c, id);
    return true;
  } catch (e) {
    if (isOfflineError(e)) return false;
    const status = statusOf(e);
    const why = (e as { body?: unknown }).body ?? null;
    // Signed out, or a code is needed first: it waits.
    if (status === 401 || (status === 403 && (why as { code?: string } | null)?.code === 'mfa_required')) {
      await edit(c.n, { unsure: false });
      return false;
    }
    if (status === undefined || status >= 500 || status === 429) {
      const tries = c.tries + 1;
      // The server failing on this very change must not hold up the rest for ever.
      if (status === 500 && tries >= 8) await refuse(user, c, status, why);
      else await edit(c.n, { tries, nextTry: Date.now() + Math.min(30, 2 ** tries) * 60_000, unsure: status !== 429 });
      return false;
    }
    if (status === 404 && isRemoval(c.kind)) {
      // Gone already.
      await markSent(c, null);
      return true;
    }
    const other = status === 404 && c.kind === 'item' ? await sessionNow(c) : null;
    if (other) {
      await edit(c.n, { ...other, unsure: false });
      return true;
    }
    const less = status === 400 || status === 404 ? loosened(c.kind, body) : null;
    if (less) {
      await edit(c.n, { body: less, unsure: false });
      return true;
    }
    if (status === 404 && c.kind === 'note' && body?.title && body.body) {
      // The note was deleted meanwhile (on another device, say): what was written since is kept, as a new one.
      const creates = newPendingId();
      await edit(c.n, { method: 'POST', path: '/library/notes', kind: 'note+', creates, was: undefined, row: { ...c.row, id: creates }, known: [], unsure: false });
      return true;
    }
    await refuse(user, c, status, why);
    return true;
  }
}

/**
 * A session the plan replaced since: the change goes to the one that took its place. One studied without the internet is
 * kept on the day it was studied, as a session of the person's own when the plan has it no more.
 */
async function sessionNow(c: Change): Promise<Partial<Change> | null> {
  const was = c.was;
  if (!was) return null;
  const id = sameSession(was, (await ask(c.universityId, widePlan(new Date()))) as Plan);
  const when = { date: c.body?.date ?? was.date, start: c.body?.start ?? was.start };
  if (id && id !== was.id) return { path: `/planner/items/${id}`, was: { ...was, id }, body: c.body?.done ? { ...c.body, ...when } : c.body };
  if (!c.body?.done || c.creates) return null;
  // Added first; ticked once it has its id.
  const creates = newPendingId();
  const body = { ...when, minutes: c.body.minutes ?? was.minutes, title: was.title, ...(was.courseId ? { courseId: was.courseId } : {}) };
  const { n: _, ...rest } = c;
  const own = { ...was, ...when, id: creates, source: 'student' };
  await write((s) => void s.add({ ...rest, method: 'PATCH', kind: 'item', path: `/planner/items/${creates}`, body: { done: true }, was: own, row: { ...own, done: true }, unsure: false, tries: 0, nextTry: 0 }));
  return { method: 'POST', kind: 'item+', path: '/planner/items', body, creates, row: { ...own, kind: 'student' }, was: undefined, known: [] };
}

/** The server will not take it: the person is told why, and what depended on it goes on without it. */
async function refuse(user: string, c: Change, status: number, body: unknown) {
  await edit(c.n, { refused: { status, body }, unsure: false });
  if (c.creates) await leaveOut(of(user).filter((x) => !x.refused && !x.sent), c.creates, false, c.n);
}

/** Reads the new answers, then lets go of the changes the server has. */
async function finish(user: string): Promise<void> {
  const done = of(user).filter((c) => c.sent);
  if (!done.length) return;
  done.forEach((c) => makesOld(real(c).path, c.kind));
  for (const uni of new Set(done.map((c) => c.universityId))) {
    const paths = new Set(done.filter((c) => c.universityId === uni).flatMap((c) => readsAfter(real(c), new Date())));
    await readAgain(uni, [...paths].filter((p) => !pendingIn(p)));
  }
  await remove(...done.map((c) => c.n));
  tellSynced();
}

let running: Promise<void> | null = null;
/**
 * Sends the person's waiting changes, oldest first. Several calls at once share one run; another tab already sending is left
 * to it. `force`: also those put off because the server was in trouble.
 */
export function flushChanges(user: string, force = false): Promise<void> {
  running ??= (async () => {
    const go = async () => {
      await reload();
      if (!unfinishedChanges(user).length) return;
      sending = true;
      changed();
      for (;;) {
        const next = waitingChanges(user)[0];
        if (!next) {
          await finish(user);
          if (!waitingChanges(user).length) return;
          continue;
        }
        // Signed in as someone else since, or put off: not now.
        if (savedUser()?.id !== user || (!force && next.nextTry > Date.now())) return;
        if (!(await sendOne(user, next))) return;
      }
    };
    try {
      if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request(DB, { ifAvailable: true }, async (lock) => { if (lock) await go(); });
      else await go();
    } catch { /* Tried again later. */ } finally {
      running = null;
      sending = false;
      changed();
    }
  })();
  return running;
}

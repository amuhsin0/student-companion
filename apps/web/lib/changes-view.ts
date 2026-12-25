// What changes made without the internet look like until the server has them. Everything here only works things out, from the
// answers this device saved and the changes waiting (lib/changes.ts keeps and sends them):
// - which requests may wait at all (ROUTES): a person's own study data. Everything else needs the internet.
// - the row each change makes, as the server would answer it (rowFor), and each screen's answer with them put in (show).
// - how to recognise on the server what a lost answer had already saved (sameRow), so nothing is added twice.
import type { CourseAssessment, CourseDetail, CourseLink, CourseSession, CourseSummary, CourseTopic, Folder, TopicStatus } from './courses';
import type { StudyFile, Storage } from './files';
import type { Card, Grade, LibrarySummary, Mistake, Note, NoteListItem, Quiz, QuizListItem } from './library';
import type { AppNotification } from './notifications';
import type { Assessment, Course, FixedEvent, Plan, PlanItem, Result } from './planner';
import type { SearchIndex } from './search';
import type { CourseDocument } from './tutor';

export type Kind =
  | 'item+' | 'item' | 'item-' | 'own+' | 'own-' | 'ownTopic+' | 'tick' | 'due+' | 'due' | 'due-' | 'event+' | 'event-'
  | 'course' | 'topic+' | 'topic' | 'topic-' | 'exam+' | 'exam' | 'exam-' | 'class+' | 'class-'
  | 'link+' | 'link' | 'link-' | 'folder+' | 'folder' | 'folder-' | 'place' | 'doc' | 'doc-' | 'file' | 'file-'
  | 'note+' | 'note' | 'note-' | 'card+' | 'card-' | 'review' | 'mistake+' | 'mistake' | 'mistake-' | 'quiz+' | 'quiz-'
  | 'readAll' | 'read' | 'notice-';
export type Body = Record<string, unknown>;
export type Row = Record<string, unknown> & { id: string };

/** A change kept on this device until the server has it. */
export interface Change {
  /** Its place in the queue: changes are sent in this order. */
  n: number;
  /** Whose it is: only they see it, and it is sent only while they are signed in. */
  userId: string;
  universityId: string;
  method: string;
  path: string;
  kind: Kind;
  body: Body | null;
  /** The id this device gave what it adds, until the server gives its own. */
  creates?: string;
  /** What it changes, before and after, as far as this device knows. */
  was?: Row;
  row?: Row;
  /** Things just like the one it adds that were there already, so they are not taken for it. */
  known?: string[];
  /** What to call it, if the server refuses it. */
  label: string;
  at: string;
  tries: number;
  nextTry: number;
  /** It was sent, and no answer came: the server may have it. */
  unsure?: boolean;
  /** The server has it. It goes once this device has read the new answers. */
  sent?: boolean;
  /** Why the server refused it. */
  refused?: { status: number; body: unknown };
}

// ---- Which requests may wait ------------------------------------------------------------------

const ROUTES: [string, RegExp, Kind][] = [
  ['POST', /^\/planner\/items$/, 'item+'],
  ['PATCH', /^\/planner\/items\/([^/]+)$/, 'item'],
  ['DELETE', /^\/planner\/items\/([^/]+)$/, 'item-'],
  ['POST', /^\/planner\/courses$/, 'own+'],
  ['DELETE', /^\/planner\/courses\/([^/]+)$/, 'own-'],
  ['POST', /^\/planner\/courses\/([^/]+)\/topics$/, 'ownTopic+'],
  ['PATCH', /^\/planner\/topics\/([^/]+)$/, 'tick'],
  ['POST', /^\/planner\/assessments$/, 'due+'],
  ['PATCH', /^\/planner\/assessments\/([^/]+)$/, 'due'],
  ['DELETE', /^\/planner\/assessments\/([^/]+)$/, 'due-'],
  ['POST', /^\/planner\/fixed-events$/, 'event+'],
  ['DELETE', /^\/planner\/fixed-events\/([^/]+)$/, 'event-'],
  ['PATCH', /^\/courses\/([^/]+)$/, 'course'],
  ['POST', /^\/courses\/([^/]+)\/topics$/, 'topic+'],
  ['PATCH', /^\/courses\/([^/]+)\/topics\/([^/]+)$/, 'topic'],
  ['DELETE', /^\/courses\/([^/]+)\/topics\/([^/]+)$/, 'topic-'],
  ['POST', /^\/courses\/([^/]+)\/assessments$/, 'exam+'],
  ['PATCH', /^\/courses\/([^/]+)\/assessments\/([^/]+)$/, 'exam'],
  ['DELETE', /^\/courses\/([^/]+)\/assessments\/([^/]+)$/, 'exam-'],
  ['POST', /^\/courses\/([^/]+)\/sessions$/, 'class+'],
  ['DELETE', /^\/courses\/([^/]+)\/sessions\/([^/]+)$/, 'class-'],
  ['POST', /^\/courses\/([^/]+)\/links$/, 'link+'],
  ['PATCH', /^\/links\/([^/]+)$/, 'link'],
  ['DELETE', /^\/links\/([^/]+)$/, 'link-'],
  ['POST', /^\/courses\/([^/]+)\/folders$/, 'folder+'],
  ['PATCH', /^\/folders\/([^/]+)$/, 'folder'],
  ['DELETE', /^\/folders\/([^/]+)$/, 'folder-'],
  ['PUT', /^\/documents\/([^/]+)\/folder$/, 'place'],
  ['PATCH', /^\/documents\/([^/]+)$/, 'doc'],
  ['DELETE', /^\/documents\/([^/]+)$/, 'doc-'],
  ['PATCH', /^\/files\/([^/]+)$/, 'file'],
  ['DELETE', /^\/files\/([^/]+)$/, 'file-'],
  ['POST', /^\/library\/notes$/, 'note+'],
  ['PATCH', /^\/library\/notes\/([^/]+)$/, 'note'],
  ['DELETE', /^\/library\/notes\/([^/]+)$/, 'note-'],
  ['POST', /^\/library\/cards$/, 'card+'],
  ['DELETE', /^\/library\/cards\/([^/]+)$/, 'card-'],
  ['POST', /^\/library\/cards\/([^/]+)\/review$/, 'review'],
  ['POST', /^\/library\/mistakes$/, 'mistake+'],
  ['PATCH', /^\/library\/mistakes\/([^/]+)$/, 'mistake'],
  ['DELETE', /^\/library\/mistakes\/([^/]+)$/, 'mistake-'],
  ['POST', /^\/library\/quizzes$/, 'quiz+'],
  ['DELETE', /^\/library\/quizzes\/([^/]+)$/, 'quiz-'],
  ['POST', /^\/notifications\/read-all$/, 'readAll'],
  ['POST', /^\/notifications\/([^/]+)\/(read|unread)$/, 'read'],
  ['DELETE', /^\/notifications\/([^/]+)$/, 'notice-'],
];

/** What a request changes, when it is one that can wait for the internet; else null. ids: the ones its address names, in order. */
export function waitable(method: string, path: string): { kind: Kind; ids: string[] } | null {
  for (const [m, re, kind] of ROUTES) {
    const found = m === method ? re.exec(path) : null;
    if (found) return { kind, ids: found.slice(1) };
  }
  return null;
}
const idsOf = (c: Pick<Change, 'method' | 'path'>) => waitable(c.method, c.path)?.ids ?? [];
export const isCreate = (kind: Kind) => kind.endsWith('+');
export const isRemoval = (kind: Kind) => kind.endsWith('-');

// ---- Days -------------------------------------------------------------------------------------

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const two = (n: number) => String(n).padStart(2, '0');
/** Today's date and the minutes since midnight, in a time zone (the device's own when it is not given or not known). */
export function localNow(timeZone: string | undefined, now: Date): { today: string; nowMinutes: number } {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', numberingSystem: 'latn',
    }).formatToParts(now).map((x) => [x.type, x.value]));
    return { today: `${p.year}-${p.month}-${p.day}`, nowMinutes: Number(p.hour) * 60 + Number(p.minute) };
  } catch {
    return { today: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`, nowMinutes: now.getHours() * 60 + now.getMinutes() };
  }
}

/**
 * The stretch of the plan kept for offline: from last week's Monday, seven weeks. Any day or week in it is then shown from
 * the one answer. It changes once a week, so it is not kept over and over.
 */
export function widePlan(now: Date): string {
  const { today } = localNow(undefined, now);
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  return `/planner?from=${addDays(monday, -7)}&to=${addDays(monday, 41)}`;
}

/**
 * The plan for some days out of the plans this device saved (newest first): each day from the newest one that has it.
 * "Today" and the time are worked out afresh, as the plan may have been saved days ago. `whole`: nothing unless they have every day.
 */
export function planOf(saved: Plan[], from: string | null, to: string | null, now: Date, whole = false): Plan | undefined {
  const head = saved[0];
  if (!head) return undefined;
  const { today, nowMinutes } = localNow(head.settings.timezone, now);
  const a = from ?? today;
  const b = to ?? addDays(today, 6);
  const items: PlanItem[] = [];
  for (let d = a, i = 0; d <= b && i < 400; d = addDays(d, 1), i++) {
    const has = saved.find((p) => p.from <= d && d <= p.to);
    if (has) items.push(...has.items.filter((x) => x.date === d));
    else if (whole) return undefined;
  }
  return { ...head, today, nowMinutes, from: a, to: b, items };
}

// ---- The row a change makes -------------------------------------------------------------------

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const orNull = <T,>(v: T | undefined | null | '') => (v === undefined || v === '' ? null : (v as T | null));

/**
 * Spaced repetition as the server does it (apps/api/src/library/srs.ts), so a card answered offline gets its next day at once.
 * The server works it out again when it gets the answer.
 */
export function graded(card: Pick<Card, 'ease' | 'intervalDays' | 'reps' | 'lapses'>, grade: Grade, today: string) {
  const q = { again: 1, hard: 3, good: 4, easy: 5 }[grade];
  let { ease, reps, lapses } = card;
  let days = 1;
  if (grade === 'again') {
    ease -= 0.2;
    reps = 0;
    lapses += 1;
  } else {
    ease += 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
    if (reps === 0) days = grade === 'easy' ? 4 : 1;
    else if (reps === 1) days = grade === 'hard' ? 3 : grade === 'easy' ? 8 : 6;
    else {
      const base = Math.max(1, card.intervalDays);
      days = grade === 'hard' ? base * 1.2 : grade === 'easy' ? base * card.ease * 1.3 : base * card.ease;
    }
    reps += 1;
  }
  ease = Math.round(Math.max(1.3, ease) * 100) / 100;
  days = Math.min(365, Math.max(1, Math.round(days)));
  const dueDate = addDays(today, days);
  return { ease, intervalDays: days, reps, lapses, dueDate, due: dueDate <= today };
}

/** What a session becomes: one the planner made stays where the person moves it. */
const itemChange = (was: Partial<PlanItem>, b: Body): Partial<PlanItem> => ({
  ...(b as Partial<PlanItem>),
  locked: (b.locked as boolean | undefined) ?? ((b.date !== undefined || b.start !== undefined || b.minutes !== undefined) && was.source === 'auto' ? true : was.locked),
});

/** The row as the server would answer it. `id`: of what is added, or changed. */
export function rowFor(kind: Kind, ids: string[], body: Body | null, at: { id: string; was?: Row; now: string; today: string }): Row | undefined {
  const b = body ?? {};
  const { id, was } = at;
  const labels = { courseId: orNull(b.courseId), topicId: orNull(b.topicId) };
  switch (kind) {
    case 'item+': return { id, date: b.date, start: b.start, minutes: b.minutes, title: text(b.title), kind: 'student', source: 'student', ...(b.courseId ? { courseId: b.courseId } : {}) };
    case 'item': return was && { ...was, ...itemChange(was as Partial<PlanItem>, b) };
    case 'own+': return { id, title: text(b.title), difficulty: b.difficulty ?? 3, official: false, topics: [] };
    case 'ownTopic+': return { id, courseId: ids[0], title: text(b.title), status: b.status ?? 'new' };
    case 'due+': return { id, courseId: b.courseId, title: text(b.title), type: b.type, date: b.date, time: orNull(b.time), topicIds: b.topicIds ?? [], done: b.done ?? false, weightPercent: orNull(b.weightPercent), rating: null, mark: null, markOf: null };
    case 'event+': return { id, title: text(b.title), kind: b.kind, weekday: orNull(b.weekday), date: orNull(b.date), start: orNull(b.start), end: orNull(b.end), travelMinutes: b.travelMinutes ?? 0 };
    case 'topic+': return { id, title: text(b.title), position: b.position ?? 0, kind: b.kind ?? 'topic', parentId: b.kind === 'lecture' ? null : orNull(b.parentId) };
    case 'exam+': return { id, title: text(b.title), type: b.type, date: b.date, time: orNull(b.time), weightPercent: orNull(b.weightPercent), topicIds: b.topicIds ?? [], done: false, rating: null, mark: null, markOf: null };
    case 'class+': return { id, kind: b.kind ?? 'lecture', weekday: b.weekday, start: b.start, end: b.end, location: orNull(text(b.location)) };
    case 'link+': return { id, courseId: ids[0], name: text(b.name), url: text(b.url), createdAt: at.now };
    case 'folder+': return { id, courseId: ids[0], name: text(b.name), color: orNull(b.color), position: 0, count: 0 };
    case 'note+': return { id, title: text(b.title), body: b.body ?? '', courseId: labels.courseId, createdAt: at.now, updatedAt: at.now };
    case 'note': return { ...was, ...b, id, ...(b.title !== undefined ? { title: text(b.title) } : {}), updatedAt: at.now };
    case 'card+': return { id, front: text(b.front), back: text(b.back), ...labels, ease: 2.5, intervalDays: 0, reps: 0, lapses: 0, dueDate: at.today, due: true, lastReviewedAt: null };
    case 'review': return was && { ...was, ...graded(was as unknown as Card, b.grade as Grade, at.today), lastReviewedAt: at.now };
    case 'mistake+': return { id, source: 'manual', ...labels, question: text(b.question), wrongAnswer: orNull(text(b.wrongAnswer)), rightAnswer: text(b.rightAnswer), note: orNull(text(b.note)), resolved: false, resolvedAt: null, createdAt: at.now };
    case 'mistake': return was && { ...was, ...b, ...(b.resolved !== undefined ? { resolvedAt: b.resolved ? at.now : null } : {}) };
    case 'quiz+': return { id, title: text(b.title), ...labels, questions: ((b.questions ?? []) as Quiz['questions']).map((q) => ({ ...q, explanation: orNull(q.explanation) })) };
    case 'read': return { ...was, id, read: ids[1] === 'read' };
    case 'readAll': return undefined;
    default: return isRemoval(kind) ? undefined : { ...was, ...b, id };
  }
}

/** The answer a screen gets for a change that waits, when it is not the row itself (a plan is worked out apart). */
export function plainAnswer(kind: Kind, body: Body | null): { value: unknown } | null {
  if (kind === 'link-' || kind === 'folder-' || kind === 'file-') return { value: undefined };
  if (isRemoval(kind)) return { value: { ok: true } };
  if (kind === 'place') return { value: { folderId: body?.folderId ?? null } };
  if (kind === 'readAll') return { value: { updated: 0 } };
  return null;
}

/** What the server would refuse at once, said the way it says it, so a slip is put right while the person is still there. */
export function problemIn(kind: Kind, body: Body | null): { path: string; message: string } | null {
  const b = body ?? {};
  const words = (k: string, max: number, needed = isCreate(kind)) => {
    if (b[k] === undefined) return needed ? { path: k, message: 'Required' } : null;
    const s = text(b[k]);
    return !s ? { path: k, message: 'Required' } : s.length > max ? { path: k, message: `At most ${max} characters` } : null;
  };
  const times = () => (typeof b.start === 'string' && typeof b.end === 'string' && b.start >= b.end ? { path: 'end', message: 'Start must be before end' } : null);
  const date = () => (b.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.date)) ? { path: 'date', message: 'Choose a date' } : null);
  switch (kind) {
    case 'item+': case 'item': case 'due+': case 'due': case 'exam+': case 'exam': return words('title', 160) ?? date();
    case 'event+': case 'class+': return (kind === 'event+' ? words('title', 160) : null) ?? times();
    case 'own+': case 'ownTopic+': case 'topic+': case 'topic': case 'quiz+': return words('title', 160);
    case 'course': return words('title', 160) ?? words('term', 32);
    case 'file': case 'doc': return words('title', 200);
    case 'folder+': case 'folder': return words('name', 80);
    case 'link+': case 'link': return words('name', 80) ?? words('url', 2000) ?? (b.url !== undefined && !/^https?:\/\/\S+$/i.test(text(b.url)) ? { path: 'url', message: 'Enter the address of a web page' } : null);
    case 'note+': case 'note': return words('title', 160) ?? (typeof b.body === 'string' && b.body.length > 200_000 ? { path: 'body', message: 'At most 200000 characters' } : null);
    case 'card+': return words('front', 2000) ?? words('back', 4000);
    case 'mistake+': return words('question', 2000) ?? words('rightAnswer', 2000);
    default: return null;
  }
}

/** A name for it, for "could not be saved". */
export function labelOf(kind: Kind, body: Body | null, row?: Row, was?: Row): string {
  for (const from of [body, row, was]) {
    for (const k of ['title', 'name', 'front', 'question'] as const) {
      const s = text(from?.[k]);
      if (s) return s.length > 60 ? `${s.slice(0, 59)}…` : s;
    }
  }
  return '';
}

/**
 * The same change without what it points at (a course, topic, lecture or folder the server no longer has), so what the person
 * wrote is saved all the same. Null when it points at nothing.
 */
export function loosened(kind: Kind, body: Body | null): Body | null {
  if (!body) return null;
  const out = { ...body };
  let less = false;
  const labelled = ['item+', 'note+', 'note', 'card+', 'mistake+', 'quiz+'].includes(kind);
  for (const k of ['courseId', 'topicId']) {
    if (labelled && out[k]) {
      out[k] = null;
      less = true;
    }
  }
  if (Array.isArray(out.topicIds) && out.topicIds.length) {
    out.topicIds = [];
    less = true;
  }
  if (kind === 'topic+' && out.parentId) {
    out.parentId = null;
    less = true;
  }
  return less ? out : null;
}

/**
 * A waiting change after something made offline went: null when it goes too. `deleted`: the person deleted it (what was in it
 * goes with it, as on the server); otherwise the server refused it, and what pointed at it is kept without it.
 */
export function without(c: Change, gone: string, deleted: boolean): Change | null {
  if (c.path.split('/').includes(gone)) return null;
  const b = c.body;
  if (!b) return c;
  if (b.parentId === gone && deleted) {
    // A lecture goes with the topics in it.
    if (c.kind === 'topic+') return null;
    return { ...c, method: 'DELETE', kind: 'topic-', body: null, row: undefined };
  }
  if (b.courseId === gone && c.kind === 'due+') return null;
  const clear = <T extends Row | Body | null | undefined>(x: T): T => {
    if (!x) return x;
    const out: Record<string, unknown> = { ...x };
    for (const k of ['courseId', 'topicId', 'folderId', 'parentId']) if (out[k] === gone) out[k] = null;
    if (Array.isArray(out.topicIds)) out.topicIds = out.topicIds.filter((x) => x !== gone);
    return out as T;
  };
  return { ...c, body: clear(b), row: clear(c.row) };
}

// ---- Recognising on the server what was added -------------------------------------------------

/** The answer to look in for what a change adds. */
export function listOf(c: Pick<Change, 'kind' | 'method' | 'path' | 'body'>): string {
  const [course] = idsOf(c);
  switch (c.kind) {
    case 'item+': return `/planner?from=${c.body?.date}&to=${c.body?.date}`;
    case 'own+': case 'ownTopic+': return '/planner/courses';
    case 'due+': return '/planner/assessments';
    case 'event+': return '/planner/fixed-events';
    case 'link+': return `/courses/${course}/links`;
    case 'folder+': return `/courses/${course}/folders`;
    case 'note+': return '/library/notes';
    case 'card+': case 'review': return '/library/cards';
    case 'mistake+': return '/library/mistakes?resolved=false';
    case 'quiz+': return '/library/quizzes';
    default: return `/courses/${course}`;
  }
}

const SAME: Partial<Record<Kind, string[]>> = {
  'item+': ['date', 'start', 'minutes', 'title'],
  'own+': ['title'],
  'ownTopic+': ['title'],
  'due+': ['courseId', 'title', 'type', 'date', 'time'],
  'event+': ['title', 'weekday', 'date', 'start', 'end'],
  'topic+': ['title', 'kind', 'parentId'],
  'exam+': ['title', 'type', 'date', 'time'],
  'class+': ['kind', 'weekday', 'start', 'end', 'location'],
  'link+': ['name', 'url'],
  'folder+': ['name'],
  'card+': ['front', 'back'],
  'mistake+': ['question', 'rightAnswer'],
};

/** The ids in that answer of rows just like the one the change adds, oldest first. */
export function likeIt(c: Pick<Change, 'kind' | 'method' | 'path' | 'body' | 'row'>, answer: unknown): string[] {
  const row = c.row;
  if (!row || !answer) return [];
  const [course] = idsOf(c);
  let rows: Row[];
  switch (c.kind) {
    case 'item+': rows = ((answer as Plan).items ?? []).filter((x) => x.source === 'student') as unknown as Row[]; break;
    case 'ownTopic+': rows = ((answer as Course[]).find((x) => x.id === course)?.topics ?? []) as unknown as Row[]; break;
    case 'topic+': rows = (answer as CourseDetail).topics as unknown as Row[]; break;
    case 'exam+': rows = (answer as CourseDetail).assessments as unknown as Row[]; break;
    case 'class+': rows = (answer as CourseDetail).sessions as unknown as Row[]; break;
    default: rows = answer as Row[];
  }
  if (!Array.isArray(rows)) return [];
  const like = (x: Row) => {
    if (c.kind === 'note+') return x.title === row.title && x.excerpt === String(row.body ?? '').slice(0, 200);
    if (c.kind === 'quiz+') return x.title === row.title && x.questions === (row.questions as unknown[]).length;
    return (SAME[c.kind] ?? []).every((k) => (x[k] ?? null) === (row[k] ?? null));
  };
  const found = rows.filter(like).map((x) => x.id);
  // These lists come newest first.
  return c.kind === 'note+' || c.kind === 'mistake+' || c.kind === 'quiz+' ? found.reverse() : found;
}

/**
 * A planned session can get a new id when the plan is rebuilt (after a new exam, say, or overnight). The one that took its
 * place: the same work, not done yet, on the nearest day.
 */
export function sameSession(was: Row, plan: Plan): string | null {
  const w = was as unknown as PlanItem;
  if (w.source !== 'auto') return null;
  const far = (d: string) => Math.abs(Date.parse(d) - Date.parse(w.date));
  const found = plan.items
    .filter((x) => x.source === 'auto' && !x.done && x.title === w.title && x.kind === w.kind && (x.courseId ?? null) === (w.courseId ?? null))
    .sort((a, b) => far(a.date) - far(b.date) || Number(b.start === w.start) - Number(a.start === w.start));
  return found[0]?.id ?? null;
}

/** Changes that make nothing the search looks through different. */
const UNSEARCHED: Kind[] = ['tick', 'review', 'readAll', 'read', 'notice-'];

/** The answers a change makes old: read again once it is saved, so this device has the new ones if the connection goes. */
export function readsAfter(c: Pick<Change, 'kind' | 'method' | 'path' | 'body' | 'row' | 'was'>, now: Date): string[] {
  // Finishing something (`done`) changes no name in it either.
  const searched = !UNSEARCHED.includes(c.kind) && !Object.keys(c.body ?? { x: 1 }).every((k) => k === 'done' || k === 'locked');
  return [...screensAfter(c, now), ...(searched ? ['/search'] : [])];
}

function screensAfter(c: Pick<Change, 'kind' | 'method' | 'path' | 'row' | 'was'>, now: Date): string[] {
  const ids = idsOf(c);
  const plan = widePlan(now);
  const planner = [plan, '/planner/courses', '/planner/assessments', '/planner/fixed-events'];
  const at = (k: string) => (c.row?.[k] ?? c.was?.[k]) as string | null | undefined;
  const course = at('courseId');
  switch (c.kind) {
    case 'item+': case 'item': case 'item-': return [plan];
    case 'own+': case 'own-': case 'ownTopic+': case 'due+': case 'due-': case 'event+': case 'event-': return planner;
    case 'due': return [...planner, ...(course && c.was?.official ? [`/courses/${course}`] : [])];
    case 'tick': return [...(course ? [`/courses/${course}`] : []), plan, '/planner/courses'];
    case 'course': case 'topic+': case 'topic': case 'topic-': case 'exam+': case 'exam': case 'exam-': case 'class+': case 'class-':
      return ['/courses', `/courses/${ids[0]}`, ...planner];
    case 'link+': case 'link': case 'link-': return course ? [`/courses/${course}/links`] : [];
    case 'folder+': case 'folder': case 'folder-': case 'place': case 'doc': case 'doc-':
      return course ? [`/courses/${course}/folders`, `/courses/${course}/documents`, ...(c.kind === 'folder-' ? [`/files?courseId=${course}`] : [])] : [];
    case 'file': case 'file-':
      return course ? [`/files?courseId=${course}`, `/courses/${course}/folders`] : at('noteId') ? [`/files?noteId=${at('noteId')}`] : [];
    case 'note+': case 'note': return ['/library', '/library/notes', ...(at('id') ? [`/library/notes/${at('id')}`] : [])];
    case 'note-': return ['/library', '/library/notes'];
    case 'card+': case 'card-': case 'review': return ['/library', '/library/cards'];
    case 'mistake+': case 'mistake': case 'mistake-': return ['/library', '/library/mistakes?resolved=false', '/library/mistakes?resolved=true'];
    case 'quiz+': return ['/library', '/library/quizzes', ...(at('id') ? [`/library/quizzes/${at('id')}`] : [])];
    case 'quiz-': return ['/library', '/library/quizzes'];
    case 'readAll': case 'read': case 'notice-': return ['/notifications?limit=30', '/notifications/count'];
  }
}

// ---- Each screen's answer with the waiting changes in it --------------------------------------

/** An answer this device saved, with the waiting changes in it; undefined when it has none. */
export type Look = (path: string) => Promise<unknown>;

const SHOWN = [
  /^\/planner$/, /^\/planner\/(courses|assessments|fixed-events)$/, /^\/courses$/, /^\/courses\/[^/]+$/, /^\/courses\/[^/]+\/(links|folders|documents)$/,
  /^\/files$/, /^\/library$/, /^\/library\/(notes|cards|mistakes|quizzes)$/, /^\/library\/(notes|quizzes)\/[^/]+$/, /^\/notifications$/, /^\/notifications\/count$/, /^\/search$/,
];
/** Whether waiting changes can alter this answer. */
export const isShown = (path: string) => {
  const p = path.split('?')[0]!;
  return SHOWN.some((re) => re.test(p));
};

type HasId = { id: string };
const patch = <T extends HasId>(list: T[], id: string | undefined, change: Partial<T>) => list.map((x) => (x.id === id ? { ...x, ...change } : x));
const drop = <T extends HasId>(list: T[], id: string | undefined) => list.filter((x) => x.id !== id);
const add = <T extends HasId>(list: T[], row: unknown, first = false): T[] => {
  const r = row as T | undefined;
  if (!r || list.some((x) => x.id === r.id)) return list;
  return first ? [r, ...list] : [...list, r];
};
const by = (...keys: string[]) => (a: object, b: object) => {
  for (const k of keys) {
    // Nothing (an exam without a time) goes last, as on the server.
    const [x, y] = [a, b].map((o) => { const v = (o as Record<string, unknown>)[k]; return v === null || v === undefined ? '~' : typeof v === 'number' ? String(v).padStart(9, '0') : String(v); }) as [string, string];
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
};
/** The fields a change gives, without the ones left out. */
const given = <T extends object>(b: Body | null, ...keys: string[]) => Object.fromEntries(Object.entries(b ?? {}).filter(([k, v]) => keys.includes(k) && v !== undefined)) as Partial<T>;

/** Finishing an exam or assignment, or saying how it went, as the server keeps it: a result finishes it, and one not finished has none. */
const finished = (b: Body | null): Partial<Result & { done: boolean }> =>
  b?.done === false ? { done: false, rating: null, mark: null, markOf: null } : { ...given<Result>(b, 'rating', 'mark', 'markOf'), ...(b?.done || b?.rating != null || b?.mark != null ? { done: true } : {}) };

function showPlan(plan: Plan, cs: Change[]): Plan {
  const inside = (d: string) => d >= plan.from && d <= plan.to;
  let items = plan.items;
  for (const c of cs) {
    const [id] = idsOf(c);
    if (c.kind === 'item+') {
      if (inside(String(c.row?.date))) items = add(items, c.row);
    } else if (c.kind === 'item') {
      const it = items.find((x) => x.id === id);
      const next = it ? { ...it, ...itemChange(it, c.body ?? {}) } : (c.row as unknown as PlanItem | undefined);
      items = drop(items, id);
      if (next && inside(next.date)) items = [...items, next];
    } else if (c.kind === 'item-') {
      items = drop(items, id);
    } else if (c.kind === 'own-') {
      items = items.filter((x) => x.courseId !== id || x.source === 'student' || x.done).map((x) => (x.courseId === id && x.source === 'student' ? { ...x, courseId: undefined } : x));
    }
  }
  return items === plan.items ? plan : { ...plan, items: [...items].sort(by('date', 'start')) };
}

const RANK: Record<TopicStatus, number> = { new: 0, studied: 1, mastered: 2 };
/** Ticks a topic as the server does: a lecture ticks what is in it, and is itself as far along as the least-studied part. */
function ticked(topics: CourseTopic[], id: string | undefined, status: TopicStatus): CourseTopic[] {
  const t = topics.find((x) => x.id === id);
  if (!t) return topics;
  let out = patch(topics, id, { status });
  if (t.kind === 'lecture') out = out.map((x) => (x.parentId === id && !(status === 'studied' && x.status === 'mastered') ? { ...x, status } : x));
  const lecture = t.kind === 'lecture' ? t.id : t.parentId;
  const parts = lecture ? out.filter((x) => x.parentId === lecture) : [];
  if (lecture && parts.length) {
    const least = parts.map((x) => x.status ?? 'new').reduce<TopicStatus>((a, b) => (RANK[b] < RANK[a] ? b : a), 'mastered');
    out = patch(out, lecture, { status: least });
  }
  return out;
}

const courseFields = ['title', 'term', 'description', 'difficulty', 'color', 'archived', 'tutorMode', 'departmentId'];
const courseChange = <T extends object>(b: Body | null) => ({ ...given<T>(b, ...courseFields), ...(b && 'code' in b ? { code: text(b.code).toUpperCase() || null } : {}) }) as Partial<T>;

function showDetail(d: CourseDetail, cs: Change[]): CourseDetail {
  let { topics, assessments, sessions } = d;
  let out = d;
  for (const c of cs) {
    const [course, id] = idsOf(c);
    if (c.kind === 'tick') {
      const status = c.body?.status as TopicStatus | undefined;
      if (status && d.studying) topics = ticked(topics, course, status);
      continue;
    }
    // Finished, or not after all: on an official course this is the student's own mark on its exam or assignment.
    if (c.kind === 'due') {
      if (d.studying) assessments = patch(assessments, course, finished(c.body));
      continue;
    }
    if (course !== d.id) continue;
    switch (c.kind) {
      case 'course': out = { ...out, ...courseChange<CourseDetail>(c.body) }; break;
      case 'topic+': {
        const row = c.row as unknown as CourseTopic;
        topics = add(topics, { ...row, position: topics.filter((x) => x.parentId === row.parentId).length, ...(d.studying ? { status: 'new' } : {}) });
        break;
      }
      case 'topic': {
        const now = topics.find((x) => x.id === id);
        if (!now) break;
        const to = c.body?.parentId as string | null | undefined;
        topics = patch(topics, id, { ...given<CourseTopic>(c.body, 'title', 'position', 'parentId'), ...(to !== undefined && to !== now.parentId && c.body?.position === undefined ? { position: topics.filter((x) => x.parentId === to).length } : {}) });
        break;
      }
      case 'topic-': {
        const gone = new Set([id, ...topics.filter((x) => x.parentId === id).map((x) => x.id)]);
        topics = topics.filter((x) => !gone.has(x.id));
        assessments = assessments.map((a) => (a.topicIds.some((x) => gone.has(x)) ? { ...a, topicIds: a.topicIds.filter((x) => !gone.has(x)) } : a));
        break;
      }
      case 'exam+': assessments = add(assessments, c.row && { ...c.row, ...(d.studying ? { done: false } : {}) }); break;
      case 'exam': assessments = patch(assessments, id, given<CourseAssessment>(c.body, 'title', 'type', 'date', 'time', 'weightPercent', 'topicIds')); break;
      case 'exam-': assessments = drop(assessments, id); break;
      case 'class+': sessions = add(sessions, c.row); break;
      case 'class-': sessions = drop(sessions, id); break;
    }
  }
  return {
    ...out,
    topics: topics === d.topics ? topics : [...topics].sort(by('position')),
    assessments: assessments === d.assessments ? assessments : [...assessments].sort(by('date', 'time')),
    sessions: sessions === d.sessions ? sessions : [...sessions].sort(by('weekday', 'start')),
  };
}

/** What is studied on a course, as My Planner names it: a lecture's topics stand in for it ("Lecture 3 · Fourier series"). */
function units(topics: CourseTopic[]): CourseTopic[] {
  const sorted = [...topics].sort(by('position'));
  return sorted.filter((t) => !t.parentId).flatMap((t) => {
    const parts = sorted.filter((x) => x.parentId === t.id);
    return parts.length ? parts.map((p) => ({ ...p, title: `${t.title} · ${p.title}` })) : [t];
  });
}
const COURSE_TOPICS: Kind[] = ['topic+', 'topic', 'topic-'];

async function showStudied(list: Course[], cs: Change[], look: Look): Promise<Course[]> {
  let out = list;
  for (const c of cs) {
    const [id] = idsOf(c);
    if (c.kind === 'own+' && c.row) out = out.some((x) => x.id === c.row!.id) ? out : [...out.filter((x) => !x.official), c.row as unknown as Course, ...out.filter((x) => x.official)];
    else if (c.kind === 'own-') out = drop(out, id);
    else if (c.kind === 'ownTopic+') out = out.map((x) => (x.id === id ? { ...x, topics: add(x.topics, { id: c.row!.id, title: c.row!.title, status: c.row!.status }) } : x));
    else if (c.kind === 'tick') out = out.map((x) => (x.topics.some((t) => t.id === id) ? { ...x, topics: patch(x.topics, id, given(c.body, 'status', 'title')) } : x));
    else if (c.kind === 'course') out = patch(out, id, given<Course>(c.body, 'title', 'difficulty'));
  }
  const edited = new Set(cs.filter((c) => COURSE_TOPICS.includes(c.kind)).map((c) => idsOf(c)[0]));
  const ticks = new Set(cs.filter((c) => c.kind === 'tick').map((c) => idsOf(c)[0]));
  if (!edited.size && !ticks.size) return out;
  return Promise.all(out.map(async (x) => {
    if (!x.official) return x;
    const d = (await look(`/courses/${x.id}`)) as CourseDetail | undefined;
    if (!d || !(edited.has(x.id) || d.topics.some((t) => ticks.has(t.id)))) return x;
    return { ...x, topics: units(d.topics).map((t) => ({ id: t.id, title: t.title, status: t.status ?? 'new' })) };
  }));
}

async function showDue(list: Assessment[], cs: Change[], look: Look): Promise<Assessment[]> {
  let out = list;
  for (const c of cs) {
    const [id, sub] = idsOf(c);
    const change = { ...given<Assessment>(c.body, 'title', 'type', 'date', 'time', 'topicIds', 'weightPercent'), ...finished(c.body) };
    if (c.kind === 'due+') out = add(out, c.row);
    else if (c.kind === 'due') out = patch(out, id, change);
    else if (c.kind === 'due-') out = drop(out, id);
    else if (c.kind === 'own-') out = out.filter((x) => x.courseId !== id);
    else if (c.kind === 'exam') out = patch(out, sub, change);
    else if (c.kind === 'exam-') out = drop(out, sub);
    else if (c.kind === 'exam+' && c.row) {
      const d = (await look(`/courses/${id}`)) as CourseDetail | undefined;
      if (d && !d.studying) continue;
      // An exam that covers a lecture covers the topics in it.
      const covers = (c.row.topicIds as string[]).flatMap((t) => { const parts = d?.topics.filter((x) => x.parentId === t) ?? []; return parts.length ? parts.map((x) => x.id) : [t]; });
      out = add(out, { ...c.row, courseId: id, topicIds: [...new Set(covers)], done: false, official: true });
    }
  }
  return out;
}

async function showFixed(list: FixedEvent[], cs: Change[], look: Look): Promise<FixedEvent[]> {
  let out = list;
  for (const c of cs) {
    const [id, sub] = idsOf(c);
    if (c.kind === 'event+') out = add(out, c.row);
    else if (c.kind === 'event-') out = drop(out, id);
    else if (c.kind === 'class-') out = drop(out, sub);
    else if (c.kind === 'class+' && c.row) {
      const d = (await look(`/courses/${id}`)) as CourseDetail | undefined;
      if (d && !d.studying) continue;
      const s = c.row as unknown as CourseSession;
      out = add(out, { id: s.id, title: `${d?.title ?? ''} ${s.kind}${s.location ? ` · ${s.location}` : ''}`.trim(), kind: 'class', weekday: s.weekday, date: null, start: s.start, end: s.end, travelMinutes: 0, official: true });
    }
  }
  return out;
}

async function showCourses(list: CourseSummary[], archived: boolean, cs: Change[], look: Look): Promise<CourseSummary[]> {
  let out = list;
  const edited = new Set<string>();
  for (const c of cs) {
    const [id] = idsOf(c);
    if (c.kind === 'course') {
      out = patch(out, id, courseChange<CourseSummary>(c.body));
      if (c.body?.archived !== undefined) out = c.body.archived === archived ? add(out, c.row) : drop(out, id);
    } else if (COURSE_TOPICS.includes(c.kind) && id) edited.add(id);
  }
  if (!edited.size) return out;
  return Promise.all(out.map(async (x) => {
    if (!edited.has(x.id)) return x;
    const d = (await look(`/courses/${x.id}`)) as CourseDetail | undefined;
    return d ? { ...x, topics: units(d.topics).length } : x;
  }));
}

function showLinks(list: CourseLink[], course: string, cs: Change[]): CourseLink[] {
  let out = list;
  for (const c of cs) {
    const [id] = idsOf(c);
    if (c.kind === 'link+' && id === course) out = add(out, c.row);
    else if (c.kind === 'link') out = patch(out, id, given<CourseLink>(c.body, 'name', 'url'));
    else if (c.kind === 'link-') out = drop(out, id);
  }
  return out;
}

const FILED: Kind[] = ['place', 'file', 'file-', 'doc-'];
function showFolders(list: Folder[], course: string, cs: Change[]): Folder[] {
  let out = list;
  for (const c of cs) {
    const [id] = idsOf(c);
    if (c.kind === 'folder+' && id === course) out = add(out, { ...c.row, position: out.length });
    else if (c.kind === 'folder') out = patch(out, id, given<Folder>(c.body, 'name', 'color', 'position'));
    else if (c.kind === 'folder-') out = drop(out, id);
    else if (FILED.includes(c.kind)) {
      // A file that goes from one folder to another (or away) is counted there.
      const from = (c.was?.folderId as string | null | undefined) ?? null;
      const to = isRemoval(c.kind) ? null : c.body && 'folderId' in c.body ? (c.body.folderId as string | null) : from;
      if (from !== to) out = out.map((f) => (f.id === from ? { ...f, count: Math.max(0, f.count - 1) } : f.id === to ? { ...f, count: f.count + 1 } : f));
    }
  }
  return out;
}

function showFiled<T extends HasId & { folderId?: string | null }>(list: T[], cs: Change[], kinds: Kind[], gone: Kind): T[] {
  let out = list;
  for (const c of cs) {
    const [id] = idsOf(c);
    if (kinds.includes(c.kind)) out = patch(out, id, given<T>(c.body, 'title', 'folderId', 'aiEnabled'));
    else if (c.kind === gone) out = drop(out, id);
    else if (c.kind === 'folder-') out = out.map((x) => (x.folderId === id ? { ...x, folderId: null } : x));
  }
  return out;
}

function showSummary(s: LibrarySummary, cs: Change[]): LibrarySummary {
  const out = { ...s };
  for (const c of cs) {
    if (c.kind === 'note+') out.notes++;
    else if (c.kind === 'note-') out.notes--;
    else if (c.kind === 'quiz+') out.quizzes++;
    else if (c.kind === 'quiz-') out.quizzes--;
    else if (c.kind === 'card+') { out.cards++; out.cardsDue++; }
    else if (c.kind === 'card-') { out.cards--; if (c.was?.due) out.cardsDue--; }
    else if (c.kind === 'review') { if (c.was?.due && !c.row?.due) out.cardsDue--; }
    else if (c.kind === 'mistake+') out.openMistakes++;
    else if (c.kind === 'mistake-') { if (c.was?.resolved === false) out.openMistakes--; }
    else if (c.kind === 'mistake' && c.body?.resolved !== undefined && c.was && c.was.resolved !== c.body.resolved) out.openMistakes += c.body.resolved ? -1 : 1;
  }
  for (const k of ['cardsDue', 'cards', 'notes', 'quizzes', 'openMistakes'] as const) out[k] = Math.max(0, out[k]);
  return out;
}

function showNotes(list: NoteListItem[], cs: Change[]): NoteListItem[] {
  let out = list;
  for (const c of cs) {
    const [id] = idsOf(c);
    const brief = (n: Partial<Note>) => ({ title: n.title, courseId: n.courseId ?? null, updatedAt: n.updatedAt, ...(n.body !== undefined ? { excerpt: n.body.slice(0, 200) } : {}) }) as Partial<NoteListItem>;
    if (c.kind === 'note+' && c.row) out = add(out, { id: c.row.id, excerpt: '', ...brief(c.row as unknown as Note) }, true);
    else if (c.kind === 'note-') out = drop(out, id);
    else if (c.kind === 'note') {
      const now = out.find((x) => x.id === id);
      // The one changed last comes first.
      if (now) out = [{ ...now, ...brief({ ...now, ...(c.body as Partial<Note>), updatedAt: c.at }) }, ...drop(out, id)];
    }
  }
  return out;
}

function showNote(n: Note | undefined, id: string, cs: Change[]): Note | undefined {
  let out = n;
  for (const c of cs) {
    if (c.kind === 'note+' && c.row?.id === id) out ??= c.row as unknown as Note;
    else if (c.kind === 'note' && idsOf(c)[0] === id) {
      if (out) out = { ...out, ...given<Note>(c.body, 'title', 'body', 'courseId'), updatedAt: c.at };
      // Never opened on this device, and saved from here: the whole of it was sent.
      else if (typeof c.body?.body === 'string') out = c.row as unknown as Note;
    }
  }
  return out;
}

function showCards(list: Card[], due: boolean, cs: Change[]): Card[] {
  let out = list;
  for (const c of cs) {
    const [id] = idsOf(c);
    if (c.kind === 'card+') out = add(out, c.row);
    else if (c.kind === 'card-') out = drop(out, id);
    else if (c.kind === 'review' && c.row) out = patch(out, id, given<Card>(c.row, 'ease', 'intervalDays', 'reps', 'lapses', 'dueDate', 'due'));
  }
  if (out === list) return list;
  return [...(due ? out.filter((x) => x.due) : out)].sort(by('dueDate'));
}

function showMistakes(list: Mistake[], wanted: boolean | null, cs: Change[]): Mistake[] {
  let out = list;
  const fits = (m: Mistake) => wanted === null || m.resolved === wanted;
  for (const c of cs) {
    const [id] = idsOf(c);
    if (c.kind === 'mistake+') out = add(out, c.row, true);
    else if (c.kind === 'mistake-') out = drop(out, id);
    else if (c.kind === 'mistake') out = out.some((x) => x.id === id) ? patch(out, id, given<Mistake>(c.body, 'resolved', 'note')) : add(out, c.row);
  }
  return out === list ? list : out.filter(fits).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function showNotices(list: AppNotification[], q: URLSearchParams, cs: Change[]): AppNotification[] {
  const unreadOnly = q.get('unread') === 'true';
  let out = list;
  for (const c of cs) {
    const [id, how] = idsOf(c);
    if (c.kind === 'readAll') out = out.map((x) => (x.read || x.createdAt > c.at ? x : { ...x, read: true }));
    else if (c.kind === 'read') {
      out = patch(out, id, { read: how === 'read' });
      // Marked as new again: the server's list of new ones does not have it yet.
      if (unreadOnly && how === 'unread' && c.was && !q.has('before')) out = [...add(out, c.row)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    else if (c.kind === 'notice-') out = drop(out, id);
  }
  return unreadOnly && out !== list ? out.filter((x) => !x.read) : out;
}

/** What the search looks through (apps/web/lib/search.ts), with the waiting changes in it. */
function showIndex(ix: SearchIndex, cs: Change[]): SearchIndex {
  const out = { ...ix };
  /** Adds, changes or takes away a row of one of the lists. */
  const put = <K extends keyof SearchIndex>(k: K, how: '+' | '-' | '', id: string | undefined, row: unknown) => {
    const list = out[k] as HasId[];
    out[k] = (how === '+' ? add(list, row, true) : how === '-' ? drop(list, id) : patch(list, id, (row ?? {}) as object)) as SearchIndex[K];
  };
  for (const c of cs) {
    const [a, b] = idsOf(c);
    const how = isCreate(c.kind) ? '+' : isRemoval(c.kind) ? '-' : '';
    switch (c.kind) {
      case 'course': put('courses', '', a, courseChange(c.body)); break;
      case 'topic+': case 'topic': case 'topic-':
        put('topics', how, b, how ? c.row && { ...c.row, courseId: a } : given(c.body, 'title', 'parentId'));
        if (how === '-') out.topics = out.topics.filter((x) => x.parentId !== b);
        break;
      case 'exam+': case 'exam': case 'exam-': put('exams', how, b, how ? c.row && { ...c.row, courseId: a } : given(c.body, 'title', 'type', 'date', 'time')); break;
      case 'class+': case 'class-': put('classes', how, b, c.row && { ...c.row, courseId: a }); break;
      case 'link+': case 'link': case 'link-': put('links', how, a, how ? c.row : given(c.body, 'name', 'url')); break;
      case 'folder+': case 'folder': case 'folder-':
        put('folders', how, a, how ? c.row : given(c.body, 'name', 'color'));
        if (how === '-') {
          out.files = out.files.map((x) => (x.folderId === a ? { ...x, folderId: null } : x));
          out.documents = out.documents.map((x) => (x.folderId === a ? { ...x, folderId: null } : x));
        }
        break;
      case 'doc': case 'doc-': case 'place': put('documents', how, a, given(c.body, 'title', 'folderId')); break;
      case 'file': case 'file-': put('files', how, a, given(c.body, 'title', 'folderId')); break;
      case 'note+': case 'note': case 'note-': put('notes', how, a, how ? c.row : given(c.body, 'title', 'body', 'courseId')); break;
      case 'card+': case 'card-': put('cards', how, a, c.row); break;
      case 'quiz+': case 'quiz-': put('quizzes', how, a, c.row && { ...c.row, questions: ((c.row.questions ?? []) as { prompt: string }[]).map((q) => q.prompt).join('\n') }); break;
      case 'mistake+': case 'mistake': case 'mistake-': put('mistakes', how, a, how ? c.row : given(c.body, 'resolved', 'note')); break;
      case 'own+': case 'own-':
        put('plans', how, a, c.row);
        if (how === '-') {
          out.dues = out.dues.filter((x) => x.courseId !== a);
          out.planTopics = out.planTopics.filter((x) => x.courseId !== a);
        }
        break;
      case 'ownTopic+': put('planTopics', how, a, c.row); break;
      case 'due+': case 'due': case 'due-': put('dues', how, a, how ? c.row : given(c.body, 'title', 'type', 'date', 'time')); break;
      case 'event+': case 'event-': put('events', how, a, c.row); break;
      case 'item+': case 'item': case 'item-': put('sessions', how, a, how ? c.row : given(c.body, 'title', 'date', 'start')); break;
    }
  }
  return out;
}

function showUnread(n: { unread: number }, cs: Change[]): { unread: number } {
  let { unread } = n;
  for (const c of cs) {
    if (c.kind === 'readAll') unread = 0;
    else if (c.kind === 'notice-') unread -= c.was?.read === false ? 1 : 0;
    else if (c.kind === 'read' && c.was && c.was.read !== c.row?.read) unread += c.row?.read ? -1 : 1;
  }
  return { unread: Math.max(0, unread) };
}

/** An answer with the waiting changes in it. `data` is undefined when there is none: a note or quiz made offline still has one. */
export async function show(path: string, data: unknown, cs: Change[], look: Look): Promise<unknown> {
  const [at = '', query] = path.split('?');
  const q = new URLSearchParams(query);
  const part = at.split('/');
  if (at.startsWith('/library/notes/')) return showNote(data as Note | undefined, part[3]!, cs);
  if (at.startsWith('/library/quizzes/')) return data ?? cs.find((c) => c.kind === 'quiz+' && c.row?.id === part[3])?.row;
  if (data === undefined || data === null || !cs.length) return data;
  switch (at) {
    case '/planner': return showPlan(data as Plan, cs);
    case '/planner/courses': return showStudied(data as Course[], cs, look);
    case '/planner/assessments': return showDue(data as Assessment[], cs, look);
    case '/planner/fixed-events': return showFixed(data as FixedEvent[], cs, look);
    case '/courses': return showCourses(data as CourseSummary[], q.get('archived') === 'true', cs, look);
    case '/files': { const f = data as { files: StudyFile[]; storage: Storage }; return { ...f, files: showFiled(f.files, cs, ['file'], 'file-') }; }
    case '/library': return showSummary(data as LibrarySummary, cs);
    case '/library/notes': return showNotes(data as NoteListItem[], cs);
    case '/library/cards': return showCards(data as Card[], q.get('due') === 'true', cs);
    case '/library/mistakes': return showMistakes(data as Mistake[], q.has('resolved') ? q.get('resolved') === 'true' : null, cs);
    case '/library/quizzes': {
      let out = data as QuizListItem[];
      for (const c of cs) {
        if (c.kind === 'quiz+' && c.row) out = add(out, { id: c.row.id, title: c.row.title, courseId: c.row.courseId, topicId: c.row.topicId, questions: (c.row.questions as unknown[]).length, last: null }, true);
        else if (c.kind === 'quiz-') out = drop(out, idsOf(c)[0]);
      }
      return out;
    }
    case '/notifications': return showNotices(data as AppNotification[], q, cs);
    case '/search': return showIndex(data as SearchIndex, cs);
    case '/notifications/count': return showUnread(data as { unread: number }, cs);
  }
  if (part[1] === 'courses' && part[3] === 'links') return showLinks(data as CourseLink[], part[2]!, cs);
  if (part[1] === 'courses' && part[3] === 'folders') return showFolders(data as Folder[], part[2]!, cs);
  if (part[1] === 'courses' && part[3] === 'documents') return showFiled(data as CourseDocument[], cs, ['place', 'doc'], 'doc-');
  if (part[1] === 'courses' && part.length === 3) return showDetail(data as CourseDetail, cs);
  return data;
}

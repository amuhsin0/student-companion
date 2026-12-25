// The app's search, worked out on the device: what it looks through (the server's list of everything the person has, and the
// app's own screens and settings), and which of it fits what is typed. Nothing here touches the page, so the API's tests run it.
import type { IconName } from './search-look';
import type { Target } from './find';
import type { Waiting } from './offline-store';
import type { Messages } from './i18n/messages/en';
import { NAV, type NavSlug } from './nav';
import { TUTOR_ON } from './features';
import { linkKind, siteOf } from './courses';

/** GET /search (apps/api/src/search): the name of everything a person has. */
export interface SearchIndex {
  courses: { id: string; title: string; code: string | null; term: string; description: string; color: string | null; archived: boolean }[];
  topics: { id: string; courseId: string; title: string; kind: string; parentId: string | null }[];
  exams: { id: string; courseId: string; title: string; type: string; date: string; time: string | null }[];
  classes: { id: string; courseId: string; kind: string; weekday: number; start: string; end: string; location: string | null }[];
  documents: { id: string; courseId: string; title: string; filename: string; mime: string; createdAt: string; folderId: string | null }[];
  folders: { id: string; courseId: string; name: string; color: string | null }[];
  links: { id: string; courseId: string; name: string; url: string }[];
  files: { id: string; courseId: string | null; noteId: string | null; folderId: string | null; kind: string; title: string; filename: string; createdAt: string }[];
  notes: { id: string; title: string; body: string; courseId: string | null }[];
  cards: { id: string; front: string; back: string; courseId: string | null }[];
  quizzes: { id: string; title: string; courseId: string | null; questions: string }[];
  mistakes: { id: string; question: string; rightAnswer: string; note: string | null; courseId: string | null; resolved: boolean }[];
  plans: { id: string; title: string }[];
  planTopics: { id: string; courseId: string; title: string }[];
  dues: { id: string; courseId: string; title: string; type: string; date: string; time: string | null }[];
  events: { id: string; title: string; weekday: number | null; date: string | null; start: string | null; end: string | null }[];
  sessions: { id: string; title: string; date: string; start: string; courseId: string | null }[];
}

/** The kinds of thing found, in the order their filters show. */
export const GROUPS = ['courses', 'files', 'notes', 'exams', 'topics', 'links', 'classes', 'cards', 'quizzes', 'mistakes', 'plan', 'places', 'settings'] as const;
export type Group = (typeof GROUPS)[number];

/** What a tap on a result does. */
export type Open =
  | { do: 'go'; target: Target }
  | { do: 'page'; href: string }
  | { do: 'alarm' }
  | { do: 'timer' };

/** One thing that can be found. */
export interface Entry {
  key: string;
  group: Group;
  icon: IconName;
  title: string;
  /** Where it is, or when: shown under the title, and searched. */
  under: string;
  /** What is in it (a note's words, a card's answer): searched, and shown when what is typed is in there. */
  text?: string;
  /** Other words for it ("PDF", "night" for dark mode): searched only. */
  words?: string;
  /** The colour of its course or folder, when it has one. */
  color?: string | null;
  open: Open;
}

/** How the page's language says things: the app's own i18n (components/i18n-provider.tsx) gives all of it. */
export interface Speech {
  t: Messages;
  fill: (text: string, vars?: Record<string, string | number>) => string;
  day: (ymd: string, opts?: Intl.DateTimeFormatOptions) => string;
  date: (value: string, opts?: Intl.DateTimeFormatOptions) => string;
  parts: (items: (string | null | undefined | false)[]) => string;
  names: { days: string[] };
}

const KIND_ICON: Record<string, IconName> = { photo: 'photo', audio: 'audio', pdf: 'pdf', doc: 'doc' };

/** Everything of the person's, ready to be searched. `waiting`: files still on this device only. */
export function entriesOf(ix: SearchIndex, waiting: Waiting[], { t, day, date, parts, names }: Speech): Entry[] {
  const s = t.search;
  const course = new Map([...ix.plans.map((p) => [p.id, { title: p.title, color: null as string | null }] as const), ...ix.courses.map((c) => [c.id, { title: c.title, color: c.color }] as const)]);
  const folder = new Map(ix.folders.map((f) => [f.id, f]));
  const note = new Map(ix.notes.map((n) => [n.id, n.title]));
  const of = (id: string | null) => (id ? course.get(id)?.title : undefined);
  const tint = (id: string | null) => (id ? course.get(id)?.color : undefined);
  const type = (k: string) => t.planner.types[k] ?? k;
  const kind = (k: string) => t.courses.kinds[k] ?? k;
  const when = (iso: string) => date(iso, { day: 'numeric', month: 'short', year: 'numeric' });
  const inCourse = (courseId: string, rest: Omit<Target, 'page' | 'course'>): Open => ({ do: 'go', target: { page: 'courses', course: courseId, ...rest } });
  const inLibrary = (tab: Target['tab'], rest: Omit<Target, 'page' | 'tab'>): Open => ({ do: 'go', target: { page: 'library', tab, ...rest } });

  const out: Entry[] = [];
  for (const c of ix.courses) {
    out.push({ key: `course-${c.id}`, group: 'courses', icon: 'course', title: c.title, under: parts([c.term, c.archived && s.archived]), text: c.description, words: `${s.one.courses} ${c.code ?? ''}`, color: c.color, open: inCourse(c.id, {}) });
  }

  const seen = new Set<string>();
  const file = (key: string, f: { title: string; filename: string; createdAt: string; courseId: string | null; noteId?: string | null; folderId: string | null }, k: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const at = f.folderId ? folder.get(f.folderId)?.name : undefined;
    const words = `${s.fileKinds[k] ?? ''} ${s.one.files} ${f.filename}`;
    if (f.noteId) out.push({ key: `file-${key}`, group: 'files', icon: KIND_ICON[k] ?? 'doc', title: f.title, under: parts([note.get(f.noteId) ?? s.one.notes, when(f.createdAt)]), words, open: inLibrary('notes', { note: f.noteId }) });
    else if (f.courseId) out.push({ key: `file-${key}`, group: 'files', icon: KIND_ICON[k] ?? 'doc', title: f.title, under: parts([of(f.courseId), at, when(f.createdAt)]), words, open: inCourse(f.courseId, { item: key, thing: `file-${key}` }) });
  };
  for (const w of waiting) file(`${w.kind === 'doc' ? 'd' : 'f'}${w.id}`, w, w.kind);
  for (const f of [...ix.files.map((x) => ({ ...x, key: `f${x.id}` })), ...ix.documents.map((x) => ({ ...x, noteId: null, kind: x.mime === 'application/pdf' ? 'pdf' : 'doc', key: `d${x.id}` }))].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) file(f.key, f, f.kind);
  for (const f of ix.folders) {
    out.push({ key: `folder-${f.id}`, group: 'files', icon: 'folder', title: f.name, under: parts([of(f.courseId), s.folder]), color: f.color, open: inCourse(f.courseId, { folder: f.id, thing: 'files' }) });
  }

  for (const n of ix.notes) out.push({ key: `note-${n.id}`, group: 'notes', icon: 'note', title: n.title, under: of(n.courseId) ?? '', text: n.body, words: s.one.notes, open: inLibrary('notes', { note: n.id }) });

  for (const e of ix.exams) out.push({ key: `exam-${e.id}`, group: 'exams', icon: 'exam', title: e.title, under: parts([of(e.courseId), type(e.type), day(e.date), e.time]), words: s.one.exams, open: inCourse(e.courseId, { thing: `exam-${e.id}` }) });
  for (const d of ix.dues) out.push({ key: `due-${d.id}`, group: 'exams', icon: 'exam', title: d.title, under: parts([of(d.courseId), type(d.type), day(d.date), d.time]), words: s.one.exams, open: { do: 'go', target: { page: 'planner', setup: 'deadlines', thing: `due-${d.id}` } } });

  const lecture = new Map(ix.topics.map((x) => [x.id, x.title]));
  for (const x of ix.topics) {
    out.push({ key: `topic-${x.id}`, group: 'topics', icon: x.kind === 'lecture' ? 'lecture' : 'topic', title: x.title, under: parts([of(x.courseId), x.parentId && lecture.get(x.parentId)]), words: x.kind === 'lecture' ? t.study.lecture : s.one.topics, open: inCourse(x.courseId, { thing: `topic-${x.id}` }) });
  }
  for (const x of ix.planTopics) out.push({ key: `topic-${x.id}`, group: 'topics', icon: 'topic', title: x.title, under: of(x.courseId) ?? '', words: s.one.topics, open: { do: 'go', target: { page: 'planner', setup: 'courses', thing: `plan-${x.courseId}` } } });

  for (const l of ix.links) out.push({ key: `link-${l.id}`, group: 'links', icon: `link-${linkKind(l.url)}`, title: l.name, under: parts([of(l.courseId), siteOf(l.url)]), words: `${s.one.links} ${l.url.replace(/^https?:\/\/(www\.)?/i, '')}`, open: inCourse(l.courseId, { thing: `link-${l.id}` }) });

  const slot = (weekday: number | null, start: string | null, end: string | null) => parts([weekday === null ? '' : names.days[weekday], start && end ? `${start}–${end}` : start]);
  for (const c of ix.classes) out.push({ key: `class-${c.id}`, group: 'classes', icon: 'class', title: parts([kind(c.kind), c.location]), under: parts([of(c.courseId), slot(c.weekday, c.start, c.end)]), words: s.one.classes, color: tint(c.courseId), open: inCourse(c.courseId, { thing: `class-${c.id}` }) });
  for (const e of ix.events) out.push({ key: `event-${e.id}`, group: 'classes', icon: 'class', title: e.title, under: e.date ? parts([day(e.date), slot(null, e.start, e.end)]) : slot(e.weekday, e.start, e.end), words: s.one.classes, open: { do: 'go', target: { page: 'planner', setup: 'timetable', thing: `event-${e.id}` } } });

  for (const c of ix.cards) out.push({ key: `card-${c.id}`, group: 'cards', icon: 'card', title: c.front, under: of(c.courseId) ?? '', text: c.back, words: s.one.cards, open: inLibrary('cards', { thing: `card-${c.id}` }) });
  for (const q of ix.quizzes) out.push({ key: `quiz-${q.id}`, group: 'quizzes', icon: 'quiz', title: q.title, under: of(q.courseId) ?? '', text: q.questions, words: s.one.quizzes, open: inLibrary('quizzes', { thing: `quiz-${q.id}` }) });
  for (const m of ix.mistakes) out.push({ key: `mistake-${m.id}`, group: 'mistakes', icon: 'mistake', title: m.question, under: parts([of(m.courseId), m.resolved && s.fixed]), text: [m.rightAnswer, m.note].filter(Boolean).join('\n'), words: s.one.mistakes, open: inLibrary('mistakes', { resolved: m.resolved, thing: `mistake-${m.id}` }) });

  for (const p of ix.plans) out.push({ key: `plan-${p.id}`, group: 'plan', icon: 'course', title: p.title, under: t.nav.items.planner.label, words: s.one.courses, open: { do: 'go', target: { page: 'planner', setup: 'courses', thing: `plan-${p.id}` } } });
  for (const x of ix.sessions) out.push({ key: `session-${x.id}`, group: 'plan', icon: 'session', title: x.title, under: parts([of(x.courseId), day(x.date), x.start]), words: s.one.plan, open: { do: 'go', target: { page: 'planner', day: x.date, thing: `session-${x.id}` } } });
  return out;
}

/** What of the app a person has: some of it is only in the Android app, or only for some. */
export interface Has { phone: boolean; email: boolean; spaces: boolean; owner: boolean }

/** The app itself: its screens, what they can do, and every card in Settings. */
export function appEntries({ t }: Pick<Speech, 't'>, has: Has): Entry[] {
  const s = t.search;
  const page = (slug: NavSlug): Entry => ({ key: `page-${slug}`, group: 'places', icon: `page-${slug}`, title: t.nav.items[slug].label, under: '', words: `${t.nav.items[slug].short} ${s.words[slug] ?? ''}`, open: { do: 'page', href: `/${slug}` } });
  const tool = (key: string, icon: IconName, title: string, under: string, open: Open): Entry => ({ key: `tool-${key}`, group: 'places', icon, title, under, words: s.words[key], open });
  const set = (key: string, icon: IconName, title: string, words = s.words[key]): Entry => ({ key: `set-${key}`, group: 'settings', icon, title, under: t.nav.items.settings.label, words, open: { do: 'go', target: { page: 'settings', thing: `set-${key}` } } });
  const tab = (id: 'review' | 'cards' | 'quizzes' | 'mistakes' | 'notes', icon: IconName) => tool(id, icon, t.library.tabs[id], t.nav.items.library.label, { do: 'go', target: { page: 'library', tab: id } });
  return [
    ...NAV.map((i) => page(i.slug)),
    tool('timer', 'timer', t.focus.title, t.alarm.box, { do: 'timer' }),
    { ...tool('alarm', 'alarm', t.alarm.title, t.alarm.box, { do: 'alarm' }), words: `${s.words.alarm} ${t.alarm.screen.title}` },
    ...(has.phone ? [tool('quiet', 'quiet', t.quiet.title, t.focus.title, { do: 'timer' })] : []),
    tool('pdf', 'pdf', t.pdf.title, s.inACourse, { do: 'page', href: '/courses' }),
    tool('record', 'audio', t.files.record, s.inACourse, { do: 'page', href: '/courses' }),
    tool('links', 'link-site', t.courses.linksTitle, s.inACourse, { do: 'page', href: '/courses' }),
    tab('review', 'review'), tab('cards', 'card'), tab('quizzes', 'quiz'), tab('mistakes', 'mistake'), tab('notes', 'note'),
    set('language', 'language', t.language.label),
    set('theme', 'theme', t.theme.label),
    set('accent', 'theme', t.theme.accent, `${s.words.accent} ${Object.values(t.theme.accents).join(' ')}`),
    set('background', 'theme', t.theme.background, `${s.words.accent} ${Object.values(t.theme.backgrounds).join(' ')}`),
    set('textSize', 'theme', t.theme.textSize),
    set('studies', 'school', t.settings.studiesTitle),
    set('profile', 'person', t.settings.profile, `${s.words.profile} ${s.fileKinds.photo}`),
    set('signIn', 'signIn', t.settings.signIn),
    set('twoStep', 'lock', t.settings.twoStepTitle),
    ...(has.spaces ? [set('spaces', 'school', t.settings.spaces)] : []),
    set('notifications', 'bell', t.notifications.prefs.title),
    { ...set('notifications', 'sound', t.sounds.notice, s.words.sound), key: 'set-sound' },
    ...(has.phone ? [set('widget', 'widget', t.glance.title, `${s.words.widget} ${Object.values(t.glance.kinds).map((k) => k.name).join(' ')}`)] : []),
    ...(has.email ? [set('email', 'mail', t.settings.emailTitle)] : []),
    set('storage', 'storage', t.storage.title),
    set('keepAll', 'download', t.keepAll.title),
    set('backup', 'backup', t.settings.backupTitle),
    ...(has.owner ? [set('reset', 'lock', t.settings.resetTitle, '')] : []),
    set('delete', 'trash', t.settings.deleteTitle),
    { ...tool('privacy', 'lock', t.site.privacy, 'ZANORA', { do: 'page', href: '/privacy' }), group: 'settings' as const },
    { ...tool('terms', 'doc', t.site.terms, 'ZANORA', { do: 'page', href: '/terms' }), group: 'settings' as const },
  ].filter((e) => TUTOR_ON || e.key !== 'page-tutor');
}

// ---- Matching ---------------------------------------------------------------------------------

// Letters people type for one another. Arabic keyboards write Kurdish words without their marks, and the other way round.
const SAME: Record<string, string> = {
  'ى': 'ي', 'ی': 'ي', 'ێ': 'ي', 'ې': 'ي', 'ك': 'ک', 'گ': 'گ', 'ة': 'ه', 'ە': 'ه', 'ھ': 'ه', 'ہ': 'ه', 'ۆ': 'و', 'ۇ': 'و', 'ٱ': 'ا', 'ڕ': 'ر', 'ڵ': 'ل',
  'ı': 'i', 'ß': 'ss', 'æ': 'ae', 'ø': 'o', 'đ': 'd', 'ł': 'l',
};
const GONE = /[\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00ad'’`]/;
const MARK = /\p{M}/u;
const LETTER = /[\p{L}\p{N}]/u;

/** One letter as it is compared: '' when it does not count, ' ' between words. */
function foldLetter(ch: string): string {
  if (GONE.test(ch)) return '';
  let out = '';
  for (const c of ch.toLowerCase().normalize('NFKD')) {
    if (MARK.test(c) || GONE.test(c)) continue;
    const code = c.codePointAt(0)!;
    if (code >= 0x660 && code <= 0x669) out += String(code - 0x660);
    else if (code >= 0x6f0 && code <= 0x6f9) out += String(code - 0x6f0);
    else out += SAME[c] ?? (LETTER.test(c) ? c : ' ');
  }
  return out;
}
const letters = new Map<string, string>();
const letter = (ch: string) => {
  let f = letters.get(ch);
  if (f === undefined) letters.set(ch, (f = foldLetter(ch)));
  return f;
};

/** Text as it is compared: small letters, no accents or Arabic marks, one form for letters that look alike, plain digits. */
export function fold(s: string): string {
  let out = '';
  for (const ch of s) out += letter(ch);
  return out;
}

interface Ready { entry: Entry; title: string; under: string; text: string; words: string }
const ready = new WeakMap<Entry, Ready>();
function prepared(entry: Entry): Ready {
  let r = ready.get(entry);
  if (!r) ready.set(entry, (r = { entry, title: ` ${fold(entry.title)}`, under: ` ${fold(entry.under)}`, text: entry.text ? ` ${fold(entry.text)}` : '', words: entry.words ? ` ${fold(entry.words)}` : '' }));
  return r;
}

/** How well one typed word fits, 0 for not at all: at the start of the name, of a word in it, inside one, then what is around it. */
function fit(r: Ready, w: string): number {
  if (r.title.startsWith(` ${w}`)) return 100;
  if (r.title.includes(` ${w}`)) return 80;
  if (r.title.includes(` ال${w}`)) return 78;
  if (r.title.includes(w)) return w.length > 1 ? 55 : 20;
  if (r.words.includes(` ${w}`)) return 40;
  if (r.under.includes(` ${w}`)) return 32;
  if (w.length > 1 && r.under.includes(w)) return 22;
  if (r.text.includes(` ${w}`)) return 24;
  if (w.length > 2 && r.text.includes(w)) return 14;
  return 0;
}

/** Whether two words are the same but for a slip: a letter wrong, missing, extra, or two swapped (two slips in a long word). */
export function near(typed: string, word: string): boolean {
  const most = typed.length >= 8 ? 2 : 1;
  // What is typed may be only the start of the word.
  for (const end of [typed.length, typed.length - 1, typed.length + 1, ...(most > 1 ? [typed.length + 2, typed.length - 2] : [])]) {
    if (end > word.length && end !== typed.length) continue;
    if (slips(typed, word.slice(0, end), most) <= most) return true;
  }
  return false;
}
function slips(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let n = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) n = Math.min(n, before[j - 2]! + 1);
      row.push(n);
    }
    before = last;
    last = row;
  }
  return last[b.length]!;
}

/** Equal fits: a course before a file, a file before a card. */
const FIRST: Partial<Record<Group, number>> = { courses: 9, places: 7, files: 6, notes: 5, settings: 5, exams: 4, links: 4 };

export interface Hit { entry: Entry; score: number }
export interface Found { hits: Hit[]; /** Nothing fitted as typed: these are close to it. */ close: boolean }

export const wordsOf = (q: string) => fold(q).split(' ').filter(Boolean);

/** What fits what is typed, the best first. Every word typed has to fit. */
export function search(entries: Entry[], q: string): Found {
  const typed = wordsOf(q);
  if (!typed.length) return { hits: [], close: false };
  const whole = typed.join(' ');
  const hits: Hit[] = [];
  for (const entry of entries) {
    const r = prepared(entry);
    let sum = 0;
    for (const w of typed) {
      const n = fit(r, w);
      if (!n) { sum = 0; break; }
      sum += n;
    }
    if (!sum) continue;
    const name = r.title.trim();
    const exact = name === whole ? 45 : typed.length > 1 && r.title.includes(` ${whole}`) ? 25 : 0;
    hits.push({ entry, score: sum / typed.length + exact + (FIRST[entry.group] ?? 0) });
  }
  const close = !hits.length && typed.some((w) => w.length > 3);
  if (close) {
    for (const entry of entries) {
      const r = prepared(entry);
      const has = `${r.title}${r.words}${r.under}`.split(' ');
      const all = typed.every((w) => (w.length > 3 ? has.some((x) => x.length > 2 && near(w, x)) : has.some((x) => x.startsWith(w))));
      if (all) hits.push({ entry, score: (typed.some((w) => w.length > 3 && r.title.split(' ').some((x) => x.length > 2 && near(w, x))) ? 50 : 20) + (FIRST[entry.group] ?? 0) });
    }
  }
  // The same score: in the order they are listed, which is newest first for most.
  return { hits: hits.sort((a, b) => b.score - a.score), close: close && hits.length > 0 };
}

/** A text cut where the typed words are in it, to show them standing out: [plain, found, plain, …]. */
export function marked(s: string, typed: string[]): string[] {
  const from: number[] = [];
  let folded = '';
  let at = 0;
  for (const ch of s) {
    for (const f of letter(ch)) { folded += f; from.push(at); }
    at += ch.length;
  }
  from.push(s.length);
  const on = new Array<boolean>(folded.length).fill(false);
  for (const w of typed) {
    // At the start of words when it is there, else anywhere.
    const starts: number[] = [];
    const inside: number[] = [];
    for (let i = folded.indexOf(w); i >= 0; i = folded.indexOf(w, i + 1)) (i === 0 || folded[i - 1] === ' ' ? starts : inside).push(i);
    for (const i of starts.length ? starts : w.length > 1 ? inside : []) on.fill(true, i, i + w.length);
  }
  const out = [''];
  let cut = 0;
  for (let i = 0; i <= folded.length; i++) {
    const now = i < folded.length && on[i]!;
    if (now !== (out.length % 2 === 0) || i === folded.length) {
      out[out.length - 1] = s.slice(cut, from[i]);
      cut = from[i]!;
      if (i < folded.length) out.push('');
    }
  }
  return out;
}

/** The piece of a long text round the first typed word in it; null when none is in it. */
export function glimpse(text: string | undefined, typed: string[], length = 110): string | null {
  if (!text) return null;
  const flat = text.replace(/\s+/g, ' ').trim();
  const cut = marked(flat, typed);
  if (cut.length < 2) return null;
  const at = cut[0]!.length;
  let from = Math.max(0, at - 32);
  if (from) from = flat.indexOf(' ', from) + 1 || from;
  if (from > at) from = at;
  const piece = flat.slice(from, from + length);
  return `${from ? '…' : ''}${piece}${from + length < flat.length ? '…' : ''}`;
}

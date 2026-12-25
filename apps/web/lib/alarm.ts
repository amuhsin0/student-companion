'use client';

// The alarms, which belong to this device and not to the account: a phone rings, not a person. The list is kept here.
//
// In ZANORA's Android app (1.2 and newer) it is handed to the phone's own alarm clock, which rings with the phone locked, the
// app closed or no internet. A website may not do that, so the app and this page talk in two ways (see android/native):
//   - the app opens the page with "#zanora=…" in the address: a key, and what is set on the phone now;
//   - the page opens zanora://alarms with that key and the whole list. Android gives it to the app, which has nothing to show.
// From version 1.3 the app's notifications are its own too, and are turned on in the same way (lib/push.ts). From version 1.6 it
// has ZANORA's own sounds: the list says which one rings for each alarm and for the timer, and which one notifications have.
// There the page also opens zanora://sound, to pick one of the phone's ringtones or an audio file. The app keeps a copy, and opens
// the page again with a note that has "picked" in it. From version 1.8 it can also keep the phone quiet while the focus timer runs:
// that is said with the timer, and zanora://quiet opens the place where Android asks the person to allow it. That version has a
// widget for the Home screen as well: what it shows (lib/glance.ts) goes with the list, and zanora://widget puts one there.
// From version 1.9 the running timer is a notification, with the time left, and its note says whether a ringing alarm may take the
// whole screen: zanora://screen opens the place where the person allows that.
// Browsers follow such a link only just after a tap, so a change that comes without one waits for the next tap.
//
// Anywhere else an alarm rings from the page, so only while ZANORA is open; the alarm panel says so.
import { useSyncExternalStore } from 'react';
import { SKINS, USUAL_SKINS, WIDGETS, stillRight, type Glance, type Skin, type Skins, type Widget } from './glance';
import { forgetOwnSound, isOwn, keepRingtone, knownSound, type OwnSound, type SoundName } from './sounds';

export interface Alarm {
  id: string;
  /** Clock time on this device, "07:30". */
  time: string;
  /** 0 is Sunday. None: it rings once, the next time the clock shows that time. */
  days: number[];
  label: string;
  on: boolean;
  /** When it rings next (milliseconds). */
  at: number;
  /** Its ringtone. None from before there was a choice: ZANORA's own. */
  sound?: SoundName;
}
/** The words the phone shows, and the end of the focus timer, which rings from the phone too. */
export interface PhoneWords { alarm: string; stop: string; snooze: string; missed: string }
/** title and body are for when it is over; what and label (what is studied, and that it is the focus timer) for while it runs. */
export interface PhoneTimer { at: number; title: string; body: string; quiet?: boolean; what: string; label: string }

interface Store {
  /** Counts the changes, so that the page and the phone can see whether they hold the same list. */
  rev: number;
  alarms: Alarm[];
  snooze?: { at: number; label: string; sound?: SoundName };
  /** For the end of the focus timer, for the app's notifications on this phone, and the ringtone chosen last. */
  sounds?: { timer?: SoundName; notice?: SoundName; last?: SoundName };
  /** Picked by the person from this device, and in use. */
  own?: OwnSound[];
  /** They want the phone quiet while they focus. */
  quiet?: boolean;
  /** The last alarm dealt with, so that ringing stopped in one tab stops in the others. */
  handled?: number;
}
interface Phone {
  key: string;
  /** Which list it has, and when the timer it was told of ends. */
  rev: number;
  timerAt: number;
  /** Whether it keeps the phone quiet until then. */
  timerQuiet?: boolean;
  /** Android does not let the app show notifications: an alarm would sound with nothing on screen to stop it. */
  blocked: boolean;
  /** Whether Android lets it show notifications, when it last said so. */
  shows?: boolean;
  /** Whether a ringing alarm may take the whole screen: over a locked phone, and over the app in use. Unknown to an app from before 1.9. */
  screen?: WholeScreen;
  /** Which set of ZANORA's sounds the app has (1.6 and newer have one). */
  sounds?: number;
  /** Whether Android lets the app keep the phone quiet. Unknown to an app from before 1.8, which cannot. */
  quiet?: boolean;
  /**
   * Its widgets: how many are on the Home screen, whether the app can put one there itself, and when what they show was made.
   * `kinds`: how many of each; an app from before 2.0 has only the one with the day, and does not say.
   */
  glance?: { placed: number; pin: boolean; made: number; kinds?: Partial<Record<Widget, number>> };
  /** The app has notifications of its own: its name for this phone, and whether Android lets it show them. */
  push?: { device: string; shows: boolean };
}
export interface WholeScreen { lock: boolean; apps: boolean }
export interface PushAddress { endpoint: string; keys: { p256dh: string; auth: string } }

export const MAX_ALARMS = 20;
export const SNOOZE_MINUTES = 5;
const MINUTE = 60_000;
/** Due while the page was closed or asleep: it still rings if it is no later than this. */
const LATE = 10 * MINUTE;
const RING_MOST = 5 * MINUTE;
const LIST_KEY = 'zanora-alarms';
const PHONE_KEY = 'zanora-phone';
/** What the widget was last given. */
const GLANCE_KEY = 'zanora-glance';
const SKINS_KEY = 'zanora-skins';
/** Timers that were started or stopped on the Home screen, and what this page has not taken over yet. */
const RAN_KEY = 'zanora-ran';
const PACKAGE = 'com.aistudentcompanion.app';
const DEVICE = /^[\w-]{16,64}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const EMPTY: Store = { rev: 0, alarms: [] };
let store: Store = EMPTY;
let phone: Phone | null = null;
/** The alarm that is ringing in this page. */
interface Ringing { label: string; sound: SoundName }
let ringing: Ringing | null = null;
let loaded = false;
/** What came of picking a sound in the app: its name, or why it cannot be used. */
export interface Picked { what: SoundUse; name?: SoundName; error?: 'big' | 'bad' }
/** What a sound is for. */
export type SoundUse = 'alarm' | 'timer' | 'notice';
let picked: Picked | null = null;
/** They have just come back from Android's page about the whole screen. */
let askedScreen = false;
/** waiting: something is set to ring, an alarm or one put off. */
interface View { askedScreen: boolean; quiet: boolean; own: OwnSound[]; picked: Picked | null; alarms: Alarm[]; phone: Phone | null; ringing: Ringing | null; sounds: NonNullable<Store['sounds']>; waiting: boolean }
const NOTHING: View = { askedScreen: false, quiet: false, own: [], picked: null, alarms: [], phone: null, ringing: null, sounds: {}, waiting: false };
let view = NOTHING;
const listeners = new Set<() => void>();
const look = (): View => ({ askedScreen, quiet: !!store.quiet && !!phone?.quiet, own: store.own ?? [], picked, alarms: store.alarms, phone, ringing, sounds: store.sounds ?? {}, waiting: !!store.snooze || store.alarms.some((a) => a.on) });
const show = () => {
  view = look();
  listeners.forEach((l) => l());
};
export const useAlarms = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => view, () => NOTHING);

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing or a full disk: it holds until the page closes.
  }
}

/** The next time the clock shows this time, on one of these days, or on any day when there are none. */
export function nextAt(time: string, days: number[], after = Date.now()): number {
  const at = new Date(after);
  at.setHours(Number(time.slice(0, 2)), Number(time.slice(3)), 0, 0);
  for (let i = 0; i < 8; i++) {
    if (at.getTime() > after && (!days.length || days.includes(at.getDay()))) break;
    at.setDate(at.getDate() + 1);
  }
  return at.getTime();
}

const byTime = (a: Alarm, b: Alarm) => a.time.localeCompare(b.time);

// ---- The phone --------------------------------------------------------------------------------------

interface Note {
  v: number; key: string; shows: boolean; rev: number; alarms: { id: string; t: string; days: number[]; label: string; sound?: string }[];
  sounds?: { timer: string; notice: string; set?: number };
  own?: OwnSound[];
  quiet?: boolean;
  glance?: Phone['glance'];
  /** The timer that the phone will ring for. */
  timer?: { at: number; quiet?: boolean };
  ran?: Ran[];
  screen?: WholeScreen;
  picked?: { what: SoundUse; id?: string; error?: 'big' | 'bad' } | { what: 'screen' };
  push?: { device?: string; shows: boolean; sub?: PushAddress };
}
/** Where the app gets its notifications now. Known from its opening until the page closes. */
let address: PushAddress | null = null;

/** Reads what the app left in the address, and takes it out again. Runs on every page, before anyone signs in, and when the app adds a note to an open one. */
export function readAppNote(): boolean {
  // Sent back here because the app is no longer on the phone (see openApp).
  const url = new URL(window.location.href);
  if (url.searchParams.get('phone') === 'gone') {
    url.searchParams.delete('phone');
    window.history.replaceState(window.history.state, '', url);
    write(PHONE_KEY, null);
    loaded = false;
    load();
  }
  const found = /[#&]zanora=([\w-]+)/.exec(window.location.hash);
  if (!found) return false;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  let note: Note;
  try {
    const bytes = Uint8Array.from(atob(found[1]!.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    note = JSON.parse(new TextDecoder().decode(bytes)) as Note;
  } catch {
    return false;
  }
  if (note.v !== 1 || !/^[\w-]{16,64}$/.test(note.key)) return false;
  const push = note.push?.device && DEVICE.test(note.push.device) ? { device: note.push.device, shows: note.push.shows } : undefined;
  const before = read<Phone>(PHONE_KEY);
  if (Array.isArray(note.ran)) keepRan(note.ran);
  // One that has ended rang already: the page need not know that the phone has forgotten it.
  const had = before && before.timerAt <= Date.now() ? before.timerAt : 0;
  const now = note.timer ? { at: Number(note.timer.at) || had, quiet: !!note.timer.quiet } : { at: before?.timerAt ?? 0, quiet: before?.timerQuiet };
  const kinds = note.glance?.kinds;
  phone = {
    key: note.key, rev: note.rev, blocked: !note.shows && note.alarms.length > 0, shows: !!note.shows, timerAt: now.at, timerQuiet: now.quiet,
    ...(typeof note.quiet === 'boolean' ? { quiet: note.quiet } : {}),
    ...(note.screen ? { screen: { lock: !!note.screen.lock, apps: !!note.screen.apps } } : {}),
    ...(note.glance ? { glance: { placed: Number(note.glance.placed) || 0, pin: !!note.glance.pin, made: Number(note.glance.made) || 0, ...(kinds ? { kinds: Object.fromEntries(WIDGETS.map((w) => [w, Number(kinds[w]) || 0])) } : {}) } } : {}),
    ...(note.sounds ? { sounds: Number(note.sounds.set) || 1 } : {}), ...(push ? { push } : {}),
  };
  address = (push && note.push?.sub) || null;
  write(PHONE_KEY, phone);
  // The website's data was cleared on this phone, but the phone still rings: its alarms are shown again.
  const kept = read<Store>(LIST_KEY);
  if (!kept && (note.alarms.length || note.sounds)) {
    write(LIST_KEY, {
      rev: note.rev,
      alarms: note.alarms.map((a) => ({ id: a.id, time: a.t, days: a.days, label: a.label, on: true, at: nextAt(a.t, a.days), sound: knownSound('ring', a.sound) })).sort(byTime),
      ...(note.sounds ? { sounds: { timer: knownSound('ring', note.sounds.timer), notice: knownSound('notice', note.sounds.notice) } } : {}),
    } satisfies Store);
  }
  loaded = false;
  load();
  // The app has these files, so its list is the right one.
  if (Array.isArray(note.own)) {
    store = { ...store, own: note.own.filter((o) => isOwn(o?.id)).map((o) => ({ id: o.id, title: String(o.title ?? '').slice(0, 60), kind: o.kind === 'notice' ? 'notice' : 'ring' })) };
    write(LIST_KEY, store);
  }
  askedScreen = note.picked?.what === 'screen';
  if (note.picked && note.picked.what !== 'screen') {
    const { what, id, error } = note.picked;
    picked = { what, ...(isOwn(id) ? { name: id } : { error: error ?? 'bad' }) };
    if (picked.name) takeSound(what, picked.name);
  }
  show();
  window.dispatchEvent(new Event(RAN));
  // The phone may just have been allowed to be quiet, with a timer running already.
  tellPhone();
  return true;
}

// ---- Timers of the Home screen -----------------------------------------------------------------------

/**
 * A timer that was started on the Home screen's widget (`from`; 0 when it was this page's own) or stopped there (`stop`), with ZANORA
 * closed. Each has a number, higher than those before it.
 */
export interface Ran { id: number; from: number; at: number; stop: number }
/** The page is told that there are some. */
export const RAN = 'zanora:ran';
interface RanKept { last: number; list: Ran[] }
const ranKept = (): RanKept => read<RanKept>(RAN_KEY) ?? { last: 0, list: [] };
function keepRan(given: Ran[]) {
  const had = ranKept();
  const fresh = given.map((r) => ({ id: Number(r?.id) || 0, from: Number(r?.from) || 0, at: Number(r?.at) || 0, stop: Number(r?.stop) || 0 })).filter((r) => r.id > had.last && r.at);
  if (!fresh.length) return;
  // Said again once it was stopped: the last word counts.
  const list = [...had.list.filter((r) => !fresh.some((f) => f.at === r.at)), ...fresh].sort((a, b) => a.id - b.id).slice(-12);
  write(RAN_KEY, { last: Math.max(had.last, ...fresh.map((r) => r.id)), list } satisfies RanKept);
}
/** The first that was not taken over yet. */
export const nextRan = (): Ran | undefined => ranKept().list[0];
export function tookRan(ran: Ran) {
  const had = ranKept();
  write(RAN_KEY, { ...had, list: had.list.filter((r) => r.id !== ran.id) } satisfies RanKept);
}
/** When a timer of the Home screen ends that runs now, and that this page shows only later: another one is still in the way. */
const ranGoing = () => ranKept().list.find((r) => !r.stop && r.at > Date.now())?.at ?? 0;
/** This page starts one of its own: the phone counts only one. */
export function endRan(but: number) {
  const had = ranKept();
  if (!had.list.some((r) => !r.stop && r.at > Date.now() && r.at !== but)) return;
  write(RAN_KEY, { ...had, list: had.list.map((r) => (!r.stop && r.at > Date.now() && r.at !== but ? { ...r, stop: Date.now() } : r)) } satisfies RanKept);
}

let words: PhoneWords | null = null;
let rightToLeft = false;
let timer: () => PhoneTimer | null = () => null;
/** Given by the app's shell: the words in the person's language, and the timer that is running. */
export function describeToPhone(w: PhoneWords, rtl: boolean, running: () => PhoneTimer | null) {
  words = w;
  rightToLeft = rtl;
  timer = running;
}

let waiting: ReturnType<typeof setTimeout> | undefined;
let onTap: (() => void) | null = null;
/** Hands the list and the timer to the phone, if it does not have them already. Several quick changes go together. */
export function tellPhone() {
  if (!phone || !words) return;
  clearTimeout(waiting);
  waiting = setTimeout(send, 250);
}
function send() {
  if (!phone || !words) return;
  const ends = timer();
  // A timer that has just ended may still be sounding: hearing from the page makes it quiet.
  const has = phone.timerAt < Date.now() - MINUTE ? 0 : phone.timerAt;
  const known = phone.rev === store.rev && has === (ends?.at ?? ranGoing()) && (!ends || !!phone.timerQuiet === quietFor(ends));
  if (known && !glanceIsDue()) return;
  // The widget can wait until they are done writing.
  if ((navigator.userActivation && !navigator.userActivation.isActive) || (known && isWriting())) return tellPhoneOnTap();
  handOver(ends);
}
const quietFor = (ends: PhoneTimer | null) => !!ends?.quiet && !!store.quiet && !!phone?.quiet;

let glance: Glance | null = null;
/** What the widget is to show from now on. The phone gets it with the next tap, if there is a widget and it shows something else. */
export function showOnWidget(g: Glance) {
  glance = g;
  tellPhone();
}
function glanceIsDue(): boolean {
  if (!glance || !phone?.glance?.placed) return false;
  const had = read<Glance>(GLANCE_KEY);
  return had?.made !== phone.glance.made || !stillRight(had, glance);
}
function gaveGlance(g: Glance | null, added?: Widget) {
  if (!phone?.glance) return;
  const { placed, kinds } = phone.glance;
  phone = {
    ...phone,
    glance: {
      ...phone.glance, made: g?.made ?? 0,
      ...(added ? { placed: placed + 1, ...(kinds ? { kinds: { ...kinds, [added]: (kinds[added] ?? 0) + 1 } } : {}) } : {}),
    },
  };
  write(GLANCE_KEY, g);
  write(PHONE_KEY, phone);
}
/** Android asks where on the Home screen the widget is to go. */
export function addWidget(which: Widget = 'day') {
  if (!phone?.glance) return;
  const data = glance;
  gaveGlance(data, which);
  show();
  openApp('widget', { glance: data, which });
}

/** The colours of the widgets on this phone. */
export function widgetSkins(): Skins {
  const kept = read<Partial<Skins>>(SKINS_KEY);
  return Object.fromEntries(Object.entries(USUAL_SKINS).map(([k, usual]) => [k, SKINS.includes(kept?.[k as keyof Skins] as Skin) ? kept![k as keyof Skins] : usual])) as Skins;
}
export function chooseSkin(widget: keyof Skins, skin: Skin) {
  write(SKINS_KEY, { ...widgetSkins(), [widget]: skin });
}
/** Whether a timer that is started on the Home screen keeps the phone quiet: as one that is started here does. */
export const quietTimers = () => !!store.quiet && !!phone?.quiet;
/** Before signing out, in the same tap: the next person must not find these studies on the Home screen. */
export function clearWidget() {
  load();
  glance = null;
  write(RAN_KEY, { ...ranKept(), list: [] } satisfies RanKept);
  if (!phone?.glance?.made) return;
  handOver(timer(), false, null);
}
function isWriting(): boolean {
  const on = document.activeElement;
  return on instanceof HTMLElement && (on.isContentEditable || on.matches('textarea, select, input:not([type=checkbox], [type=radio], [type=button], [type=range])'));
}

function handOver(ends: PhoneTimer | null, again = !phone?.sounds, widget: Glance | null | undefined = glanceIsDue() ? glance : undefined) {
  if (!phone || !words) return;
  const list = {
    rev: store.rev,
    rtl: rightToLeft,
    texts: words,
    alarms: store.alarms.filter((a) => a.on).map((a) => ({ id: a.id, t: a.time, days: a.days, label: a.label, sound: knownSound('ring', a.sound) })),
    sounds: { timer: soundFor('timer'), notice: soundFor('notice') },
    // The app forgets the others.
    own: inUse(store).map((o) => o.id),
    ...(ends ? { timer: { ...ends, quiet: quietFor(ends) } } : {}),
    // What this page knows of the Home screen's timers, and the one of them that is to go on.
    saw: ranKept().last,
    ...(!ends && ranGoing() ? { keep: ranGoing() } : {}),
    ...(widget === undefined ? {} : { glance: widget }),
    // This page was open before the app was updated, perhaps: from version 1.6 it answers with a new note.
    ...(again ? { back: window.location.pathname + window.location.search } : {}),
  };
  phone = { ...phone, rev: store.rev, timerAt: ends?.at ?? ranGoing(), timerQuiet: quietFor(ends) };
  write(PHONE_KEY, phone);
  if (widget !== undefined) gaveGlance(widget);
  show();
  openApp('alarms', list);
}

/** The person says the newest app is there already: it is asked for a new note. */
export const askAppAgain = () => handOver(timer(), true);

/** Opens the app with something to do. Browsers follow such a link only just after a tap. */
function openApp(what: 'alarms' | 'notifications' | 'sound' | 'quiet' | 'widget' | 'screen', data: unknown) {
  if (!phone) return;
  // When the app is no longer on the phone, the browser goes to this address instead, and the page does without it again.
  const without = new URL(window.location.href);
  without.searchParams.set('phone', 'gone');
  // Such a link leaves the page where it is, so questions about unsaved work are not asked.
  const hush = (e: Event) => e.stopImmediatePropagation();
  window.addEventListener('beforeunload', hush, { capture: true });
  setTimeout(() => window.removeEventListener('beforeunload', hush, { capture: true }), 1000);
  window.location.href =
    `intent://${what}?k=${encodeURIComponent(phone.key)}&d=${encodeURIComponent(JSON.stringify(data))}` +
    `#Intent;scheme=zanora;package=${PACKAGE};S.browser_fallback_url=${encodeURIComponent(without.toString())};end`;
}

/** Has the app show the phone's ringtones, or its audio files. What is picked comes back in a note, in `picked`. */
export const pickInApp = (what: SoundUse, from: 'tones' | 'file', title: string) =>
  openApp('sound', { what, from, title, back: window.location.pathname + window.location.search });

/** Whether the phone is to be quiet while the focus timer runs: from now on, and for one that is running. */
export function chooseQuiet(on: boolean) {
  store = { ...store, quiet: on };
  write(LIST_KEY, store);
  show();
  tellPhone();
}
/** Chosen, but Android has yet to allow it: the app opens the place for that. The page hears of it when they come back. */
export function allowQuiet() {
  chooseQuiet(true);
  // A timer that is running already is to be quiet as soon as they allow it.
  openApp('quiet', { back: window.location.pathname + window.location.search, timer: !!timer()?.quiet });
}

/**
 * Opens the place in Android's settings where a ringing alarm is allowed the whole screen: over a locked phone (`lock`) or over
 * the app in use (`apps`). `info` is the app's own page there, for phones that hold this back from apps that are not from a store.
 */
export const allowScreen = (what: 'lock' | 'apps' | 'info') => openApp('screen', { what, back: window.location.pathname + window.location.search });

/** The app on this phone, if its notifications are its own. */
export const appPush = () => {
  load();
  return phone?.push ? { ...phone.push, address } : null;
};
/** Has the app ask Android for permission, and give this phone's address to the API with the ticket. */
export const askAppForPush = (data: { api: string; server: string; ticket: string; names: Record<string, string> }) => openApp('notifications', data);
/** The app did it, so Android lets it show notifications now. */
export function appShowsNow() {
  if (!phone?.push || (phone.push.shows && !phone.blocked)) return;
  phone = { ...phone, blocked: false, shows: true, push: { ...phone.push, shows: true } };
  write(PHONE_KEY, phone);
  show();
}

/** The same at the next tap: the phone is ringing for the timer, and is made quiet once the person is here. */
export function tellPhoneOnTap() {
  if (!phone || onTap) return;
  onTap = () => {
    onTap = null;
    tellPhone();
  };
  window.addEventListener('click', onTap, { once: true, capture: true });
}

/** Whether this phone's alarm clock rings, rather than the page. */
export const phoneRings = () => {
  load();
  return phone !== null;
};
/** Whether the phone was told of a timer that ends then, and so rings by itself. */
export const phoneKnowsTimer = (at: number) => phone !== null && phone.timerAt === at;

// ---- The list --------------------------------------------------------------------------------------

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  store = read<Store>(LIST_KEY) ?? EMPTY;
  phone = read<Phone>(PHONE_KEY);
  view = look();
}

function save(next: Store) {
  const own = inUse(next);
  if (!phone) next.own?.filter((o) => !own.includes(o)).forEach((o) => void forgetOwnSound(o.id));
  store = next.own ? { ...next, own } : next;
  write(LIST_KEY, store);
  show();
  plan();
}
const change = (alarms: Alarm[]) => {
  save({ ...store, rev: store.rev + 1, alarms: alarms.sort(byTime) });
  tellPhone();
};

export function putAlarm(a: Pick<Alarm, 'time' | 'days' | 'label' | 'sound'> & { id?: string }) {
  if (!TIME.test(a.time)) return;
  const id = a.id ?? crypto.randomUUID();
  const sound = knownSound('ring', a.sound);
  const next: Alarm = { id, time: a.time, days: [...a.days].sort(), label: a.label.trim().slice(0, 80), on: true, at: nextAt(a.time, a.days), sound };
  takeSound('alarm', sound);
  change([...store.alarms.filter((x) => x.id !== id), next].slice(-MAX_ALARMS));
}
export const switchAlarm = (id: string, on: boolean) =>
  change(store.alarms.map((a) => (a.id === id ? { ...a, on, at: on ? nextAt(a.time, a.days) : a.at } : a)));
export const removeAlarm = (id: string) => change(store.alarms.filter((a) => a.id !== id));

/** Adds a sound picked in the browser. */
export function addOwnSound(sound: OwnSound) {
  store = { ...store, own: [...(store.own ?? []), sound] };
  takeSound('alarm', sound.id);
}
/** A new alarm starts from the ringtone chosen last. The others change at once. */
function takeSound(what: SoundUse, name: SoundName) {
  if (what !== 'alarm') return chooseSound(what, name);
  store = { ...store, sounds: { ...store.sounds, last: name } };
  write(LIST_KEY, store);
  show();
}
/** Those of the person's own sounds that something still uses. */
function inUse(s: Store): OwnSound[] {
  const names = [...s.alarms.map((a) => a.sound), s.snooze?.sound, s.sounds?.timer, s.sounds?.notice, s.sounds?.last];
  return (s.own ?? []).filter((o) => names.includes(o.id));
}

/** The sound chosen for the focus timer, for this phone's notifications, or for the last alarm. */
export const soundFor = (what: 'timer' | 'notice' | 'last') => knownSound(what === 'notice' ? 'notice' : 'ring', store.sounds?.[what]);
export function chooseSound(what: 'timer' | 'notice', sound: SoundName) {
  if (soundFor(what) === sound) return show();
  store = { ...store, sounds: { ...store.sounds, [what]: sound } };
  change(store.alarms);
}

// ---- Ringing from the page ---------------------------------------------------------------------------

let next: ReturnType<typeof setTimeout> | undefined;
let bell: ReturnType<typeof setInterval> | undefined;
let rang = 0;
const ringListeners = new Set<(sound: SoundName) => void>();
/** Called again and again while an alarm rings in this page, with its ringtone. */
export function onRing(fn: (sound: SoundName) => void) {
  ringListeners.add(fn);
  return () => void ringListeners.delete(fn);
}

function plan() {
  clearTimeout(next);
  const due = [...store.alarms.filter((a) => a.on).map((a) => a.at), ...(store.snooze ? [store.snooze.at] : [])];
  if (!due.length) return;
  // Never far ahead: a sleeping computer stops the wait, and one of over 24 days would run out at once.
  next = setTimeout(check, Math.min(Math.max(0, Math.min(...due) - Date.now()), 30 * MINUTE));
}

/** Rings what is due, turns off what rings once, and waits for the next. */
function check() {
  const now = Date.now();
  let label: string | null = null;
  // Of several at the same minute, the first one's.
  let sound: SoundName | null = null;
  let at = 0;
  const due = (when: number, name: string, rings?: SoundName) => {
    if (now - when > LATE || when <= (store.handled ?? 0)) return;
    label = label ? `${label} · ${name}` : name;
    sound ??= knownSound('ring', rings);
    at = Math.max(at, when);
  };
  const alarms = store.alarms.map((a) => {
    if (!a.on || a.at > now) return a;
    due(a.at, a.label, a.sound);
    return a.days.length ? { ...a, at: nextAt(a.time, a.days, now) } : { ...a, on: false };
  });
  let { snooze } = store;
  if (snooze && snooze.at <= now) {
    due(snooze.at, snooze.label, snooze.sound);
    snooze = undefined;
  }
  if (snooze !== store.snooze || alarms.some((a, i) => a !== store.alarms[i])) save({ ...store, alarms, snooze });
  else plan();
  // The phone has rung already.
  if (label !== null && sound && !phone) startRinging({ label, sound }, at);
}

function startRinging(alarm: Ringing, at: number) {
  clearInterval(bell);
  ringing = alarm;
  rang = at;
  const until = Date.now() + RING_MOST;
  const once = () => (Date.now() > until ? stopRinging() : ringListeners.forEach((l) => l(alarm.sound)));
  bell = setInterval(once, 2000);
  once();
  show();
}
function hush() {
  clearInterval(bell);
  ringing = null;
  show();
}
export function stopRinging() {
  if (!ringing) return;
  hush();
  save({ ...store, handled: rang });
}
export function snoozeRinging() {
  if (!ringing) return;
  const alarm = ringing;
  hush();
  save({ ...store, handled: rang, snooze: { at: Date.now() + SNOOZE_MINUTES * MINUTE, ...alarm } });
}

/** Watches the clock while the app is open. Returns the way to stop. */
export function followAlarms() {
  load();
  // 07:00 stays 07:00 where the person is now.
  const now = Date.now();
  store = { ...store, alarms: store.alarms.map((a) => (a.on && a.at > now ? { ...a, at: nextAt(a.time, a.days, now) } : a)) };
  show();
  check();
  tellPhone();
  // It must be here when it rings, without internet too.
  if (!phone) new Set(store.alarms.filter((a) => a.on).map((a) => knownSound('ring', a.sound))).forEach(keepRingtone);
  const back = () => document.visibilityState === 'visible' && check();
  const other = (e: StorageEvent) => {
    if (e.key !== LIST_KEY && e.key !== PHONE_KEY) return;
    loaded = false;
    load();
    if (ringing !== null && (store.handled ?? 0) >= rang) hush();
    show();
    plan();
  };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('storage', other);
  return () => {
    document.removeEventListener('visibilitychange', back);
    window.removeEventListener('storage', other);
    clearTimeout(next);
    clearInterval(bell);
    ringing = null;
  };
}

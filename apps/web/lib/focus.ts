'use client';

// The focus timer. One for the whole app, outside any screen, so it goes on counting while the student reads notes or looks at
// the plan. It is kept on this device by the time it ends, not by counting seconds, so it is still right after the phone slept,
// the tab was closed or the page was reloaded.
import { useSyncExternalStore } from 'react';
import { endRan, nextRan, phoneKnowsTimer, phoneRings, tellPhone, tellPhoneOnTap, tookRan } from './alarm';
import { toMin } from './dates';
import { currentUniversity } from './me';
import { addDays, isMissing, plannerApi, type PlanItem } from './planner';
import { loadProgress } from './progress';
import { readySound } from './sounds';

export const MIN_MINUTES = 1;
export const MAX_MINUTES = 300;
/** The planner's shortest session: less than this is not kept. */
export const MIN_SAVED = 5;
export const FOCUS_PRESETS = [25, 40, 50, 60, 90];
export const BREAK_PRESETS = [5, 10, 15];

/** What is being studied: a session of the plan (itemId), or anything else, which becomes a session once it is saved. */
export interface FocusTarget {
  /** The university or personal space whose plan it goes in; null when there is none, and then it cannot be saved. */
  uni: string | null;
  title: string;
  itemId?: string;
  courseId?: string;
}
interface Run { kind: 'focus' | 'break'; target: FocusTarget; startedAt: number; totalMs: number }
export type FocusState =
  | { phase: 'idle' }
  | ({ phase: 'running'; endsAt: number } & Run)
  | ({ phase: 'paused'; leftMs: number } & Run)
  /** Over: by itself, or stopped by the student (early). minutes: how long they focused. */
  | { phase: 'ended'; kind: 'focus' | 'break'; target: FocusTarget; startedAt: number; minutes: number; early: boolean }
  /** Kept in the plan; a break is offered. */
  | { phase: 'saved'; target: FocusTarget };

const KEY = 'zanora-focus';
const LAST_KEY = 'zanora-focus-minutes';
const IDLE: FocusState = { phase: 'idle' };

let state: FocusState = IDLE;
/** Whose timer it is: the device may be shared. */
let owner: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export const useFocus = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state, () => IDLE);

function set(next: FocusState, keep = true) {
  state = next;
  if (keep) {
    try {
      if (next.phase === 'idle' || next.phase === 'saved') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify({ owner, state: next }));
    } catch {
      // Private browsing or a full disk: the timer still works until the page closes.
    }
  }
  clearTimeout(timer);
  if (next.phase === 'running' && keep) endRan(next.endsAt);
  if (next.phase === 'running') timer = setTimeout(check, Math.max(0, next.endsAt - Date.now()));
  void holdScreen(needsScreen());
  if (keep) tellPhone();
  listeners.forEach((l) => l());
}

/** A phone whose screen is off stops the page, and with it the bell, unless the phone itself rings (the Android app). */
const needsScreen = () => state.phase === 'running' && !phoneRings();

/** When the running timer ends, and what it is, for the phone's alarm clock. */
export const runningTimer = () => (state.phase === 'running' ? { at: state.endsAt, kind: state.kind, title: state.target.title } : null);

/** Milliseconds left on the clock. */
export const leftOf = (s: FocusState) => (s.phase === 'running' ? Math.max(0, s.endsAt - Date.now()) : s.phase === 'paused' ? s.leftMs : 0);

const endListeners = new Set<(kind: 'focus' | 'break') => void>();
/** Called when the time is up (not when the student stops it), to ring and to show a notification; not when the phone does that. */
export function onFocusEnd(fn: (kind: 'focus' | 'break') => void) {
  endListeners.add(fn);
  return () => void endListeners.delete(fn);
}

/** Ends the timer if its time has passed. Phones and hidden tabs hold timers back, so this also runs when the app is looked at again. */
function check() {
  if (state.phase !== 'running') return;
  if (state.endsAt > Date.now()) return set(state);
  const { kind, target, startedAt, totalMs, endsAt } = state;
  set({ phase: 'ended', kind, target, startedAt, minutes: Math.round(totalMs / 60_000), early: false });
  if (phoneKnowsTimer(endsAt)) tellPhoneOnTap();
  else endListeners.forEach((l) => l(kind));
}

function read(who: string): FocusState | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { owner: string; state: FocusState } | null;
    return kept?.owner === who && kept.state?.phase ? kept.state : null;
  } catch {
    return null;
  }
}

/** Picks up this person's timer from before the page was loaded, and follows the app's other tabs. Returns the way to stop. */
export function followFocus(who: string) {
  owner = who;
  const kept = read(who);
  set(kept ?? IDLE, false);
  check();
  const look = () => {
    if (document.visibilityState !== 'visible') return;
    check();
    void holdScreen(needsScreen());
  };
  const other = (e: StorageEvent) => {
    if (e.key === KEY) set(read(who) ?? IDLE, false);
  };
  document.addEventListener('visibilitychange', look);
  window.addEventListener('storage', other);
  return () => {
    document.removeEventListener('visibilitychange', look);
    window.removeEventListener('storage', other);
    clearTimeout(timer);
    void holdScreen(false);
    state = IDLE;
  };
}

export function startFocus(target: FocusTarget, minutes: number, kind: 'focus' | 'break' = 'focus') {
  readySound();
  const m = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(minutes)));
  if (kind === 'focus') {
    try {
      localStorage.setItem(LAST_KEY, String(m));
    } catch {
      // Not kept: the next timer starts from the usual length.
    }
  }
  const now = Date.now();
  set({ phase: 'running', kind, target, startedAt: now, totalMs: m * 60_000, endsAt: now + m * 60_000 });
}

/** The length chosen last time, or 50 minutes. */
export function lastMinutes(): number {
  try {
    const n = Number(localStorage.getItem(LAST_KEY));
    return n >= MIN_MINUTES && n <= MAX_MINUTES ? n : 50;
  } catch {
    return 50;
  }
}

export function pauseFocus() {
  if (state.phase !== 'running') return;
  const { endsAt, phase: _, ...run } = state;
  set({ phase: 'paused', ...run, leftMs: Math.max(0, endsAt - Date.now()) });
}

export function resumeFocus() {
  if (state.phase !== 'paused') return;
  readySound();
  const { leftMs, phase: _, ...run } = state;
  set({ phase: 'running', ...run, endsAt: Date.now() + leftMs });
}

export function addMinutes(n: number) {
  const ms = n * 60_000;
  if (state.phase === 'running') set({ ...state, totalMs: state.totalMs + ms, endsAt: state.endsAt + ms });
  else if (state.phase === 'paused') set({ ...state, totalMs: state.totalMs + ms, leftMs: state.leftMs + ms });
}

/** Stops before the time is up. What was studied so far can still be saved. */
export function finishFocus() {
  if (state.phase !== 'running' && state.phase !== 'paused') return;
  if (state.kind === 'break') return set(IDLE);
  const minutes = Math.floor((state.totalMs - leftOf(state)) / 60_000);
  set({ phase: 'ended', kind: 'focus', target: state.target, startedAt: state.startedAt, minutes, early: true });
}

/**
 * Takes over what was done on the Home screen with ZANORA closed: a timer that was started there is shown here as it runs, or, when it
 * is over, can be kept in the plan; one that was stopped there is stopped. One by one: what waits here to be kept comes first.
 * `studying`: its name, unless a session of the plan was due then.
 */
export async function takeRan(studying: string): Promise<void> {
  for (let ran = nextRan(); ran; ran = nextRan()) {
    const { from, at, stop } = ran;
    if (stop && state.phase === 'running' && state.endsAt === at) {
      const minutes = Math.floor((state.totalMs - (at - stop)) / 60_000);
      const { kind, target, startedAt } = state;
      tookRan(ran);
      set(kind === 'break' ? IDLE : { phase: 'ended', kind, target, startedAt, minutes, early: true });
      continue;
    }
    const over = stop || (at <= Date.now() ? at : 0);
    const minutes = Math.round((stop ? Math.floor : Math.ceil)(((over || at) - from) / 60_000));
    // The page's own that it has no more, or one that is long over.
    if (!from || (over && (minutes < 1 || Date.now() - over > RAN_KEPT))) {
      tookRan(ran);
      continue;
    }
    if (!isFree()) return;
    const who = owner;
    const target = await whatWasDue(from, studying);
    const now = nextRan();
    // Meanwhile it was taken over, or something else was started.
    if (owner !== who || !isFree() || now?.id !== ran.id || now.stop !== stop) return;
    tookRan(ran);
    if (!over) set({ phase: 'running', kind: 'focus', target, startedAt: from, totalMs: at - from, endsAt: at });
    else if (canKeep({ target, minutes })) set({ phase: 'ended', kind: 'focus', target, startedAt: from, minutes, early: !!stop });
  }
}
const RAN_KEPT = 36 * 3_600_000;

/** The session of the plan that was due when a timer was started, or a few minutes later. */
async function whatWasDue(at: number, studying: string): Promise<FocusTarget> {
  const uni = await currentUniversity().catch(() => null);
  const anything = { uni, title: studying };
  if (!uni) return anything;
  const plan = await plannerApi(uni).plan().catch(() => null);
  if (!plan) return anything;
  const then = clockIn(plan.settings.timezone, at);
  const m = toMin(then.start);
  const due = plan.items.find((x) => x.date === then.date && !x.done && toMin(x.start) - 10 <= m && m < toMin(x.start) + x.minutes);
  return due ? { uni, title: due.title, itemId: due.id, courseId: due.courseId } : anything;
}

export const closeFocus = () => set(IDLE);

/** A session of the plan can be ticked off however long it took; other study counts from five minutes. */
export const canKeep = (s: { target: FocusTarget; minutes: number }) => !!s.target.uni && (!!s.target.itemId || s.minutes >= MIN_SAVED);

// ---- Keeping it in the plan --------------------------------------------------------------------

const savedListeners = new Set<() => void>();
/** Called once a finished timer is in the plan, so an open screen can load it again. */
export function onFocusSaved(fn: () => void) {
  savedListeners.add(fn);
  return () => void savedListeners.delete(fn);
}

/** The day and clock time of a moment, in the plan's time zone. */
function clockIn(timeZone: string, at: number) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) => p.find((x) => x.type === type)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, start: `${get('hour')}:${get('minute')}` };
}


/**
 * Puts the finished timer in the plan as time studied: the session is marked done, or, when it was not one of the plan's, a
 * session is made for it. Safe to call again after a failure: it looks for what an earlier try left before adding anything.
 */
export async function saveFocus(): Promise<void> {
  if (state.phase !== 'ended' || state.kind !== 'focus' || !state.target.uni) return;
  const { target, startedAt, minutes } = state;
  const uni = state.target.uni;
  const planner = plannerApi(uni);
  if (!(target.itemId && (await tick(target.itemId, target.title)))) {
    const { settings } = await planner.plan();
    const at = clockIn(settings.timezone, startedAt);
    const same = (x: PlanItem) => x.source === 'student' && x.date === at.date && x.start === at.start && x.title === target.title;
    const day = () => planner.plan(at.date, addDays(at.date, 1)).then((p) => p.items.find(same));
    let item = await day();
    if (!item) {
      await planner.addItem({ ...at, minutes: Math.max(MIN_SAVED, minutes), title: target.title, ...(target.courseId ? { courseId: target.courseId } : {}) });
      item = await day();
    }
    if (item && !item.done) await planner.updateItem(item.id, { done: true });
  }
  set({ phase: 'saved', target });
  savedListeners.forEach((l) => l());
  // The study time, the chart and the streak count it at once.
  loadProgress(uni, true).catch(() => {});

  /** Marks a session of the plan done. The planner may have made it again under a new id meanwhile: then it is found by its name. */
  async function tick(id: string, title: string): Promise<boolean> {
    try {
      await planner.updateItem(id, { done: true });
      return true;
    } catch (e) {
      if (!isMissing(e)) throw e;
      const p = await planner.plan();
      const again = p.items.find((x) => x.date === p.today && !x.done && x.title === title);
      if (!again) return false;
      await planner.updateItem(again.id, { done: true });
      return true;
    }
  }
}

// ---- The panel: where it is opened from ---------------------------------------------------------

/** What the panel starts from when it is opened: a session of the plan, or nothing. */
export interface FocusDraft { target?: Pick<FocusTarget, 'title' | 'itemId' | 'courseId'>; minutes?: number }
/** The panel has two sides: the timer, and the alarms. */
export type PanelTab = 'timer' | 'alarm';
/** adding: the alarms open with the form for a new one. */
let panel: { open: boolean; tab: PanelTab; draft: FocusDraft; adding?: boolean } = { open: false, tab: 'timer', draft: {} };
const CLOSED = panel;
const panelListeners = new Set<() => void>();
export const useFocusPanel = () => useSyncExternalStore((l) => (panelListeners.add(l), () => panelListeners.delete(l)), () => panel, () => CLOSED);
const setPanel = (next: typeof panel) => {
  panel = next;
  panelListeners.forEach((l) => l());
};
/** Over, with nothing in it to save: only a message is left, which gives way to a new timer. */
const nothingToKeep = () => state.phase === 'ended' && state.kind === 'focus' && !canKeep(state);
const isFree = () => state.phase === 'idle' || state.phase === 'saved' || state.kind === 'break' || nothingToKeep();
/** Opens the timer: to set one, or, when one is going, to look at it. */
export const openFocus = (draft: FocusDraft = {}) => {
  if (nothingToKeep()) set(IDLE);
  setPanel({ open: true, tab: 'timer', draft });
};
export const openAlarms = (adding = false) => setPanel({ open: true, tab: 'alarm', draft: {}, adding });
export const showTab = (tab: PanelTab) => setPanel({ ...panel, tab, adding: false });
export const closeFocusPanel = () => {
  setPanel({ open: false, tab: panel.tab, draft: {} });
  // Saved, and no break wanted.
  if (state.phase === 'saved') set(IDLE);
};
/**
 * Starts a timer at once and shows it. One that is going, or has ended and is not saved yet, is shown instead and never lost;
 * only a break gives way. Says whether it started.
 */
export function startNow(target: FocusTarget, minutes: number): boolean {
  const free = isFree();
  if (free) startFocus(target, minutes);
  openFocus();
  return free;
}

// ---- The screen -----------------------------------------------------------------------------------

let lock: WakeLockSentinel | null = null;
let wanted = false;
export const canHoldScreen = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator;
async function holdScreen(on: boolean) {
  wanted = on;
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
  if (!on) {
    const held = lock;
    lock = null;
    await held?.release().catch(() => {});
    return;
  }
  if ((lock && !lock.released) || document.visibilityState !== 'visible') return;
  try {
    const got = await navigator.wakeLock.request('screen');
    // Paused or ended while the browser was answering, or asked twice.
    if (!wanted || (lock && !lock.released)) await got.release();
    else lock = got;
  } catch {
    // Low battery, say: the timer goes on without it.
  }
}

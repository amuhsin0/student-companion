'use client';

// Opening what the search found (components/search.tsx): the screen it is on, the course, folder or tab it is in, and then the
// thing itself, which is scrolled to and lit up for a moment. Each part of the app takes its own step with useFound, whether
// it is on the screen already or opens for it.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { NavSlug } from './nav';

export interface Target {
  page: NavSlug;
  /** My Courses: the course, and in its files: a folder, or a file (its key there, such as f12 or d34). */
  course?: string;
  folder?: string;
  item?: string;
  /** The page of that file to open it at. */
  at?: number;
  /** Study Library: the tab, and what is in it. */
  tab?: 'review' | 'cards' | 'quizzes' | 'mistakes' | 'notes';
  note?: string;
  resolved?: boolean;
  /** My Planner: a day, or a part of its settings. */
  day?: string;
  setup?: 'courses' | 'deadlines' | 'timetable' | 'hours';
  /** What to scroll to and light up: the element with this data-thing. */
  thing?: string;
}

interface Finding { target: Target; at: number; taken: Set<string> }
let finding: Finding | null = null;
// A screen that has to be loaded anew (without the internet, say) still opens what was chosen: it is kept over the load, once.
const KEPT = 'zanora-found';
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); };
/** After this long nothing waits for it any more: a screen opened later opens as it always does. */
const LIVES = 12_000;
if (typeof window !== 'undefined') {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null') as { target: Target; at: number } | null;
    sessionStorage.removeItem(KEPT);
    if (kept && Date.now() - kept.at < LIVES) finding = { ...kept, taken: new Set() };
  } catch { /* It opens the screen only. */ }
}

export function find(target: Target) {
  finding = { target, at: Date.now(), taken: new Set() };
  try { sessionStorage.setItem(KEPT, JSON.stringify({ target, at: finding.at })); } catch { /* As above. */ }
  listeners.forEach((l) => l());
}

/**
 * Hands a search result to a part of the app, once, when that part is `ready` for it. `take` returns false when it is not for
 * it (another course's files, say).
 */
export function useFound(part: string, ready: boolean, take: (target: Target) => boolean | void) {
  const now = useSyncExternalStore(subscribe, () => finding, () => null);
  const latest = useRef(take);
  useEffect(() => { latest.current = take; });
  useEffect(() => {
    if (!ready || !now || now.taken.has(part) || Date.now() - now.at > LIVES) return;
    if (latest.current(now.target) !== false) now.taken.add(part);
  }, [now, ready, part]);
}

const HANDS = ['pointerdown', 'wheel', 'keydown'] as const;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Waits for the thing that was found to be on the screen, brings it to the middle and lights it up. */
export function FoundLight() {
  const now = useSyncExternalStore(subscribe, () => finding, () => null);
  useEffect(() => {
    const thing = now?.target.thing;
    if (!thing) return;
    let timer = 0;
    let lit: HTMLElement | null = null;
    let placed = 0;
    const stop = () => {
      window.clearInterval(timer);
      for (const e of HANDS) window.removeEventListener(e, hand);
    };
    // The person takes over: nothing moves under their finger. (Not the key that chose the result, still on its way up the page.)
    const hand = () => { if (Date.now() - now.at > 400) stop(); };
    let rest = 0;
    const look = () => {
      if (Date.now() < rest) return;
      const el = [...document.querySelectorAll<HTMLElement>(`[data-thing="${CSS.escape(thing)}"]`)].find((x) => x.offsetParent !== null);
      if (!el) {
        if (Date.now() - now.at > LIVES) stop();
        return;
      }
      const card = el.dataset.wide === undefined ? el : el.closest<HTMLElement>('.card') ?? el;
      if (card !== lit) {
        lit?.classList.remove('found');
        lit = card;
        placed = 0;
        card.classList.add('found');
        window.setTimeout(() => card.classList.remove('found'), 3200);
      }
      // What loads above it pushes it away: it is brought back until the screen has settled.
      const box = card.getBoundingClientRect();
      const tall = box.height > window.innerHeight * 0.6;
      const off = tall ? box.top < 60 || box.top > window.innerHeight * 0.35 : box.top < 70 || box.bottom > window.innerHeight - 110;
      if (off) {
        if (tall) card.style.scrollMarginTop = '96px';
        const glide = !placed && !calm();
        card.scrollIntoView({ block: tall ? 'start' : 'center', behavior: glide ? 'smooth' : 'auto' });
        // It gets there first, before it is looked at again.
        if (glide) rest = Date.now() + 700;
      }
      if (++placed > 7) stop();
    };
    for (const e of HANDS) window.addEventListener(e, hand, { passive: true });
    timer = window.setInterval(look, 260);
    return stop;
  }, [now]);
  return null;
}

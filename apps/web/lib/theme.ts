'use client';

import { useEffect, useState } from 'react';
import { SHADE_NAMES, isColor, shadesOf } from './backdrop';
import { USER_KEY } from './signed-in';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'zanora-theme';
const THEME_EVENT = 'zanora-theme-change';

/** The colour themes: the colour of buttons, highlights and the glow behind the screens. Sapphire is the default. */
export const ACCENTS = [
  'sapphire', 'lapis', 'aquamarine', 'larimar', 'emerald', 'jade', 'peridot', 'citrine',
  'carnelian', 'agate', 'ruby', 'rubellite', 'quartz', 'amethyst', 'iolite', 'onyx',
] as const;
export type Accent = (typeof ACCENTS)[number];
const ACCENT_KEY = 'zanora-accent';
/** The colour behind the screens (lib/backdrop.ts): the one picked, with its shades for light and dark, ready for the page's head. */
const BACKDROP_KEY = 'zanora-backdrop';
interface Backdrop { c: string; l: Record<string, string>; d: Record<string, string> }
/** How big the app's words are: globals.css scales every text size by the one chosen. Normal is the default. */
export const TEXT_SIZES = ['small', 'normal', 'large', 'xlarge'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
const SIZE_KEY = 'zanora-text';
/** Whether the sidebar is folded down to its icons (computers only). */
const NAV_KEY = 'zanora-nav';

/**
 * Runs in the page's <head> before anything is drawn, so the right theme, colour, text size and sidebar width show from the first frame
 * (no white flash in dark mode, no jump of the sidebar). It also marks that scripts run, which lets the public pages animate
 * sections in as they scroll into view.
 */
export const THEME_SCRIPT = `(function(){var e=document.documentElement;e.classList.add('js');try{var t=localStorage.getItem('${KEY}');var d=t==='dark'||((!t||t==='system')&&matchMedia('(prefers-color-scheme: dark)').matches);e.dataset.theme=d?'dark':'light';var a=localStorage.getItem('${ACCENT_KEY}');if(${JSON.stringify(ACCENTS)}.indexOf(a)>0)e.dataset.accent=a;var b=JSON.parse(localStorage.getItem('${BACKDROP_KEY}')||'null');if(b){var v=d?b.d:b.l;for(var k in v)e.style.setProperty(k,v[k]);e.dataset.backdrop=b.c}var s=localStorage.getItem('${SIZE_KEY}');if(s!=='normal'&&${JSON.stringify(TEXT_SIZES)}.indexOf(s)>=0)e.dataset.size=s;if(localStorage.getItem('${NAV_KEY}')==='mini')e.dataset.nav='mini';if(localStorage.getItem('${USER_KEY}'))e.dataset.in='1'}catch(_){}})()`;

/** Puts the picked colour's shades on the page, for light or dark as it is now, or takes them away. */
function paintBackdrop(color: string | null) {
  const root = document.documentElement;
  for (const name of SHADE_NAMES) root.style.removeProperty(name);
  if (color) {
    for (const [name, value] of Object.entries(shadesOf(color, root.dataset.theme === 'dark'))) root.style.setProperty(name, value);
    root.dataset.backdrop = color;
  } else delete root.dataset.backdrop;
}

/** What the page is drawn with now. Everything on the screen that shows a choice follows when it is changed elsewhere. */
function useChosen<T>(read: () => T, first: T): T {
  const [value, setValue] = useState<T>(first);
  useEffect(() => {
    const look = () => setValue(read());
    look();
    window.addEventListener(THEME_EVENT, look);
    return () => window.removeEventListener(THEME_EVENT, look);
  }, [read]);
  return value;
}
const drawn = () => document.documentElement.dataset;
const accentNow = () => (drawn().accent as Accent | undefined) ?? 'sapphire';
const sizeNow = () => (drawn().size as TextSize | undefined) ?? 'normal';
const backdropNow = () => drawn().backdrop ?? null;
const changed = () => window.dispatchEvent(new Event(THEME_EVENT));

/** The colour behind the screens on this device, and a way to change it. Null is the colour theme's own. */
export function useBackdrop() {
  const color = useChosen(backdropNow, null);
  const set = (next: string | null) => {
    try {
      if (next) localStorage.setItem(BACKDROP_KEY, JSON.stringify({ c: next, l: shadesOf(next, false), d: shadesOf(next, true) } satisfies Backdrop));
      else localStorage.removeItem(BACKDROP_KEY);
    } catch {
      // Storage refused: the colour still changes for this visit.
    }
    paintBackdrop(next);
    paintBar();
    changed();
  };
  return { color, set };
}

/** The phone's status bar takes the colour of the top of the sky (--sky-top in globals.css), so the sky goes on up through it. */
export function paintBar() {
  const top = getComputedStyle(document.documentElement).getPropertyValue('--sky-top').trim();
  if (top) document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', top));
}

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  paintBackdrop(document.documentElement.dataset.backdrop ?? null);
  paintBar();
}

function stored(): ThemeChoice {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

/** Another open tab of ZANORA changed the look: this one takes it over. */
function takeOver(e: StorageEvent) {
  if (![KEY, ACCENT_KEY, BACKDROP_KEY, SIZE_KEY].includes(e.key ?? '')) return;
  const root = document.documentElement.dataset;
  try {
    const accent = localStorage.getItem(ACCENT_KEY);
    if (accent !== 'sapphire' && ACCENTS.includes(accent as Accent)) root.accent = accent!;
    else delete root.accent;
    const size = localStorage.getItem(SIZE_KEY);
    if (size !== 'normal' && TEXT_SIZES.includes(size as TextSize)) root.size = size!;
    else delete root.size;
    const color = (JSON.parse(localStorage.getItem(BACKDROP_KEY) ?? 'null') as Backdrop | null)?.c;
    if (color && isColor(color)) root.backdrop = color;
    else delete root.backdrop;
  } catch { /* It keeps the look it has. */ }
  apply(stored());
  changed();
}

/** Switches along when the device goes light or dark by itself, as many phones do every evening, and with other tabs. Returns a way to stop. */
export function followDevice() {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => stored() === 'system' && apply('system');
  media.addEventListener('change', onChange);
  window.addEventListener('storage', takeOver);
  return () => {
    media.removeEventListener('change', onChange);
    window.removeEventListener('storage', takeOver);
  };
}

/** The theme this device uses (light, dark, or the device's own setting), and a way to change it. */
export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>('system');
  useEffect(() => {
    setChoice(stored());
    // Another switch on the screen (the top bar's, the sidebar's or Settings') changed it: show the same choice here.
    const onSet = () => setChoice(stored());
    window.addEventListener(THEME_EVENT, onSet);
    return () => window.removeEventListener(THEME_EVENT, onSet);
  }, []);
  const set = (next: ThemeChoice) => {
    try {
      if (next === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {
      // Private mode can refuse storage; the theme still changes for this visit.
    }
    setChoice(next);
    apply(next);
    window.dispatchEvent(new Event(THEME_EVENT));
  };
  return { choice, set };
}

/** The colour theme this device uses, and a way to change it. Saved on this device, like light and dark. */
export function useAccent() {
  const accent = useChosen(accentNow, 'sapphire');
  const set = (next: Accent) => {
    try {
      if (next === 'sapphire') localStorage.removeItem(ACCENT_KEY);
      else localStorage.setItem(ACCENT_KEY, next);
    } catch {
      // Private mode can refuse storage; the colour still changes for this visit.
    }
    if (next === 'sapphire') delete document.documentElement.dataset.accent;
    else document.documentElement.dataset.accent = next;
    paintBar();
    changed();
  };
  return { accent, set };
}

/** The text size this device uses, and a way to change it. Saved on this device. */
export function useTextSize() {
  const size = useChosen(sizeNow, 'normal');
  const set = (next: TextSize) => {
    try {
      if (next === 'normal') localStorage.removeItem(SIZE_KEY);
      else localStorage.setItem(SIZE_KEY, next);
    } catch {
      // Storage refused: the size still changes for this visit.
    }
    if (next === 'normal') delete document.documentElement.dataset.size;
    else document.documentElement.dataset.size = next;
    changed();
  };
  return { size, set };
}

/** Whether the sidebar is folded down to its icons, and a way to fold or unfold it. Saved on this device. */
export function useNavMini() {
  const [mini, setMini] = useState(false);
  useEffect(() => setMini(document.documentElement.dataset.nav === 'mini'), []);
  const toggle = () => {
    const next = !mini;
    try {
      if (next) localStorage.setItem(NAV_KEY, 'mini');
      else localStorage.removeItem(NAV_KEY);
    } catch {
      // Storage refused: the sidebar still folds for this visit.
    }
    if (next) document.documentElement.dataset.nav = 'mini';
    else delete document.documentElement.dataset.nav;
    setMini(next);
  };
  return { mini, toggle };
}

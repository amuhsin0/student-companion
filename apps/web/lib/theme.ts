'use client';

import { useEffect, useState } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'zanora-theme';
const THEME_EVENT = 'zanora-theme-change';

/** The colour themes: the colour of buttons, highlights and the glow behind the screens. Sapphire is the default. */
export const ACCENTS = ['sapphire', 'aquamarine', 'rubellite', 'onyx'] as const;
export type Accent = (typeof ACCENTS)[number];
const ACCENT_KEY = 'zanora-accent';
/** How big the app's words are: globals.css scales every text size by the one chosen. Normal is the default. */
export const TEXT_SIZES = ['small', 'normal', 'large', 'xlarge'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
const SIZE_KEY = 'zanora-text';
/** Whether the sidebar is folded down to its icons (computers only). */
const NAV_KEY = 'zanora-nav';

/** The phone's status bar colour: the theme's own colour in light mode, the page's near-black in dark mode. */
const BAR: Record<Accent, string> = { sapphire: '#2f5bea', aquamarine: '#0f766e', rubellite: '#be185d', onyx: '#1c1917' };
const DARK_BAR = '#060914';

/**
 * Runs in the page's <head> before anything is drawn, so the right theme, colour, text size and sidebar width show from the first frame
 * (no white flash in dark mode, no jump of the sidebar). It also marks that scripts run, which lets the public pages animate
 * sections in as they scroll into view.
 */
export const THEME_SCRIPT = `(function(){var e=document.documentElement;e.classList.add('js');try{var t=localStorage.getItem('${KEY}');var d=t==='dark'||((!t||t==='system')&&matchMedia('(prefers-color-scheme: dark)').matches);e.dataset.theme=d?'dark':'light';var a=localStorage.getItem('${ACCENT_KEY}');if(${JSON.stringify(ACCENTS)}.indexOf(a)>0)e.dataset.accent=a;var s=localStorage.getItem('${SIZE_KEY}');if(s!=='normal'&&${JSON.stringify(TEXT_SIZES)}.indexOf(s)>=0)e.dataset.size=s;if(localStorage.getItem('${NAV_KEY}')==='mini')e.dataset.nav='mini'}catch(_){}})()`;

function storedAccent(): Accent {
  try {
    const a = localStorage.getItem(ACCENT_KEY);
    return (ACCENTS as readonly string[]).includes(a ?? '') ? (a as Accent) : 'sapphire';
  } catch {
    return 'sapphire';
  }
}

function paintBar() {
  const root = document.documentElement;
  const dark = root.dataset.theme === 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? DARK_BAR : BAR[storedAccent()]);
}

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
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

/** The theme this device uses (light, dark, or the device's own setting), and a way to change it. */
export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>('system');
  useEffect(() => {
    setChoice(stored());
    paintBar();
    // Following the device: switch when the device switches.
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => stored() === 'system' && apply('system');
    media.addEventListener('change', onChange);
    // Another switch on the screen (the top bar's, the sidebar's or Settings') changed it: show the same choice here.
    const onSet = () => setChoice(stored());
    window.addEventListener(THEME_EVENT, onSet);
    return () => {
      media.removeEventListener('change', onChange);
      window.removeEventListener(THEME_EVENT, onSet);
    };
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
  const [accent, setAccent] = useState<Accent>('sapphire');
  useEffect(() => setAccent(storedAccent()), []);
  const set = (next: Accent) => {
    try {
      if (next === 'sapphire') localStorage.removeItem(ACCENT_KEY);
      else localStorage.setItem(ACCENT_KEY, next);
    } catch {
      // Private mode can refuse storage; the colour still changes for this visit.
    }
    if (next === 'sapphire') delete document.documentElement.dataset.accent;
    else document.documentElement.dataset.accent = next;
    setAccent(next);
    paintBar();
  };
  return { accent, set };
}

/** The text size this device uses, and a way to change it. Saved on this device. */
export function useTextSize() {
  const [size, setSize] = useState<TextSize>('normal');
  useEffect(() => setSize((document.documentElement.dataset.size as TextSize | undefined) ?? 'normal'), []);
  const set = (next: TextSize) => {
    try {
      if (next === 'normal') localStorage.removeItem(SIZE_KEY);
      else localStorage.setItem(SIZE_KEY, next);
    } catch {
      // Storage refused: the size still changes for this visit.
    }
    if (next === 'normal') delete document.documentElement.dataset.size;
    else document.documentElement.dataset.size = next;
    setSize(next);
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

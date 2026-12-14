'use client';

import { useEffect, useState } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'zanora-theme';

/**
 * Runs in the page's <head> before anything is drawn, so the right theme shows from the first frame (no white flash in dark
 * mode). It also marks that scripts run, which lets the public pages animate sections in as they scroll into view.
 */
export const THEME_SCRIPT = `(function(){var e=document.documentElement;e.classList.add('js');try{var t=localStorage.getItem('${KEY}');var d=t==='dark'||((!t||t==='system')&&matchMedia('(prefers-color-scheme: dark)').matches);e.dataset.theme=d?'dark':'light'}catch(_){}})()`;

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#070c18' : '#1e40af');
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
    // Following the device: switch when the device switches.
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => stored() === 'system' && apply('system');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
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
  };
  return { choice, set };
}

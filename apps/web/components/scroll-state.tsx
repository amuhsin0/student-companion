'use client';

import { useEffect } from 'react';

/** Below this many pixels the page counts as being at its very top. */
const TOP = 12;
/** The page counts as still for the eye this long after its last scroll step. */
const STILL_AFTER = 160;

/**
 * Tells the styles about scrolling, on <html>: `data-scrolled` once the page has left its top (the phone's top bar turns to
 * glass), and `data-moving` while it is being scrolled (the small endless movements pause, so that scrolling stays smooth on
 * every phone; nobody sees a star glimmer on a page that is flying past). Used in globals.css.
 *
 * Not done with `animation-timeline: scroll()`: every movement tied to scrolling costs a phone work in every single frame.
 */
export function ScrollState() {
  useEffect(() => {
    const root = document.documentElement;
    let still: ReturnType<typeof setTimeout> | undefined;
    const place = () => root.toggleAttribute('data-scrolled', window.scrollY > TOP);
    const rest = () => {
      still = undefined;
      root.removeAttribute('data-moving');
    };
    const onScroll = () => {
      place();
      if (still) clearTimeout(still);
      else root.setAttribute('data-moving', '');
      still = setTimeout(rest, STILL_AFTER);
    };
    place();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      clearTimeout(still);
      rest();
    };
  }, []);
  return null;
}

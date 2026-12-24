'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { NAV } from '@/lib/nav';
import { cssVars } from './ui';

const placeOf = (path: string) => NAV.findIndex((i) => path === `/${i.slug}` || path.startsWith(`/${i.slug}/`));

/** The parts of a screen: the same ones that .app-page in globals.css brings in. */
const PARTS = ':scope > * > :not(svg)';

/**
 * Parts that are still below the screen's edge rise into place when they are scrolled to, once each. A short movement of its own
 * and not one tied to scrolling, which would cost a phone work in every frame.
 */
function riseOnArrival(page: HTMLElement) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const waiting = new WeakSet<Element>();
  const known = new WeakSet<Element>();
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting, boundingClientRect: box } of entries) {
      if (!isIntersecting) {
        if (box.top > 0) waiting.add(target);
        continue;
      }
      seen.unobserve(target);
      // Without an end state: it ends at the part's own place, whatever that is.
      if (waiting.has(target)) target.animate([{ translate: '0 44px', scale: 0.95 }, {}], { duration: 520, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    }
  });
  const look = () => {
    for (const part of page.querySelectorAll(PARTS)) {
      if (known.has(part)) continue;
      known.add(part);
      seen.observe(part);
    }
  };
  look();
  // Parts whose content is loaded later come in later.
  const later = new MutationObserver(look);
  later.observe(page, { childList: true, subtree: true });
  return () => {
    seen.disconnect();
    later.disconnect();
  };
}

/**
 * Plays the screen's entrance each time the tab changes: its parts come in one after another (.app-page in globals.css), from
 * the side of the tab that was chosen. Keyed on the path only, so typing or saving on a screen never restarts it.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const page = useRef<HTMLDivElement>(null);
  const [was, setWas] = useState({ path, side: 0 });
  if (was.path !== path) setWas({ path, side: Math.sign(placeOf(path) - placeOf(was.path)) });
  useEffect(() => (page.current ? riseOnArrival(page.current) : undefined), [path]);
  return (
    <div key={path} ref={page} className="app-page" style={cssVars({ '--from-x': `${was.side * 34}px` })}>
      {children}
    </div>
  );
}

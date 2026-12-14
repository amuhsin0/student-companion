'use client';

import { useEffect } from 'react';

/** Slides each .reveal section up into place the first time it scrolls into view (see globals.css). */
export function RevealObserver() {
  useEffect(() => {
    const items = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('is-in'));
      return;
    }
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add('is-in');
          watcher.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.12 },
    );
    items.forEach((el) => watcher.observe(el));
    return () => watcher.disconnect();
  }, []);
  return null;
}

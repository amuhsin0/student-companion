'use client';

import { useEffect } from 'react';
import { watched } from '@/lib/worker';

/** Registers public/sw.js (the offline page) on the live site only, never during development. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').then(() => watched()).catch(() => {});
  }, []);
  return null;
}

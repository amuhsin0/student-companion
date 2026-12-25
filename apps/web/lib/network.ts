'use client';

// Whether the app can reach the server now. The phone's own word (online and offline events) is not enough: on a dead
// connection it can still say online. So a request that could not be sent, or that was answered from what this device
// saved (the service worker marks those), also counts as offline, and the next answer from the server as online again.
import { useSyncExternalStore } from 'react';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

let offline = typeof navigator !== 'undefined' && navigator.onLine === false;
const listeners = new Set<() => void>();

export function setOffline(now: boolean) {
  if (offline === now) return;
  offline = now;
  listeners.forEach((l) => l());
}
export const isOffline = () => offline;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** True while the app cannot reach the server. */
export const useOffline = () => useSyncExternalStore(subscribe, () => offline, () => false);

/** Calls fn each time the connection comes back. Returns a function that stops it. */
export function onBackOnline(fn: () => void) {
  let was = offline;
  const l = () => {
    if (was && !offline) fn();
    was = offline;
  };
  listeners.add(l);
  return () => void listeners.delete(l);
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => setOffline(false));
  window.addEventListener('offline', () => setOffline(true));
}

/** Asks the server whether it is back. What waits is then sent (onBackOnline). */
export const probe = () => {
  if (navigator.onLine !== false) void fetch(`${API_URL}/health`, { cache: 'no-store' }).then((r) => { if (r.ok) setOffline(false); }, () => {});
};

/** The error for a request that could not reach the server at all. */
export const offlineError = (cause?: unknown) => Object.assign(new Error('offline'), { offline: true as const, cause });
export const isOfflineError = (e: unknown) => (e as { offline?: boolean } | null)?.offline === true;

/** The header the service worker puts on an answer it gave from what this device saved, the server being out of reach. */
export const SAVED_HEADER = 'x-zanora-saved';

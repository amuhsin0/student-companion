// The service worker (public/sw.js), which keeps the app's pages and the server's answers on this device.

/** The pages kept for opening at once, and offline (the same list as SCREENS in public/sw.js). */
const PAGES = ['/dashboard', '/planner', '/courses', '/library', '/progress', '/notifications', '/settings'];

/** Pages outside the app that it links to: kept too, so they open offline. */
const ALSO = ['/privacy', '/terms'];

/** Remembers when the pages were last kept, and of which version (components/offline.tsx). */
export const WARM_KEY = 'zanora-warm';

/** Lets go of the kept pages, which are in another language than the one now chosen. They are kept anew soon after. */
export async function dropPages(): Promise<void> {
  try {
    localStorage.removeItem(WARM_KEY);
    for (const name of await caches.keys()) {
      if (!name.startsWith('zanora-shell')) continue;
      const shell = await caches.open(name);
      await Promise.all([...PAGES, ...ALSO].map((p) => shell.delete(new URL(p, window.location.origin).href)));
    }
  } catch { /* None are kept here. */ }
}

const late = (ms: number) => new Promise<null>((done) => setTimeout(() => done(null), ms));

/**
 * Whether the service worker sees this page's requests, waiting up to `ms` for each step. A page that was loading just as it
 * started, on the very first visit, is passed over by it, and nothing that page read would be kept: it is then asked to take it.
 */
export async function watched(ms = 10_000): Promise<boolean> {
  const sw = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
  if (!sw) return false;
  if (sw.controller) return true;
  const reg = await Promise.race([sw.ready, late(ms)]);
  if (!reg?.active) return false;
  if (sw.controller) return true;
  const taken = new Promise<void>((done) => sw.addEventListener('controllerchange', () => done(), { once: true }));
  reg.active.postMessage({ type: 'claim' });
  await Promise.race([taken, late(ms)]);
  return !!sw.controller;
}

/** Keeps the app's main pages and the code they load. True once all of it is on this device. */
export async function keepPages(ms = 120_000): Promise<boolean> {
  const sw = (await navigator.serviceWorker?.getRegistration('/').catch(() => undefined))?.active;
  if (!sw) return false;
  const { port1, port2 } = new MessageChannel();
  const answer = new Promise<boolean>((done) => { port1.onmessage = (e: MessageEvent<boolean>) => done(e.data); });
  sw.postMessage({ type: 'warm', pages: [...PAGES, ...ALSO] }, [port2]);
  const all = await Promise.race([answer, late(ms)]);
  port1.close();
  return all === true;
}

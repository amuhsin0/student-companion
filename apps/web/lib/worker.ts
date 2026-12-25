// The service worker (public/sw.js), which keeps the app's pages and the server's answers on this device.

/** The pages kept for opening offline. */
const PAGES = ['/dashboard', '/planner', '/courses', '/library', '/progress', '/notifications', '/settings'];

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
  sw.postMessage({ type: 'warm', pages: PAGES }, [port2]);
  const all = await Promise.race([answer, late(ms)]);
  port1.close();
  return all === true;
}

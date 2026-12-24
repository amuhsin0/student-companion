'use client';

// Push notifications on this phone or computer. There are two ways:
//   - In ZANORA's Android app (1.3 and newer) they are the app's own: it asks Android's permission, gives its address to the
//     API with a ticket from here, and draws what arrives (android/native). No browser takes part.
//   - Anywhere else the browser's: asks its permission, registers the device with the API, and the service worker
//     (public/sw.js) shows what arrives.
// Either is forgotten again when turned off or on sign-out.
import { appPush, appShowsNow, askAppForPush } from './alarm';
import { api, API_URL } from './auth';
import { getMe } from './me';

/** 'app-blocked': Android holds the app's notifications back. 'asking': the app is asking the person now. */
export type PushState = 'loading' | 'unsupported' | 'not-set-up' | 'blocked' | 'app-blocked' | 'asking' | 'on' | 'off';

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;

/** The browser's form of the API's public key. */
function keyBytes(base64url: string) {
  const s = atob(base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration('/')) ?? navigator.serviceWorker.register('/sw.js');
}

const serverKey = () => api<{ publicKey: string | null }>('/push/key').then((r) => r.publicKey);

// ---- The Android app's own -------------------------------------------------------------------------

interface AppState { on: boolean; endpoint: string | null; at: string | null }
const appState = (device: string) => api<AppState>(`/push/app/${device}`);
/** Whose notifications the app on this phone shows, to put things right when Google gives the phone a new address. */
const APP_ON_KEY = 'zanora-app-push';
/** Browsers open the app only just after a tap, so what it needs is fetched before. A ticket is good for 15 minutes. */
let ready: { device: string; key: string; ticket: string; before: string | null; until: number } | null = null;

async function prepare(device: string): Promise<{ key: string | null; state: AppState }> {
  const [key, state] = await Promise.all([serverKey(), appState(device)]);
  ready = null;
  if (key) {
    const { ticket } = await api<{ ticket: string }>('/push/app/ticket', { method: 'POST', body: JSON.stringify({ device }) });
    ready = { device, key, ticket, before: state.at, until: Date.now() + 10 * 60_000 };
  }
  return { key, state };
}

/** Opens the app, which asks. appAnswer() then says how it went. */
async function askApp(device: string, names: Record<string, string>): Promise<PushState> {
  if (ready?.device !== device || ready.until < Date.now()) await prepare(device);
  if (!ready) return 'not-set-up';
  askAppForPush({ api: new URL(API_URL, window.location.origin).href.replace(/\/$/, ''), server: ready.key, ticket: ready.ticket, names });
  return 'asking';
}

/**
 * Waits for the person's answer to Android, or for them to come back from its settings. Gives up once they have been back on
 * this page for a while and the app has not reported.
 */
export async function appAnswer(stopped: () => boolean): Promise<PushState> {
  const device = appPush()?.device;
  const before = ready?.before ?? null;
  for (let here = 0, i = 1; device && here < 9 && i < 600 && !stopped(); i++) {
    await new Promise((done) => setTimeout(done, 1000));
    const back = document.visibilityState === 'visible' && document.hasFocus();
    if (back) here++;
    else if (i % 4) continue;
    const s = await appState(device).catch(() => null);
    if (!s?.on || s.at === before) continue;
    appShowsNow();
    remember(await getMe<{ user: { id: string } }>().then((m) => m.user.id).catch(() => null));
    // What this browser showed for ZANORA until now comes from the app.
    await forgetBrowser();
    return 'on';
  }
  return pushState();
}

function remember(userId: string | null) {
  try {
    if (userId) localStorage.setItem(APP_ON_KEY, userId);
    else localStorage.removeItem(APP_ON_KEY);
  } catch {
    // Private browsing: a new address then has to be turned on again.
  }
}

/**
 * Run when the app opens. If the app shows this person's notifications and they were also turned on in the phone's browser, they
 * stop there: nothing should come twice. And Google sometimes gives a phone a new address, which the API must know.
 */
export async function refreshAppPush() {
  const app = appPush();
  if (!app?.address || !app.shows) return;
  const [me, state] = await Promise.all([getMe<{ user: { id: string } }>().then((m) => m.user.id), appState(app.device)]);
  if (state.on) {
    remember(me);
    await forgetBrowser();
  } else if (localStorage.getItem(APP_ON_KEY) !== me) return;
  if (state.endpoint === app.address.endpoint) return;
  await api('/push/subscriptions', { method: 'POST', body: JSON.stringify({ ...app.address, device: app.device }) });
}

// ---- Either way --------------------------------------------------------------------------------------

export async function pushState(): Promise<PushState> {
  const app = appPush();
  if (app) {
    const { key, state } = await prepare(app.device);
    if (!key) return 'not-set-up';
    if (state.on) return app.shows ? 'on' : 'app-blocked';
    return 'off';
  }
  if (!pushSupported()) return 'unsupported';
  if (!(await serverKey())) return 'not-set-up';
  if (Notification.permission === 'denied') return 'blocked';
  const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

/** Asks permission and turns push on for this device. Returns the new state. The names are for Android's own settings. */
export async function turnPushOn(names: Record<string, string>): Promise<PushState> {
  const app = appPush();
  if (app) return askApp(app.device, names);
  const publicKey = await serverKey();
  if (!publicKey) return 'not-set-up';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an older key cannot be used; start again.
  const current = sub?.options.applicationServerKey;
  if (sub && current && btoa(String.fromCharCode(...new Uint8Array(current))) !== btoa(String.fromCharCode(...keyBytes(publicKey)))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const json = sub.toJSON();
  await api('/push/subscriptions', { method: 'POST', body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }) });
  return 'on';
}

/** Turns push off for this device. */
export async function turnPushOff(): Promise<PushState> {
  await forgetThisDevice();
  return 'off';
}

/** Removes this device from the signed-in account. Never throws. */
export async function forgetThisDevice() {
  const app = appPush();
  remember(null);
  if (app) await api('/push/subscriptions', { method: 'DELETE', body: JSON.stringify({ device: app.device }) }).catch(() => {});
  await forgetBrowser();
}

/** The same for what the browser itself shows: also stops its subscription. */
async function forgetBrowser() {
  try {
    if (!pushSupported()) return;
    const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription();
    if (!sub) return;
    await api('/push/subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
    await sub.unsubscribe();
  } catch {
    // Nothing to do: the device is forgotten by the API the next time a push to it fails.
  }
}

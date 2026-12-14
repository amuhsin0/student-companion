'use client';

// Push notifications on this phone or computer: asks the browser's permission, registers the device with the API,
// and forgets it again when turned off or on sign-out. The service worker (public/sw.js) shows what arrives.
import { api } from './auth';

export type PushState = 'loading' | 'unsupported' | 'not-set-up' | 'blocked' | 'on' | 'off';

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

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const { publicKey } = await api<{ publicKey: string | null }>('/push/key');
  if (!publicKey) return 'not-set-up';
  if (Notification.permission === 'denied') return 'blocked';
  const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

/** Asks permission and turns push on for this device. Returns the new state. */
export async function turnPushOn(): Promise<PushState> {
  const { publicKey } = await api<{ publicKey: string | null }>('/push/key');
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

/** Removes this device from the signed-in account and stops the browser's subscription. Never throws. */
export async function forgetThisDevice() {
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

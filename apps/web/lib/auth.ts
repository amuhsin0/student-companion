// The access token lives only in memory; the refresh token is an httpOnly cookie
// the browser sends to the API's /auth routes, which this code never sees.
import { atOnce, canView, changing, connectChanges, save, view } from './changes';
import { API_URL, isOffline, isOfflineError, offlineError, SAVED_HEADER, setOffline } from './network';
import { savedUser } from './offline-store';
import { pendingIn, realIds } from './pending-ids';
import { reportProblem } from './report';

export { API_URL };

export interface SessionUser {
  id: string;
  email: string;
  displayName: string | null;
  isPlatformOwner: boolean;
  /** The app language saved on the account (en, ar, ckb or kmr); null until one is chosen. */
  locale?: string | null;
}

let accessToken: string | null = null;

/** Whether this page has signed in (it holds an access token). */
export const signedIn = () => accessToken !== null;
let out = false;
/** Whether the server has said, since this page was opened, that nobody is signed in here. */
export const knownSignedOut = () => out;
let pending: Promise<SessionUser | null> | null = null;
let mfaHandler: (() => Promise<boolean>) | null = null;
let mfaPending: Promise<boolean> | null = null;

/** Uses an access token the API returned (after an authenticator code, it says the second step was passed). */
export function adoptAccessToken(token: string) {
  accessToken = token;
}

/**
 * Registers what to do when an admin action needs an authenticator code: ask for it and resolve true once entered.
 * The request is then sent again. Returns a function that unregisters it.
 */
export function onMfaRequired(handler: () => Promise<boolean>) {
  mfaHandler = handler;
  return () => {
    if (mfaHandler === handler) mfaHandler = null;
  };
}

/**
 * Runs fn while no other tab of this site is refreshing. The refresh cookie can be used once: if two tabs sent the same one,
 * the API would take the second for a stolen copy and sign out every device. Waiting lets the second tab send the new cookie
 * the first one received.
 */
function oneTabAtATime<T>(fn: () => Promise<T>): Promise<T> {
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('sc-refresh', fn) : fn();
}

/**
 * Gets a fresh access token from the refresh cookie. Null means signed out. Throws an offline error (see lib/network.ts)
 * when the server could not be reached or could not answer: that is not being signed out, and the app then opens with what
 * this device saved. The request is never cut short: an answer lost on the way leaves a used cookie, which the API accepts only
 * while its replacement was never used.
 */
export function refreshSession(): Promise<SessionUser | null> {
  pending ??= oneTabAtATime(async () => {
    const ask = async () => {
      try {
        return await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include' });
      } catch (e) {
        setOffline(true);
        throw offlineError(e);
      }
    };
    let r = await ask();
    // Too many requests is not being signed out: wait as asked (up to 10 seconds) and try again, at most twice.
    for (let tries = 0; r.status === 429 && tries < 2; tries++) {
      const wait = Math.min(10, Number(r.headers.get('retry-after')) || 5);
      await new Promise((done) => setTimeout(done, wait * 1000));
      r = await ask();
    }
    // Only 401 is the server saying that nobody is signed in. Anything else (a gateway refusing or failing, say) says nothing about it.
    if (!r.ok && r.status !== 401) {
      setOffline(true);
      throw offlineError(new Error(`API ${r.status}`));
    }
    setOffline(false);
    out = !r.ok;
    if (!r.ok) {
      accessToken = null;
      return null;
    }
    const body = (await r.json()) as { accessToken: string; expiresIn: number; user: SessionUser };
    accessToken = body.accessToken;
    // Renew a minute before it runs out (offline, the next request after the connection is back renews it).
    setTimeout(() => void refreshSession().catch(() => {}), Math.max(30, body.expiresIn - 60) * 1000);
    return body.user;
  }).finally(() => {
    pending = null;
  });
  return pending;
}

/** An answer's data. "Done, nothing to send back" (204) has none. */
async function dataOf(r: Response): Promise<unknown> {
  const text = r.status === 204 ? '' : await r.text();
  return text ? (JSON.parse(text) as unknown) : undefined;
}

/**
 * Calls the API as the signed-in user, in a university when universityId is given. Without the internet, a change to the
 * person's own study data waits on this device and is answered as the server would (lib/changes.ts), and what is read has
 * the waiting changes in it. `queue: false`: fail instead. `quick`: what this device has is answered at once, and the server
 * asked meanwhile; the caller must read again when it says something else (useSynced).
 */
export async function api<T>(path: string, init: RequestInit & { universityId?: string; queue?: boolean; quick?: boolean } = {}): Promise<T> {
  const { queue, quick, ...rest } = init;
  const uni = init.universityId;
  const method = (init.method ?? 'GET').toUpperCase();
  const body = init.body ?? undefined;
  if (queue === false || typeof window === 'undefined' || (body !== undefined && typeof body !== 'string')) {
    const now = async () => dataOf(await apiResponse(path, rest));
    return (await (method === 'GET' || !uni ? now() : changing(method, path, now))) as T;
  }
  if (method !== 'GET') return (await save(method, path, uni, body, async (p, b) => dataOf(await apiResponse(p, { ...rest, body: b })))) as T;
  const at = realIds(path);
  if (quick && uni) {
    const had = await atOnce(at, uni);
    if (had !== undefined) return had as T;
  }
  const sent = performance.now();
  if (!uni) return (await dataOf(await apiResponse(at, rest))) as T;
  if (!canView(at)) {
    const r = await apiResponse(at, rest);
    return (await view(at, uni, await dataOf(r), r.headers.has(SAVED_HEADER), sent)) as T;
  }
  try {
    // Something made offline that the server does not have yet: only this device can show it.
    if (pendingIn(at)) throw offlineError();
    const r = await apiResponse(at, rest);
    return (await view(at, uni, await dataOf(r), r.headers.has(SAVED_HEADER), sent)) as T;
  } catch (e) {
    const made = isOfflineError(e) ? await view(at, uni, undefined, true) : undefined;
    if (made === undefined) throw e;
    return made as T;
  }
}

/**
 * The app opens before its sign-in is renewed (components/auth-provider.tsx). What it asks for meanwhile waits for that, and not
 * for longer than a server takes that answers at all.
 */
async function renewed(): Promise<void> {
  if (accessToken || isOffline() || !savedUser()) return;
  const out = await Promise.race([refreshSession().then((u) => !u, () => false), new Promise<false>((done) => setTimeout(() => done(false), 8000))]);
  // Signed out since: the sign-in page is on its way.
  if (out) throw Object.assign(new Error('API 401'), { status: 401, body: null });
}

/** As api(), but returns the response itself (for downloads). A FormData body is sent as multipart. */
export async function apiResponse(path: string, init: RequestInit & { universityId?: string } = {}): Promise<Response> {
  await renewed();
  const send = async (more?: Record<string, string>) => {
    let r: Response;
    try {
      r = await fetch(`${API_URL}${path}`, {
        ...init,
        headers: {
          ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
          ...(init.universityId ? { 'x-university-id': init.universityId } : {}),
          ...init.headers,
          ...more,
        },
      });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
      // The request could not be sent at all, and this device had no saved answer for it.
      setOffline(true);
      throw offlineError(e);
    }
    // An answer the service worker gave from what this device saved means the server is out of reach.
    setOffline(r.headers.has(SAVED_HEADER));
    return r;
  };
  let r = await send();
  if (r.status === 401) {
    try {
      if (await refreshSession()) r = await send();
    } catch (e) {
      // The connection went while the sign-in was being renewed: what this device saved, if it did (public/sw.js).
      const saved = (init.method ?? 'GET').toUpperCase() === 'GET' ? await send({ [SAVED_HEADER]: '1' }).catch(() => null) : null;
      if (!saved?.headers.has(SAVED_HEADER)) throw e;
      r = saved;
    }
  }
  if (r.status === 403 && mfaHandler && !path.startsWith('/me/mfa')) {
    const body = (await r.clone().json().catch(() => null)) as { code?: string } | null;
    if (body?.code === 'mfa_required') {
      // Several requests can ask at once; ask the person only once.
      mfaPending ??= mfaHandler().finally(() => (mfaPending = null));
      if (await mfaPending) r = await send();
    }
  }
  if (!r.ok) {
    const body: unknown = await r.json().catch(() => null);
    // Not the API's own answer: the server was stopped partway, such as for taking too long, so it could not note this itself.
    if (r.status >= 500 && body === null) reportProblem({ name: `Server stopped (${r.status})`, message: 'The server gave no answer of its own' }, `${init.method ?? 'GET'} ${path}`);
    throw Object.assign(new Error(`API ${r.status}`), { status: r.status, body });
  }
  return r;
}

/**
 * Signs out on the server. Returns false, changing nothing, when the server cannot be reached: the session would then live
 * on in its cookie, so signing out needs the internet.
 */
export async function signOut(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setOffline(true);
    return false;
  }
  // First of all: the phone is reached only in the tap that asks for this.
  await import('./alarm').then((m) => m.clearWidget()).catch(() => {});
  // Stop pushes to this device for the person signing out (while they are still signed in to ask).
  if (accessToken) await import('./push').then((m) => m.forgetThisDevice()).catch(() => {});
  try {
    await fetch(`${API_URL}/auth/logout`, { method: 'POST', credentials: 'include' });
  } catch {
    setOffline(true);
    return false;
  }
  accessToken = null;
  out = true;
  return true;
}

if (typeof window !== 'undefined') connectChanges(apiResponse, API_URL);

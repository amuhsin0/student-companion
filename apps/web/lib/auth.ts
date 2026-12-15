// The access token lives only in memory; the refresh token is an httpOnly cookie
// the browser sends to the API's /auth routes, which this code never sees.
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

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

/** Gets a fresh access token from the refresh cookie. Null means signed out. */
export function refreshSession(): Promise<SessionUser | null> {
  pending ??= oneTabAtATime(async () => {
    try {
      let r = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include' });
      // Too many requests is not being signed out: wait as asked (up to 10 seconds) and try again, at most twice.
      for (let tries = 0; r.status === 429 && tries < 2; tries++) {
        const wait = Math.min(10, Number(r.headers.get('retry-after')) || 5);
        await new Promise((done) => setTimeout(done, wait * 1000));
        r = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include' });
      }
      if (!r.ok) {
        accessToken = null;
        return null;
      }
      const body = (await r.json()) as { accessToken: string; expiresIn: number; user: SessionUser };
      accessToken = body.accessToken;
      // Renew a minute before it runs out.
      setTimeout(() => void refreshSession(), Math.max(30, body.expiresIn - 60) * 1000);
      return body.user;
    } catch {
      return null;
    }
  }).finally(() => {
    pending = null;
  });
  return pending;
}

/** Calls the API as the signed-in user, in a university when universityId is given. */
export async function api<T>(path: string, init: RequestInit & { universityId?: string } = {}): Promise<T> {
  const r = await apiResponse(path, init);
  // "Done, nothing to send back" (204) has no body to read.
  const text = r.status === 204 ? '' : await r.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** As api(), but returns the response itself (for downloads). A FormData body is sent as multipart. */
export async function apiResponse(path: string, init: RequestInit & { universityId?: string } = {}): Promise<Response> {
  const send = () =>
    fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        ...(init.universityId ? { 'x-university-id': init.universityId } : {}),
        ...init.headers,
      },
    });
  let r = await send();
  if (r.status === 401 && (await refreshSession())) r = await send();
  if (r.status === 403 && mfaHandler && !path.startsWith('/me/mfa')) {
    const body = (await r.clone().json().catch(() => null)) as { code?: string } | null;
    if (body?.code === 'mfa_required') {
      // Several requests can ask at once; ask the person only once.
      mfaPending ??= mfaHandler().finally(() => (mfaPending = null));
      if (await mfaPending) r = await send();
    }
  }
  if (!r.ok) throw Object.assign(new Error(`API ${r.status}`), { status: r.status, body: await r.json().catch(() => null) });
  return r;
}

export async function signOut() {
  // Stop pushes to this device for the person signing out (while they are still signed in to ask).
  if (accessToken) await import('./push').then((m) => m.forgetThisDevice()).catch(() => {});
  await fetch(`${API_URL}/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {});
  accessToken = null;
}

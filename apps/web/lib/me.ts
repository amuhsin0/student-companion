'use client';

// The signed-in person's account and memberships (GET /me), fetched once per visit and shared by every screen.
import { api } from './auth';
import { accountAtOnce } from './changes';

interface MeBase { memberships: { role: string; university: { id: string; kind?: string } }[] }

let mePromise: Promise<unknown> | null = null;
let asked = 0;

/** What this device has of the account, or the server's answer. A newer one, if it is another, takes its place (see useSynced). */
async function first(): Promise<unknown> {
  const mine = ++asked;
  const had = await accountAtOnce((now) => { if (asked === mine) mePromise = Promise.resolve(now); });
  return had ?? api('/me');
}

/** The /me answer. Pass fresh after changing the account (a new name, say) to fetch it again. */
export function getMe<T = MeBase>(fresh = false): Promise<T> {
  if (fresh) {
    mePromise = null;
    asked++;
  }
  mePromise ??= (fresh ? api('/me') : first()).catch((e) => {
    mePromise = null;
    throw e;
  });
  return mePromise as Promise<T>;
}

/** Forget the cached account, after signing out. */
export function forgetMe() {
  mePromise = null;
  asked++;
}

/** The current university's id (the first membership), or null when there is none or it could not be loaded. */
export function currentUniversity(): Promise<string | null> {
  return getMe<MeBase>()
    .then((m) => m.memberships[0]?.university.id ?? null)
    .catch(() => null);
}

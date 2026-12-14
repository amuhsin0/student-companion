'use client';

// The signed-in person's account and memberships (GET /me), fetched once per visit and shared by every screen.
import { api } from './auth';

interface MeBase { memberships: { role: string; university: { id: string; kind?: string } }[] }

let mePromise: Promise<unknown> | null = null;

/** The /me answer. Pass fresh after changing the account (a new name, say) to fetch it again. */
export function getMe<T = MeBase>(fresh = false): Promise<T> {
  if (fresh) mePromise = null;
  mePromise ??= api<T>('/me').catch((e) => {
    mePromise = null;
    throw e;
  });
  return mePromise as Promise<T>;
}

/** Forget the cached account, after signing out. */
export function forgetMe() {
  mePromise = null;
}

/** The current university's id (the first membership), or null when there is none or it could not be loaded. */
export function currentUniversity(): Promise<string | null> {
  return getMe<MeBase>()
    .then((m) => m.memberships[0]?.university.id ?? null)
    .catch(() => null);
}

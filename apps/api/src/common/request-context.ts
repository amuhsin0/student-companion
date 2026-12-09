import { AsyncLocalStorage } from 'node:async_hooks';
import type { Role } from '@sc/schemas';

/** Filled in by the guards for each request and read by the database and audit services. */
export interface RequestContext {
  userId?: string;
  email?: string;
  platformOwner?: boolean;
  /** The sign-in used two factors (from the identity provider's amr claim). */
  mfa?: boolean;
  /** The session this access token belongs to. */
  sessionId?: string;
  universityId?: string;
  roles?: { role: Role; departmentId: string | null }[];
  /** The university is a personal space, owned by the signed-in user. */
  personal?: boolean;
  ip?: string;
  userAgent?: string;
}

export const als = new AsyncLocalStorage<RequestContext>();

export function ctx(): RequestContext {
  const store = als.getStore();
  if (!store) throw new Error('No request context: is RequestContextMiddleware installed?');
  return store;
}

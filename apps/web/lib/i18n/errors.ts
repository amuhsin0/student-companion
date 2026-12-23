import { isOfflineError } from '../network';
import type { Lang } from './config';
import type { Messages } from './messages/en';

/**
 * A failed API call in words the reader understands. The API answers in English: its messages are translated where this
 * app knows them; any other message shows as is in English and as a general "something went wrong" in other languages.
 */
export function errorText(t: Messages, lang: Lang, e: unknown): string {
  if (isOfflineError(e)) return t.errors.offline;
  const body = (e as { body?: { code?: unknown; message?: unknown; issues?: { path?: string; message?: string }[] } } | null)?.body;
  if (body?.code === 'rate_limited') return t.errors.rateLimited;
  if (Array.isArray(body?.issues) && body.issues.length) {
    return lang === 'en' ? body.issues.map((i) => `${i.path ? i.path + ': ' : ''}${i.message ?? ''}`).join('; ') : t.errors.form;
  }
  if (typeof body?.message === 'string') {
    const known = Object.hasOwn(t.errors.server, body.message) ? t.errors.server[body.message] : undefined;
    return known ?? (lang === 'en' ? body.message : t.errors.generic);
  }
  return t.errors.generic;
}

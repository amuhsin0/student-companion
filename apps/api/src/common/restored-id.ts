import { createHash } from 'node:crypto';

/**
 * The id a row from a backup gets when it is put back and its own id is not there any more. Always the same for the same
 * person, space and row, so restoring a backup twice adds nothing the second time; and never one somebody else's row has,
 * even when the backup goes into another account.
 */
export function restoredId(who: { userId: string; universityId: string }, id: string): string {
  const h = createHash('sha256').update(`${who.universityId}:${who.userId}:${id}`).digest('hex');
  // Version 8 (custom) and the standard variant, so it is a valid UUID.
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${((parseInt(h[16]!, 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

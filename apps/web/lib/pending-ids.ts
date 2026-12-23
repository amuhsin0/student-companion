// Ids for what was made without the internet. Something added offline gets an id of this device's own ("pending-…"). Once the
// server has it, the server's id is noted here, so a screen still holding the old one goes on working: every request is
// put into the server's ids before it is sent (lib/auth.ts). The notes are kept until the person signs out.

export const PENDING_PREFIX = 'pending-';
const PENDING = /pending-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const NOTES = 'zanora-ids';

export const isPendingId = (id: string) => id.startsWith(PENDING_PREFIX);
export const newPendingId = () => PENDING_PREFIX + crypto.randomUUID();

let read: { raw: string | null; ids: Record<string, string> } = { raw: null, ids: {} };
function notes(): Record<string, string> {
  let raw: string | null = null;
  try {
    raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(NOTES);
  } catch { /* Not kept here: what was read before still holds. */ return read.ids; }
  // Read again only when it changed (another tab can add to it).
  if (raw !== read.raw) {
    try {
      read = { raw, ids: raw ? (JSON.parse(raw) as Record<string, string>) : {} };
    } catch {
      read = { raw, ids: {} };
    }
  }
  return read.ids;
}

/** The server's id for something made offline, once it has one; any other id as it is. */
export const realId = (id: string): string => (isPendingId(id) ? notes()[id] ?? id : id);

/** A request's address or body with every id the server has given put in. */
export function realIds(text: string): string {
  if (!text.includes(PENDING_PREFIX)) return text;
  const ids = notes();
  return text.replace(PENDING, (id) => ids[id] ?? id);
}

/** The first id in an address or body that the server does not know yet, or null. */
export const pendingIn = (text: string): string | null => realIds(text).match(PENDING)?.[0] ?? null;

/** Every id the server has given to something made offline. */
export const takenIds = (): Set<string> => new Set(Object.values(notes()));

export function rememberId(pending: string, real: string): void {
  const ids = { ...notes(), [pending]: real };
  const raw = JSON.stringify(ids);
  try {
    localStorage.setItem(NOTES, raw);
    read = { raw, ids };
  } catch {
    // Known until the app closes, then.
    read = { raw: read.raw, ids };
  }
}

export function forgetIds(): void {
  read = { raw: null, ids: {} };
  try {
    localStorage.removeItem(NOTES);
  } catch { /* Nothing kept. */ }
}

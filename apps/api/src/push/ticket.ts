import { createHmac, timingSafeEqual } from 'node:crypto';

/** Long enough to answer Android's question or find the switch in its settings. */
const LIFE_MS = 15 * 60_000;

const sign = (secretKey: string, text: string) => {
  const key = createHmac('sha256', Buffer.from(secretKey, 'base64')).update('app-push-ticket').digest();
  return createHmac('sha256', key).update(text).digest('base64url');
};

/**
 * Lets the Android app, which is not signed in itself, save this one phone for this one person, for some minutes. The page
 * gets it as the signed-in person and hands it to the app.
 */
export function makeTicket(secretKey: string, userId: string, device: string, now = Date.now()) {
  const text = `${userId}.${device}.${now + LIFE_MS}`;
  return `${text}.${sign(secretKey, text)}`;
}

/** Who and which phone it is for, or null when it is false or too old. */
export function readTicket(secretKey: string, ticket: string, now = Date.now()) {
  const m = /^(([\da-f-]{36})\.([\w-]{16,64})\.(\d{13}))\.([\w-]{43})$/.exec(ticket);
  if (!m) return null;
  const a = Buffer.from(m[5]!);
  const b = Buffer.from(sign(secretKey, m[1]!));
  if (a.length !== b.length || !timingSafeEqual(a, b) || Number(m[4]) < now) return null;
  return { userId: m[2]!, device: m[3]! };
}

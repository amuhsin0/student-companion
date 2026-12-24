import type { Request } from 'express';

/** A damaged cookie counts as no cookie, so the person can sign in again instead of getting a server error. */
function decode(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decode(part.slice(i + 1).trim());
  }
  return undefined;
}

// The app language each person chose, read from their account. With none chosen, English.
import type { Tx } from '@sc/db';
import { isLang, type Lang } from '@sc/planner';

export async function langOf(tx: Tx, userId: string): Promise<Lang> {
  const u = await tx.user.findUnique({ where: { id: userId }, select: { locale: true } });
  return isLang(u?.locale) ? u.locale : 'en';
}

/** Each person's language. Course staff can read the people in their university, so the people they write to. */
export async function langsOf(tx: Tx, userIds: string[]): Promise<Map<string, Lang>> {
  const rows = await tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, locale: true } });
  return new Map(rows.map((r) => [r.id, isLang(r.locale) ? r.locale : 'en']));
}

/** Which way a text reads: from the right if there is Arabic or Kurdish in it, also when it starts with an English course name. */
export const dirOf = (text: string): 'rtl' | 'ltr' => (/[\u0591-\u07ff\ufb1d-\ufdfd\ufe70-\ufefc]/.test(text) ? 'rtl' : 'ltr');

/** For phones, which go by the first letter: each line that reads from the right starts with an invisible mark that says so. */
export const withSide = (text: string) => text.split('\n').map((line) => (dirOf(line) === 'rtl' ? `\u200f${line}` : line)).join('\n');

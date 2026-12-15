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

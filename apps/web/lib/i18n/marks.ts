/**
 * Arabic vowel marks (harakat): shadda, tanwin, fatha, damma, kasra, sukun and the rest.
 * Speda, the app's Arabic and Kurdish font, has no glyphs for them. The browser then borrows the marked letter from
 * another font, which breaks the word apart, so no text may reach Speda with a mark in it.
 */
export const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/;

const ALL_MARKS = new RegExp(MARKS.source, 'g');

/** The same messages without vowel marks. They are optional in Arabic, and apps and newspapers usually leave them out. */
export function withoutMarks<T>(messages: T): T {
  if (typeof messages === 'string') return messages.replace(ALL_MARKS, '') as T;
  if (Array.isArray(messages)) return messages.map(withoutMarks) as T;
  if (messages && typeof messages === 'object') return Object.fromEntries(Object.entries(messages).map(([k, v]) => [k, withoutMarks(v)])) as T;
  return messages;
}

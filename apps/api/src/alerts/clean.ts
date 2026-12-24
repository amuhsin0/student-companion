// Turns an error into something safe to save and email: what broke and where in the code, without anything a person wrote or
// anything that says who they are. Error messages can quote what was being saved (Prisma prints whole rows, JSON.parse the
// text it was given), so whatever is quoted goes, unless it is plainly a name from the code or the database.
import { createHash } from 'node:crypto';

export type Source = 'server' | 'background' | 'website';

export interface Problem {
  source: Source;
  /** The kind of error, such as TypeError. */
  name: string;
  message: string;
  /** Where it happened: a route ("PATCH /planner/topics/:id"), a job ("Planner") or a page ("/courses"). */
  place: string;
  /** Lines of code it came through, and the kind of phone or computer for the website. */
  detail: string;
}

const GONE = '[...]';
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 3)}...` : s);

/** One line of a message without what people wrote, addresses, links, ids and long numbers. */
export function clean(text: string, max = 300): string {
  // A message can hold a whole note: only its start is looked at. A quote that is cut off there goes up to the end.
  const s = text
    .slice(0, 2000)
    .replace(/[“«][\s\S]*(?:[”»]|$)/g, GONE)
    // ZANORA's own errors are in English, so Arabic and Kurdish (and any other script) is something a person wrote.
    .replace(/[^\x20-\x7e]+/g, GONE)
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[link]')
    .replace(/[^\s@<>"'`(),;:]+@[^\s@<>"'`(),;:]+/g, '[email]')
    // Names from the code and the database lose their quotes and stay; everything else in quotes goes, up to the last quote.
    .replace(/\b(relation|column|constraint|table|function|index|type|role|schema) "([a-z_][a-z0-9_]{0,62})"/g, '$1 $2')
    .replace(/`([\w.$]{1,60}(?:\(\))?)`/g, '$1')
    .replace(/(?<!\w)'([\w.$-]{1,40})'(?!\w)/g, '$1')
    .replace(/"[\s\S]*"/g, GONE)
    .replace(/`[\s\S]*`/g, GONE)
    .replace(/(?<!\w)'[\s\S]*'(?!\w)/g, GONE)
    .replace(/(?:["`]|(?<!\w)')[\s\S]*$/, GONE)
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}\b/gi, '[id]')
    .replace(/\b(?=[\w-]*\d)[\w-]{20,}\b/g, '[id]')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[ip]')
    .replace(/\d{5,}/g, '[number]')
    .replace(/(?:\[\.\.\.\]\s*){2,}/g, `${GONE} `)
    .replace(/\s+/g, ' ')
    .trim();
  return cut(s, max);
}

/** The line of a message that says what went wrong: Prisma's is the last, after the code and the values it was called with. */
function headline(message: string) {
  const lines = message.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return (/^Invalid `/.test(lines[0] ?? '') ? lines.at(-1) : lines[0]) ?? '';
}

/** "saveNote (library.service.js:88)" for each line of a stack: names from the code only, never folders, addresses or values. */
export function frames(stack: string | undefined, max = 6): string[] {
  const own: string[] = [];
  const others: string[] = [];
  for (const line of (stack ?? '').split('\n')) {
    const at = /([\w.$-]{1,80}\.(?:[cm]?[jt]sx?))(?:\?[^:\s]*)?:(\d{1,7})(?::(\d{1,7}))?\)?\s*$/.exec(line);
    if (!at) continue;
    const fn = /^\s*at (?:async )?(?:new )?([\w.$<>]{1,60})(?: \[as [\w.$]+\])? \(/.exec(line) ?? /^\s*([\w.$<>/]{1,60})@/.exec(line);
    // The website's code is one long line, so there the column says where.
    const where = `${at[1]}:${at[2]}${at[2] === '1' && at[3] ? `:${at[3]}` : ''}`;
    (/node_modules|node:/.test(line) ? others : own).push(fn ? `${fn[1]} (${where})` : where);
  }
  return (own.length ? own : others).slice(0, max);
}

/** A page or an address, without what comes after "?" and with ids taken out. */
export function cleanPlace(place: string): string {
  const s = place.split(/[?#]/)[0]!.replace(/[^\w\-./:*{} ]+/g, '');
  return cut(s.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22}\b/gi, ':id').replace(/\b(?=[\w-]*\d)[\w-]{20,}\b/g, ':id').replace(/\d{5,}/g, ':n'), 160) || '/';
}

/** "Android, Chrome 143" from what a browser says about itself. */
export function device(userAgent: string | undefined): string {
  const ua = userAgent ?? '';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const b = ([['Samsung Internet', /SamsungBrowser\/(\d+)/], ['Edge', /Edg(?:A|iOS)?\/(\d+)/], ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/], ['Chrome', /(?:Chrome|CriOS)\/(\d+)/], ['Safari', /Version\/(\d+)[\d.]* .*Safari/]] as const)
    .map(([name, re]) => [name, re.exec(ua)?.[1]] as const)
    .find(([, v]) => v);
  return [os, b ? `${b[0]} ${b[1]}` : ''].filter(Boolean).join(', ');
}

export function describe(source: Source, error: unknown, place: string, about = ''): Problem {
  const e = (typeof error === 'object' && error !== null ? error : { message: String(error) }) as { name?: unknown; message?: unknown; stack?: unknown; code?: unknown };
  const code = typeof e.code === 'string' && /^[\w-]{1,30}$/.test(e.code) ? ` ${e.code}` : '';
  const name = (typeof e.name === 'string' && e.name.replace(/[^\w ().:-]+/g, '')) || 'Error';
  return {
    source,
    name: cut(`${name}${code}`, 100),
    message: clean(headline(String(e.message ?? ''))) || 'No message',
    place: cleanPlace(place),
    detail: cut([about, ...frames(typeof e.stack === 'string' ? e.stack : undefined)].filter(Boolean).join('\n'), 1000),
  };
}

/** The same problem has the same key, whatever numbers are in its message. */
export const keyOf = (p: Problem) =>
  createHash('sha256').update([p.source, p.name, p.message.replace(/\d+/g, '#'), p.place].join('|')).digest('hex').slice(0, 32);

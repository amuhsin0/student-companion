import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ZANORA's sounds are listed in three places, which must agree: the website, the Android app, and the files themselves. And the
// alarm list of the website (apps/web/lib/alarm.ts) as the Android app sees it, with sounds picked on the phone.

/* eslint-disable @typescript-eslint/no-explicit-any */
const root = path.resolve(import.meta.dirname, '../../..');
const web = (file: string): Promise<any> => import(/* @vite-ignore */ path.join(root, `apps/web/lib/${file}.ts`).replaceAll('\\', '/'));

describe('the sounds', () => {
  it('are the same in the website, the app and the files', async () => {
    const { RINGTONES, NOTICE_SOUNDS, SOUND_SET, inSet } = await web('sounds');
    const java = readFileSync(path.join(root, 'android/native/Sounds.java'), 'utf8');
    const inApp = (kind: string) => [...java.matchAll(new RegExp(`case (OWN|"(\\w+)"): return R\\.raw\\.${kind}_(\\w+);`, 'g'))].map((m) => {
      expect(m[2] ?? 'zanora').toBe(m[3]);
      return m[3];
    });
    expect(inApp('ring')).toEqual([...RINGTONES]);
    expect(inApp('notice')).toEqual([...NOTICE_SOUNDS]);
    expect(java).toContain(`static final int SET = ${SOUND_SET};`);
    // Those version 1.6 of the app had.
    expect([RINGTONES, NOTICE_SOUNDS].map((all) => all.filter((n: string) => inSet(n, 1)).sort())).toEqual([
      ['birds', 'classic', 'knock', 'rain', 'waves', 'zanora'], ['bird', 'bubbles', 'drop', 'wood', 'zanora'],
    ]);
    for (const file of [...RINGTONES.map((n: string) => ['ring', n]), ...NOTICE_SOUNDS.map((n: string) => ['notice', n])]) {
      expect(existsSync(path.join(root, `apps/web/public/sounds/${file.join('-')}.mp3`)), file.join('-')).toBe(true);
      expect(existsSync(path.join(root, `android/native/res/raw/${file.join('_')}.ogg`)), file.join('_')).toBe(true);
    }
  });

  it('fall back to ZANORA’s own for a name nobody knows', async () => {
    const { knownSound } = await web('sounds');
    expect(['birds', 'drop', 'phone', 'own-1a2b3c4d', 'own-../../x', undefined, 7].map((n) => knownSound('ring', n)))
      .toEqual(['birds', 'zanora', 'phone', 'own-1a2b3c4d', 'zanora', 'zanora', 'zanora']);
    expect(['birds', 'drop'].map((n) => knownSound('notice', n))).toEqual(['zanora', 'drop']);
  });
});

describe('the alarm list in the Android app', () => {
  const KEY = 'k'.repeat(22);
  let kept: Map<string, string>;
  let location: { href: string; hash: string; pathname: string; search: string; origin: string };
  let opened: { what: string; key: string; data: any }[];
  let lib: any;
  const own = (id: string, kind = 'ring') => ({ id, title: `Song ${id}`, kind });
  const list = () => JSON.parse(kept.get('zanora-alarms') ?? 'null');

  /** The app opens the page with a note, or adds one to the page that is open. */
  function note(extra: object) {
    const said = { v: 1, key: KEY, shows: true, rev: 0, alarms: [], sounds: { timer: 'zanora', notice: 'zanora' }, own: [], ...extra };
    location.hash = `#zanora=${Buffer.from(JSON.stringify(said)).toString('base64url')}`;
    return lib.readAppNote();
  }
  /** What the page has handed to the app since the last time, once it had the time to. */
  const handed = () => {
    vi.advanceTimersByTime(300);
    return opened.splice(0);
  };

  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00Z') });
    kept = new Map();
    opened = [];
    let href = 'https://zanora.test/dashboard?week=2';
    location = {
      hash: '', pathname: '/dashboard', search: '?week=2', origin: 'https://zanora.test',
      get href() { return href; },
      set href(to: string) {
        const at = new URL(to.replace(/^intent:/, 'https:').replace(/#Intent.*/, ''));
        opened.push({ what: at.hostname, key: at.searchParams.get('k')!, data: JSON.parse(at.searchParams.get('d')!) });
        href = 'https://zanora.test/dashboard?week=2';
      },
    };
    const window = { location, history: { state: null, replaceState: () => (location.hash = '') }, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true };
    vi.stubGlobal('window', window);
    vi.stubGlobal('navigator', { userActivation: { isActive: true } });
    vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' });
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
    vi.resetModules();
    lib = await web('alarm');
    lib.describeToPhone({ alarm: 'Alarm', stop: 'Stop', snooze: 'Snooze', missed: 'Missed' }, false, () => null);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('says which sound rings for each alarm, and which picked ones to keep', () => {
    expect(note({ own: [own('own-aaaaaaaa'), own('own-bbbbbbbb')] })).toBe(true);
    expect(location.hash).toBe('');
    lib.putAlarm({ time: '07:00', days: [], label: 'Up', sound: 'own-aaaaaaaa' });
    lib.putAlarm({ time: '08:00', days: [1], label: '', sound: 'rain' });
    const [sent] = handed();
    expect(sent).toMatchObject({ what: 'alarms', key: KEY, data: { own: ['own-aaaaaaaa'], sounds: { timer: 'zanora', notice: 'zanora' } } });
    expect(sent!.data.alarms.map((a: any) => [a.t, a.sound])).toEqual([['07:00', 'own-aaaaaaaa'], ['08:00', 'rain']]);
    expect(list().own.map((o: any) => o.id)).toEqual(['own-aaaaaaaa']);
    // An alarm that is switched off keeps its sound for when it is switched on again.
    lib.switchAlarm(list().alarms[0].id, false);
    expect(handed()[0]!.data).toMatchObject({ own: ['own-aaaaaaaa'], alarms: [{ t: '08:00' }] });
    lib.removeAlarm(list().alarms[0].id);
    expect(handed()[0]!.data.own).toEqual([]);
    expect(list().own).toEqual([]);
  });

  it('asks the app for a sound and uses the one that comes back', () => {
    note({});
    lib.pickInApp('notice', 'file', 'Notification sound');
    expect(handed()).toEqual([{ what: 'sound', key: KEY, data: { what: 'notice', from: 'file', title: 'Notification sound', back: '/dashboard?week=2' } }]);
    note({ own: [own('own-cccccccc', 'notice')], picked: { what: 'notice', id: 'own-cccccccc' } });
    expect(lib.soundFor('notice')).toBe('own-cccccccc');
    expect(handed()[0]!.data).toMatchObject({ sounds: { notice: 'own-cccccccc' }, own: ['own-cccccccc'] });
    // For an alarm it is the form's to use; the next new alarm starts from it.
    note({ rev: 1, own: [own('own-cccccccc', 'notice'), own('own-dddddddd')], picked: { what: 'alarm', id: 'own-dddddddd' } });
    expect([lib.soundFor('last'), lib.soundFor('timer'), handed()]).toEqual(['own-dddddddd', 'zanora', []]);
  });

  it('asks an app it thinks is old for a new note, and not one that is known', () => {
    note({ sounds: undefined, own: undefined });
    lib.askAppAgain();
    expect(handed()[0]!.data.back).toBe('/dashboard?week=2');
    note({});
    lib.putAlarm({ time: '07:00', days: [], label: '' });
    expect(handed()[0]!.data.back).toBeUndefined();
    // The person says it is a newer one than the page knows.
    lib.askAppAgain();
    expect(handed()[0]!.data.back).toBe('/dashboard?week=2');
  });

  it('brings the alarms and their sounds back when the website’s data was cleared', () => {
    note({ rev: 5, alarms: [{ id: 'a', t: '06:30', days: [0], label: 'Up', sound: 'own-eeeeeeee' }], sounds: { timer: 'waves', notice: 'wood' }, own: [own('own-eeeeeeee')] });
    expect(list()).toMatchObject({ rev: 5, alarms: [{ time: '06:30', sound: 'own-eeeeeeee' }], sounds: { timer: 'waves', notice: 'wood' }, own: [{ title: 'Song own-eeeeeeee' }] });
    expect(handed()).toEqual([]);
  });
});

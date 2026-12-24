import { DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from '@sc/schemas';
import { describe, expect, it } from 'vitest';
import { withSide } from '../src/common/lang.js';
import { GIVE_UP_AFTER, isQuiet, momentAt, nextDayStart, outlook, sortOut, type DueItem, type Facts, type Session, type Waiting } from '../src/notifications/rules.js';

// When reminders come and what is pushed, with nothing but these functions. Baghdad is UTC+3 all year.
const TZ = 'Asia/Baghdad';
const at = (local: string) => new Date(`${local}:00+03:00`);
const local = (d: Date | null) => (d ? new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(0, 16) : null);
const prefs = (p: Partial<NotificationPrefs> = {}): NotificationPrefs => ({ ...DEFAULT_NOTIFICATION_PREFS, ...p });

const exam = (over: Partial<DueItem> = {}): DueItem => ({ id: 'e1', kind: 'exam', date: '2027-01-20', changedAt: at('2027-01-01T12:00'), ...over });
const work = (over: Partial<DueItem> = {}): DueItem => ({ id: 'w1', kind: 'assignment', date: '2027-01-20', changedAt: at('2027-01-01T12:00'), ...over });
const session = (start: string, over: Partial<Session> = {}): Session => ({ date: '2027-01-10', start, minutes: 50, done: false, ...over });
const look = (now: string, f: Partial<Facts<DueItem, Session>> = {}) =>
  outlook({ now: at(now), timezone: TZ, prefs: prefs(), due: [], sessions: [], lastStudy: null, ignored: 0, ...f });
/** What would be written at this time. */
const written = (now: string, f: Partial<Facts<DueItem, Session>> = {}) => look(now, f).reminders.filter((r) => r.fresh).map((r) => r.key);

describe('time where the person is', () => {
  it('finds the moment of a local time, on days the clocks change too', () => {
    expect(momentAt(TZ, '2027-01-10', 9 * 60).toISOString()).toBe('2027-01-10T06:00:00.000Z');
    expect(momentAt('Europe/London', '2027-03-28', 9 * 60).toISOString()).toBe('2027-03-28T08:00:00.000Z');
    expect(momentAt('Europe/London', '2027-03-27', 9 * 60).toISOString()).toBe('2027-03-27T09:00:00.000Z');
    expect(momentAt('America/New_York', '2027-11-07', 9 * 60).toISOString()).toBe('2027-11-07T14:00:00.000Z');
    expect(momentAt('Not/AZone', '2027-01-10', 60).toISOString()).toBe('2027-01-10T01:00:00.000Z');
  });

  it('knows quiet hours that run past midnight, and ones that do not', () => {
    const night = { from: '22:00', to: '08:00' };
    expect([21 * 60 + 59, 22 * 60, 0, 7 * 60 + 59, 8 * 60].map((m) => isQuiet(m, night))).toEqual([false, true, true, true, false]);
    expect([12 * 60, 13 * 60, 14 * 60].map((m) => isQuiet(m, { from: '13:00', to: '14:00' }))).toEqual([false, true, false]);
    expect(isQuiet(3 * 60, null)).toBe(false);
    expect(local(nextDayStart(TZ, night, at('2027-01-10T23:00')))).toBe('2027-01-11T08:00');
    expect(local(nextDayStart(TZ, night, at('2027-01-10T03:00')))).toBe('2027-01-10T08:00');
    expect(local(nextDayStart(TZ, { from: '23:00', to: '10:30' }, at('2027-01-10T03:00')))).toBe('2027-01-10T10:30');
  });
});

describe('exam and assignment reminders', () => {
  it('come 7, 3 and 1 days before an exam at 09:00, and at no other time', () => {
    const due = [exam()];
    expect(written('2027-01-12T12:00', { due })).toEqual([]);
    expect(written('2027-01-13T08:59', { due })).toEqual([]);
    expect(written('2027-01-13T09:00', { due })).toEqual(['due:e1:2027-01-20:7']);
    expect(written('2027-01-14T09:00', { due })).toEqual([]);
    expect(written('2027-01-17T09:00', { due })).toEqual(['due:e1:2027-01-20:3']);
    expect(written('2027-01-18T09:00', { due })).toEqual([]);
    expect(written('2027-01-19T09:00', { due })).toEqual(['due:e1:2027-01-20:1']);
    expect(look('2027-01-20T09:00', { due }).reminders).toEqual([]);
  });

  it('come 3 and 1 days before an assignment', () => {
    const due = [work()];
    expect(written('2027-01-13T09:00', { due })).toEqual([]);
    expect(written('2027-01-17T09:30', { due })).toEqual(['due:w1:2027-01-20:3']);
    expect(written('2027-01-19T09:30', { due })).toEqual(['due:w1:2027-01-20:1']);
  });

  it('keep only the latest one, which holds until the day itself', () => {
    const [r, ...more] = look('2027-01-19T10:00', { due: [exam()] }).reminders;
    expect(more).toEqual([]);
    expect(r).toMatchObject({ key: 'due:e1:2027-01-20:1', days: 1 });
    expect(local(r!.expiresAt)).toBe('2027-01-20T00:00');
    // Missed on its day (no one was there to write it): not written a day late, but not taken back either.
    expect(look('2027-01-18T10:00', { due: [exam()] }).reminders).toMatchObject([{ key: 'due:e1:2027-01-20:3', fresh: false }]);
  });

  it('do not repeat what the student has just typed in', () => {
    expect(written('2027-01-19T10:00', { due: [exam({ changedAt: at('2027-01-19T09:59') })] })).toEqual([]);
    expect(written('2027-01-19T10:00', { due: [exam({ changedAt: at('2027-01-18T20:00') })] })).toEqual(['due:e1:2027-01-20:1']);
  });

  it('wait for quiet hours to end', () => {
    const f = { due: [exam()], prefs: prefs({ quiet: { from: '23:00', to: '10:00' } }) };
    expect(written('2027-01-19T09:30', f)).toEqual([]);
    expect(written('2027-01-19T10:00', f)).toEqual(['due:e1:2027-01-20:1']);
  });

  it('stop for the kinds that are turned off', () => {
    const due = [exam(), work()];
    expect(written('2027-01-19T10:00', { due, prefs: prefs({ exams: false }) })).toEqual(['due:w1:2027-01-20:1']);
    expect(written('2027-01-19T10:00', { due, prefs: prefs({ assignments: false }) })).toEqual(['due:e1:2027-01-20:1']);
    expect(written('2027-01-19T10:00', { due, prefs: prefs({ enabled: false }) })).toEqual([]);
  });

  it('say when to look again', () => {
    expect(local(look('2027-01-13T07:00', { due: [exam()] }).next)).toBe('2027-01-13T08:00'); // The day starts.
    expect(local(look('2027-01-13T08:00', { due: [exam()] }).next)).toBe('2027-01-13T09:00'); // Then the reminder.
    expect(local(look('2027-01-13T09:00', { due: [exam()] }).next)).toBe('2027-01-14T08:00');
    // The next routine one. The day before is urgent, and needs no place kept for it.
    expect(local(look('2027-01-13T08:00', { due: [exam()] }).nextDeadline)).toBe('2027-01-13T09:00');
    expect(look('2027-01-18T08:00', { due: [exam()] }).nextDeadline).toBeNull();
  });
});

describe('study reminders', () => {
  it('come 10 minutes before a session, or as long before as was chosen', () => {
    const sessions = [session('18:00')];
    expect(local(look('2027-01-10T12:00', { sessions }).next)).toBe('2027-01-10T17:50');
    expect(written('2027-01-10T17:49', { sessions })).toEqual([]);
    expect(written('2027-01-10T17:50', { sessions })).toEqual(['study:2027-01-10:18:00']);
    expect(written('2027-01-10T18:15', { sessions })).toEqual([]); // Too late to be of use.
    expect(local(look('2027-01-10T12:00', { sessions, prefs: prefs({ studyLead: 60 }) }).next)).toBe('2027-01-10T17:00');
    expect(written('2027-01-10T18:00', { sessions, prefs: prefs({ studyLead: 0 }) })).toEqual(['study:2027-01-10:18:00']);
    expect(written('2027-01-10T17:55', { sessions, prefs: prefs({ studyLead: null }) })).toEqual([]);
  });

  it('come once for sessions that follow each other', () => {
    const sessions = [session('18:00'), session('19:00'), session('21:00')];
    expect(written('2027-01-10T18:50', { sessions })).toEqual([]);
    expect(written('2027-01-10T20:50', { sessions })).toEqual(['study:2027-01-10:21:00']);
  });

  it('never come for finished work, in quiet hours, or within an hour of the last one', () => {
    expect(written('2027-01-10T17:50', { sessions: [session('18:00', { done: true })] })).toEqual([]);
    expect(written('2027-01-10T17:50', { sessions: [session('18:00'), session('19:00', { done: true })] })).toEqual([]);
    expect(written('2027-01-10T22:20', { sessions: [session('22:30')] })).toEqual([]);
    expect(written('2027-01-10T21:55', { sessions: [session('22:05')] })).toEqual(['study:2027-01-10:22:05']);
    expect(written('2027-01-10T17:50', { sessions: [session('18:00')], lastStudy: at('2027-01-10T17:00') })).toEqual([]);
    expect(written('2027-01-10T17:50', { sessions: [session('18:00')], lastStudy: at('2027-01-10T16:50') })).toEqual(['study:2027-01-10:18:00']);
  });

  it('do not come for a session the student has just put there', () => {
    expect(written('2027-01-10T17:55', { sessions: [session('18:00', { movedAt: at('2027-01-10T17:54') })] })).toEqual([]);
    expect(written('2027-01-10T17:55', { sessions: [session('18:00', { movedAt: at('2027-01-10T12:00') })] })).toEqual(['study:2027-01-10:18:00']);
  });

  it('stop after a few days without an answer, and say so', () => {
    const f = (ignored: number) => look('2027-01-10T17:50', { sessions: [session('18:00')], ignored }).reminders[0];
    expect(f(0)).toMatchObject({ fresh: true, last: false });
    expect(f(GIVE_UP_AFTER - 1)).toMatchObject({ fresh: true, last: true });
    expect(f(GIVE_UP_AFTER)).toMatchObject({ fresh: false });
  });

  it('are planned for tomorrow too, just after midnight', () => {
    const sessions = [session('00:05', { date: '2027-01-11' })];
    expect(local(look('2027-01-10T20:00', { sessions, prefs: prefs({ quiet: null }) }).next)).toBe('2027-01-10T23:55');
    expect(written('2027-01-10T23:55', { sessions, prefs: prefs({ quiet: null }) })).toEqual(['study:2027-01-11:00:05']);
  });
});

describe('what is pushed', () => {
  const note = (id: string, over: Partial<Waiting> = {}): Waiting => ({ id, kind: 'course', urgent: false, expiresAt: null, timezone: TZ, prefs: prefs(), nextDeadline: null, ...over });
  const push = (when: string, routine = true) => ({ at: at(when), routine });
  const sorted = (w: Waiting[], now: string, recent: { at: Date; routine: boolean }[] = []) => {
    const v = sortOut(w, recent, at(now));
    return { send: v.send.map((x) => x.id), drop: v.drop.map((x) => x.id), hold: v.hold.map((h) => [h.row.id, local(h.until)]) };
  };

  it('sends everything that waits as one, the most important first', () => {
    const w = [note('course'), note('study', { kind: 'study' }), note('work', { kind: 'assignment' }), note('exam', { kind: 'exam' }), note('tomorrow', { kind: 'assignment', urgent: true })];
    expect(sorted(w, '2027-01-10T12:00').send).toEqual(['tomorrow', 'exam', 'work', 'course', 'study']);
  });

  it('sends two routine pushes a day at most; the rest waits for the morning, and a study reminder is left out', () => {
    const w = [note('c'), note('s', { kind: 'study', expiresAt: at('2027-01-10T18:15') })];
    const one = [push('2027-01-10T09:00')];
    const two = [...one, push('2027-01-10T11:00')];
    expect(sorted(w, '2027-01-10T18:00', one).send).toEqual(['c', 's']);
    expect(sorted(w, '2027-01-10T18:00', two)).toEqual({ send: [], drop: ['s'], hold: [['c', '2027-01-11T08:00']] });
    // Yesterday's, and urgent ones, do not count.
    expect(sorted(w, '2027-01-10T18:00', [...one, push('2027-01-09T20:00'), push('2027-01-10T10:00', false)]).send).toEqual(['c', 's']);
  });

  it('always sends what is urgent, and lets the rest go along', () => {
    const two = [push('2027-01-10T09:00'), push('2027-01-10T11:00')];
    expect(sorted([note('c'), note('u', { kind: 'exam', urgent: true })], '2027-01-10T18:00', two).send).toEqual(['u', 'c']);
  });

  it('keeps one of the two for an exam or assignment reminder still to come that day', () => {
    const one = [push('2027-01-10T08:10')];
    const later = at('2027-01-10T09:00');
    expect(sorted([note('c', { nextDeadline: later })], '2027-01-10T08:30', one)).toMatchObject({ send: [], hold: [['c', '2027-01-11T08:00']] });
    expect(sorted([note('c', { nextDeadline: at('2027-01-11T09:00') })], '2027-01-10T08:30', one).send).toEqual(['c']);
    expect(sorted([note('e', { kind: 'exam', nextDeadline: later })], '2027-01-10T08:30', one).send).toEqual(['e']);
  });

  it('is silent in quiet hours, even for what is urgent', () => {
    const w = [note('c'), note('u', { kind: 'exam', urgent: true }), note('s', { kind: 'study' }), note('old', { kind: 'exam', expiresAt: at('2027-01-11T00:00') })];
    expect(sorted(w, '2027-01-10T23:00')).toEqual({ send: [], drop: ['s', 'old'], hold: [['c', '2027-01-11T08:00'], ['u', '2027-01-11T08:00']] });
    expect(sorted([note('c', { prefs: prefs({ quiet: null }) })], '2027-01-10T23:00').send).toEqual(['c']);
  });

  it('leaves out the kinds that are turned off', () => {
    const w = (p: Partial<NotificationPrefs>) => ['study', 'exam', 'assignment', 'course'].map((kind) => note(kind, { kind, prefs: prefs(p) }));
    expect(sorted(w({ enabled: false }), '2027-01-10T12:00')).toMatchObject({ send: [], drop: ['study', 'exam', 'assignment', 'course'] });
    expect(sorted(w({ studyLead: null, exams: false }), '2027-01-10T12:00')).toMatchObject({ send: ['assignment', 'course'], drop: ['study', 'exam'] });
  });
});

describe('text that reads from the right', () => {
  it('says so on each line that starts with an English name, and leaves English alone', () => {
    expect(withSide('Electronic Circuits Midterm نێزیك بوویە')).toBe('\u200fElectronic Circuits Midterm نێزیك بوویە');
    expect(withSide('Your Electronic Circuits Midterm is tomorrow')).toBe('Your Electronic Circuits Midterm is tomorrow');
    expect(withSide('Physics quiz\nPhysics سوبەهی یە')).toBe('Physics quiz\n\u200fPhysics سوبەهی یە');
  });
});

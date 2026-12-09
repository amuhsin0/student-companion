import { describe, expect, it } from 'vitest';
import { MAX_INTERVAL, MIN_EASE, parseCards, review, type CardState } from '../src/library/srs.js';

const fresh: CardState = { ease: 2.5, intervalDays: 0, reps: 0, lapses: 0 };
const T = '2026-12-09';

describe('spaced repetition', () => {
  it('grows the gap 1, 6, then by the ease on good answers', () => {
    const a = review(fresh, 'good', T);
    expect(a).toMatchObject({ intervalDays: 1, reps: 1, ease: 2.5, dueDate: '2026-12-10' });
    const b = review(a, 'good', a.dueDate);
    expect(b).toMatchObject({ intervalDays: 6, reps: 2, dueDate: '2026-12-16' });
    const c = review(b, 'good', b.dueDate);
    expect(c).toMatchObject({ intervalDays: 15, reps: 3, dueDate: '2026-12-31' });
  });

  it('sends a forgotten card back to tomorrow and makes it harder', () => {
    const known: CardState = { ease: 2.5, intervalDays: 15, reps: 3, lapses: 0 };
    expect(review(known, 'again', T)).toEqual({ ease: 2.3, intervalDays: 1, reps: 0, lapses: 1, dueDate: '2026-12-10' });
  });

  it('moves hard cards slower and easy cards faster', () => {
    const known: CardState = { ease: 2.5, intervalDays: 10, reps: 3, lapses: 0 };
    const hard = review(known, 'hard', T);
    const good = review(known, 'good', T);
    const easy = review(known, 'easy', T);
    expect(hard).toMatchObject({ intervalDays: 12, ease: 2.36 });
    expect(good).toMatchObject({ intervalDays: 25, ease: 2.5 });
    expect(easy).toMatchObject({ intervalDays: 33, ease: 2.6 });
  });

  it('never lets ease fall below 1.3 or the gap pass a year', () => {
    let c: CardState = fresh;
    for (let i = 0; i < 10; i++) c = review(c, 'again', T);
    expect(c.ease).toBe(MIN_EASE);
    const old: CardState = { ease: 3, intervalDays: 300, reps: 9, lapses: 0 };
    expect(review(old, 'easy', T).intervalDays).toBe(MAX_INTERVAL);
  });

  it('reads cards from "front :: back" and tab-separated lines', () => {
    expect(parseCards('Ohm’s law :: V = IR\nnot a card\nGain\tVout / Vin\n :: empty front\na :: b :: c')).toEqual([
      { front: 'Ohm’s law', back: 'V = IR' },
      { front: 'Gain', back: 'Vout / Vin' },
      { front: 'a', back: 'b :: c' },
    ]);
  });
});

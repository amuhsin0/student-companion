import { addDays, type Ymd } from '@sc/planner';

/** How well the student remembered a card. */
export const GRADES = ['again', 'hard', 'good', 'easy'] as const;
export type Grade = (typeof GRADES)[number];

export interface CardState {
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
}
export interface Scheduled extends CardState {
  dueDate: Ymd;
}

export const MIN_EASE = 1.3;
export const MAX_INTERVAL = 365;
const QUALITY: Record<Grade, number> = { again: 1, hard: 3, good: 4, easy: 5 };

/**
 * SM-2 spaced repetition, with the four buttons most flashcard apps use.
 * - again: forgotten. Back to the start, due tomorrow, and the card gets harder (ease − 0.2).
 * - hard / good / easy: remembered. The first success is due in 1 day, the second in 6 (hard: 3),
 *   after that the interval grows by the ease (hard ×1.2, easy ×ease×1.3).
 * Ease follows SM-2: good keeps it, hard lowers it 0.14, easy raises it 0.1; never below 1.3.
 * Intervals are whole days, at most a year.
 */
export function review(card: CardState, grade: Grade, today: Ymd): Scheduled {
  const q = QUALITY[grade];
  let ease = card.ease;
  let interval: number;
  let reps = card.reps;
  let lapses = card.lapses;

  if (grade === 'again') {
    ease = card.ease - 0.2;
    reps = 0;
    lapses += 1;
    interval = 1;
  } else {
    ease = card.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
    if (reps === 0) interval = grade === 'easy' ? 4 : 1;
    else if (reps === 1) interval = grade === 'hard' ? 3 : grade === 'easy' ? 8 : 6;
    else {
      const base = Math.max(1, card.intervalDays);
      interval = grade === 'hard' ? base * 1.2 : grade === 'easy' ? base * card.ease * 1.3 : base * card.ease;
    }
    reps += 1;
  }

  ease = Math.round(Math.max(MIN_EASE, ease) * 100) / 100;
  interval = Math.min(MAX_INTERVAL, Math.max(1, Math.round(interval)));
  return { ease, intervalDays: interval, reps, lapses, dueDate: addDays(today, interval) };
}

/** Lines like "front :: back" (or front<TAB>back) become cards; other lines are skipped. */
export function parseCards(text: string): { front: string; back: string }[] {
  const out: { front: string; back: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.includes('::') ? line.split('::') : line.split('\t');
    if (m.length < 2) continue;
    const front = m[0]!.trim();
    const back = m.slice(1).join(line.includes('::') ? '::' : '\t').trim();
    if (front && back) out.push({ front: front.slice(0, 2000), back: back.slice(0, 4000) });
  }
  return out;
}

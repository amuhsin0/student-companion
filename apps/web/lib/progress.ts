// Calls to the API's /progress route (My Progress) and the shape it returns.
import { useEffect, useState } from 'react';
import { api } from './auth';
import { useSynced } from './changes';

export interface ProgressCourse {
  id: string; title: string; official: boolean;
  topics: { total: number; new: number; studied: number; mastered: number };
  minutes: number; quizzes: number; quizPercent: number | null; lastQuizPercent: number | null;
  openMistakes: number; fixedMistakes: number; cards: number; learnedCards: number;
}
/** A topic with open mistakes or a failed quiz; without a topicId, what was saved for a course as a whole (or, without a title, for none). */
export interface WeakTopic { topicId: string | null; title: string | null; courseId: string | null; courseTitle: string | null; openMistakes: number; lastQuizPercent: number | null }
export interface RecentQuiz { id: string; quizId: string; title: string; courseTitle: string | null; score: number; total: number; percent: number; date: string }
export interface Progress {
  today: string; from: string; weeks: number; weeklyTarget: number;
  totals: {
    minutes: number; sessions: number; activeDays: number; streak: number; activeToday: boolean; quizzes: number; quizPercent: number | null;
    mistakesFixed: number; openMistakes: number; topics: number; studied: number; mastered: number;
  };
  weekly: { weekStart: string; minutes: number; quizzes: number; quizPercent: number | null }[];
  days: { date: string; minutes: number; quizzes: number }[];
  courses: ProgressCourse[];
  weakTopics: WeakTopic[];
  recentQuizzes: RecentQuiz[];
}

export const progressApi = (universityId: string, quick = false) => ({
  get: (weeks = 8) => api<Progress>(`/progress?weeks=${weeks}`, { universityId, quick }),
});

/**
 * The study history the dashboard and the sidebar's streak card share: loaded once and kept for a minute, so moving
 * between screens does not ask the API again. `fresh` asks again (after ticking a session off, say).
 */
let cache: { uni: string; at: number; p: Promise<Progress> } | null = null;
const listeners = new Set<(p: Progress) => void>();

export function loadProgress(uni: string, fresh = false): Promise<Progress> {
  if (!fresh && cache && cache.uni === uni && Date.now() - cache.at < 60_000) return cache.p;
  const p = progressApi(uni, true).get(6);
  cache = { uni, at: Date.now(), p };
  p.then((value) => listeners.forEach((l) => l(value))).catch(() => {
    if (cache?.p === p) cache = null;
  });
  return p;
}

/** The last six weeks of study for this university, or null while it loads (or if it cannot be loaded). */
export function useProgress(uni: string | null | undefined): Progress | null {
  const [value, setValue] = useState<Progress | null>(null);
  useSynced(() => { if (uni) loadProgress(uni, true).catch(() => {}); });
  useEffect(() => {
    if (!uni) return;
    let live = true;
    const onChange = (p: Progress) => live && setValue(p);
    listeners.add(onChange);
    loadProgress(uni).then(onChange).catch(() => {});
    return () => {
      live = false;
      listeners.delete(onChange);
    };
  }, [uni]);
  return value;
}

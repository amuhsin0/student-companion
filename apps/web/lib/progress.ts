// Calls to the API's /progress route (My Progress) and the shape it returns.
import { api } from './auth';

export interface ProgressCourse {
  id: string; title: string; official: boolean;
  topics: { total: number; new: number; studied: number; mastered: number };
  minutes: number; quizzes: number; quizPercent: number | null; lastQuizPercent: number | null;
  openMistakes: number; fixedMistakes: number; cards: number; learnedCards: number;
}
export interface WeakTopic { topicId: string; title: string; courseId: string; courseTitle: string; status: 'new' | 'studied' | 'mastered'; openMistakes: number; lastQuizPercent: number | null }
export interface RecentQuiz { id: string; quizId: string; title: string; courseTitle: string | null; score: number; total: number; percent: number; date: string }
export interface Progress {
  today: string; from: string; weeks: number; weeklyTarget: number;
  totals: {
    minutes: number; sessions: number; activeDays: number; streak: number; quizzes: number; quizPercent: number | null;
    mistakesFixed: number; openMistakes: number; topics: number; studied: number; mastered: number;
  };
  weekly: { weekStart: string; minutes: number; quizzes: number; quizPercent: number | null }[];
  days: { date: string; minutes: number; quizzes: number }[];
  courses: ProgressCourse[];
  weakTopics: WeakTopic[];
  recentQuizzes: RecentQuiz[];
}

export const progressApi = (universityId: string) => ({
  get: (weeks = 8) => api<Progress>(`/progress?weeks=${weeks}`, { universityId }),
});

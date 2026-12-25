// Calls to the API's /library routes (Study Library) and the shapes they return.
import { api } from './auth';

export type Grade = 'again' | 'hard' | 'good' | 'easy';

export interface LibrarySummary { today: string; cardsDue: number; cards: number; notes: number; quizzes: number; openMistakes: number }
export interface NoteListItem { id: string; title: string; courseId: string | null; excerpt: string; updatedAt: string }
export interface Note { id: string; title: string; body: string; courseId: string | null; updatedAt: string }
export interface Card {
  id: string; front: string; back: string; courseId: string | null; topicId: string | null;
  ease: number; intervalDays: number; reps: number; lapses: number; dueDate: string; due: boolean;
}
export interface QuizListItem { id: string; title: string; courseId: string | null; topicId: string | null; questions: number; last: { score: number; total: number; at: string } | null }
export interface QuizQuestion { id?: string; prompt: string; choices: string[]; answerIndex: number; explanation?: string | null }
export interface Quiz { id: string; title: string; courseId: string | null; topicId: string | null; questions: QuizQuestion[] }
export interface AttemptResult {
  score: number; total: number; mastered: boolean; newMistakes: number; putRight: number;
  results: { questionId: string; chosen: number; answerIndex: number; correct: boolean; explanation: string | null }[];
}
export interface Mistake {
  id: string; source: 'manual' | 'quiz_question'; courseId: string | null; topicId: string | null;
  question: string; wrongAnswer: string | null; rightAnswer: string; note: string | null; resolved: boolean; createdAt: string;
}
type Labels = { courseId?: string | null; topicId?: string | null };

export function libraryApi(universityId: string, quick = false) {
  const call = <T>(path: string, method = 'GET', body?: unknown) =>
    api<T>(`/library${path}`, { method, universityId, quick, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return {
    summary: () => call<LibrarySummary>(''),
    notes: () => call<NoteListItem[]>('/notes'),
    note: (id: string) => call<Note>(`/notes/${id}`),
    addNote: (n: { title: string; body: string; courseId?: string | null }) => call<Note>('/notes', 'POST', n),
    updateNote: (id: string, n: Partial<{ title: string; body: string; courseId: string | null }>) => call<Note>(`/notes/${id}`, 'PATCH', n),
    removeNote: (id: string) => call(`/notes/${id}`, 'DELETE'),
    cards: (due = false) => call<Card[]>(due ? '/cards?due=true' : '/cards'),
    addCard: (c: { front: string; back: string } & Labels) => call<Card>('/cards', 'POST', c),
    importCards: (b: { text: string } & Labels) => call<{ added: number }>('/cards/import', 'POST', b),
    removeCard: (id: string) => call(`/cards/${id}`, 'DELETE'),
    review: (id: string, grade: Grade) => call<Card>(`/cards/${id}/review`, 'POST', { grade }),
    quizzes: () => call<QuizListItem[]>('/quizzes'),
    quiz: (id: string) => call<Quiz>(`/quizzes/${id}`),
    addQuiz: (q: { title: string; questions: QuizQuestion[] } & Labels) => call<Quiz>('/quizzes', 'POST', q),
    removeQuiz: (id: string) => call(`/quizzes/${id}`, 'DELETE'),
    attempt: (id: string, answers: number[]) => call<AttemptResult>(`/quizzes/${id}/attempts`, 'POST', { answers }),
    mistakes: (resolved: boolean) => call<Mistake[]>(`/mistakes?resolved=${resolved}`),
    addMistake: (m: { question: string; rightAnswer: string; wrongAnswer?: string | null; note?: string | null } & Labels) => call<Mistake>('/mistakes', 'POST', m),
    updateMistake: (id: string, m: { resolved?: boolean; note?: string | null }) => call<Mistake>(`/mistakes/${id}`, 'PATCH', m),
    removeMistake: (id: string) => call(`/mistakes/${id}`, 'DELETE'),
  };
}
export type LibraryApi = ReturnType<typeof libraryApi>;

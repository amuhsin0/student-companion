import { z } from 'zod';

// Requests for the student's own Study Library: notes, flashcards, quizzes and the mistake notebook.
// courseId and topicId point at the student's My Planner courses and topics.

const title = z.string().trim().min(1).max(160);
const labels = { courseId: z.uuid().nullish(), topicId: z.uuid().nullish() };

export const NoteInput = z.object({ title, body: z.string().max(200_000).default(''), courseId: z.uuid().nullish() });
export type NoteInput = z.infer<typeof NoteInput>;
// Spelled out so a missing body is left alone rather than reset to the default.
export const NotePatch = z.object({ title, body: z.string().max(200_000), courseId: z.uuid().nullish() }).partial();
export type NotePatch = z.infer<typeof NotePatch>;

export const FlashcardInput = z.object({ front: z.string().trim().min(1).max(2000), back: z.string().trim().min(1).max(4000), ...labels });
export type FlashcardInput = z.infer<typeof FlashcardInput>;
export const FlashcardPatch = FlashcardInput.partial();
export type FlashcardPatch = z.infer<typeof FlashcardPatch>;

/** Many cards at once: one "front :: back" (or front<TAB>back) per line. */
export const FlashcardImport = z.object({ text: z.string().min(1).max(100_000), ...labels });
export type FlashcardImport = z.infer<typeof FlashcardImport>;

export const CardQuery = z.object({ due: z.enum(['true', 'false']).optional(), courseId: z.uuid().optional() });
export type CardQuery = z.infer<typeof CardQuery>;

export const ReviewInput = z.object({ grade: z.enum(['again', 'hard', 'good', 'easy']) });
export type ReviewInput = z.infer<typeof ReviewInput>;

const QuizQuestionInput = z
  .object({
    prompt: z.string().trim().min(1).max(2000),
    choices: z.array(z.string().trim().min(1).max(500)).min(2).max(8),
    answerIndex: z.number().int().min(0),
    explanation: z.string().trim().max(2000).nullish(),
  })
  .refine((q) => q.answerIndex < q.choices.length, { message: 'The answer must be one of the choices', path: ['answerIndex'] });

/** A quiz is saved whole: updating it replaces its questions. */
export const QuizInput = z.object({ title, ...labels, questions: z.array(QuizQuestionInput).min(1).max(50) });
export type QuizInput = z.infer<typeof QuizInput>;

/** The chosen choice per question, in order; -1 for a skipped question. */
export const QuizAttemptInput = z.object({ answers: z.array(z.number().int().min(-1).max(7)).max(50) });
export type QuizAttemptInput = z.infer<typeof QuizAttemptInput>;

export const MistakeInput = z.object({
  question: z.string().trim().min(1).max(2000),
  rightAnswer: z.string().trim().min(1).max(2000),
  wrongAnswer: z.string().trim().max(2000).nullish(),
  note: z.string().trim().max(2000).nullish(),
  ...labels,
});
export type MistakeInput = z.infer<typeof MistakeInput>;
export const MistakePatch = z.object({ resolved: z.boolean().optional(), note: z.string().trim().max(2000).nullish() });
export type MistakePatch = z.infer<typeof MistakePatch>;
export const MistakeQuery = z.object({ resolved: z.enum(['true', 'false']).optional() });
export type MistakeQuery = z.infer<typeof MistakeQuery>;

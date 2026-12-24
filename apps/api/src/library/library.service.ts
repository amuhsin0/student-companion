import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Tx } from '@sc/db';
import type {
  CardQuery,
  FlashcardImport,
  FlashcardInput,
  FlashcardPatch,
  MistakeInput,
  MistakePatch,
  MistakeQuery,
  NoteInput,
  NotePatch,
  QuizAttemptInput,
  QuizInput,
  ReviewInput,
} from '@sc/schemas';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { ownsCourse, setTopicStatus, topicCourse } from '../planner/official.js';
import { fromYmd, localNow, replan, settingsFor, studiedOn, toYmd, type Who } from '../planner/planner.store.js';
import { parseCards, review } from './srs.js';

const who = (): Who => ({ userId: ctx().userId!, universityId: ctx().universityId! });
const notFound = (what: string) => new NotFoundException(`${what} not found`);

/** A quiz on one topic at this score or better marks the topic mastered in My Planner. */
export const MASTERY = 0.8;
export const MAX_IMPORT = 500;

type Labels = { courseId?: string | null | undefined; topicId?: string | null | undefined };
type CardRow = { id: string; courseId: string | null; topicId: string | null; front: string; back: string; ease: number; intervalDays: number; reps: number; lapses: number; dueDate: Date; lastReviewedAt: Date | null };

/**
 * The student's own Study Library. Row-level security keeps every row to its owner. Changes
 * that alter the number of cards due or open mistakes replan My Planner in the same
 * transaction, so its end-of-day review sessions match.
 */
@Injectable()
export class LibraryService {
  /** Replaced in tests to fix "now". */
  clock: () => Date = () => new Date();

  constructor(private readonly db: DbService) {}

  summary() {
    return this.db.tx(async (tx) => {
      const today = await this.today(tx);
      const [cardsDue, cards, notes, quizzes, openMistakes] = await Promise.all([
        tx.flashcard.count({ where: { dueDate: { lte: fromYmd(today) } } }),
        tx.flashcard.count(),
        tx.studyNote.count(),
        tx.quiz.count(),
        tx.mistake.count({ where: { resolved: false } }),
      ]);
      return { today, cardsDue, cards, notes, quizzes, openMistakes };
    });
  }

  // ---- Notes ------------------------------------------------------------------------------

  notes() {
    return this.db.tx(async (tx) =>
      (await tx.studyNote.findMany({ orderBy: { updatedAt: 'desc' } })).map((n) => ({
        id: n.id, title: n.title, courseId: n.courseId, excerpt: n.body.slice(0, 200), updatedAt: n.updatedAt,
      })),
    );
  }
  note(id: string) {
    return this.db.tx(async (tx) => noteDto(await this.find(tx.studyNote.findFirst({ where: { id } }), 'Note')));
  }
  addNote(body: NoteInput) {
    return this.db.tx(async (tx) => {
      await this.labels(tx, { courseId: body.courseId });
      return noteDto(await tx.studyNote.create({ data: { ...who(), title: body.title, body: body.body, courseId: body.courseId ?? null } }));
    });
  }
  updateNote(id: string, body: NotePatch) {
    return this.db.tx(async (tx) => {
      await this.find(tx.studyNote.findFirst({ where: { id }, select: { id: true } }), 'Note');
      if (body.courseId !== undefined) await this.labels(tx, { courseId: body.courseId });
      return noteDto(await tx.studyNote.update({ where: { id }, data: { ...body, ...(body.courseId !== undefined ? { courseId: body.courseId ?? null } : {}) } }));
    });
  }
  removeNote(id: string) {
    return this.db.tx(async (tx) => {
      await this.find(tx.studyNote.findFirst({ where: { id }, select: { id: true } }), 'Note');
      await tx.studyNote.delete({ where: { id } });
      return { ok: true };
    });
  }

  // ---- Flashcards -------------------------------------------------------------------------

  cards(q: CardQuery) {
    return this.db.tx(async (tx) => {
      const today = await this.today(tx);
      const rows = await tx.flashcard.findMany({
        where: { ...(q.due === 'true' ? { dueDate: { lte: fromYmd(today) } } : {}), ...(q.courseId ? { courseId: q.courseId } : {}) },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
        take: 1000,
      });
      return rows.map((c) => cardDto(c, today));
    });
  }
  addCard(body: FlashcardInput) {
    return this.sync(async (tx, today) => {
      await this.labels(tx, body);
      const c = await tx.flashcard.create({ data: { ...who(), front: body.front, back: body.back, courseId: body.courseId ?? null, topicId: body.topicId ?? null, dueDate: fromYmd(today) } });
      return cardDto(c, today);
    });
  }
  importCards(body: FlashcardImport) {
    return this.sync(async (tx, today) => {
      await this.labels(tx, body);
      const cards = parseCards(body.text);
      if (!cards.length) throw new BadRequestException('No cards found. Write one card per line as: front :: back');
      if (cards.length > MAX_IMPORT) throw new BadRequestException(`At most ${MAX_IMPORT} cards at a time`);
      await tx.flashcard.createMany({
        data: cards.map((c) => ({ ...who(), ...c, courseId: body.courseId ?? null, topicId: body.topicId ?? null, dueDate: fromYmd(today) })),
      });
      return { added: cards.length };
    });
  }
  updateCard(id: string, body: FlashcardPatch) {
    return this.db.tx(async (tx) => {
      const today = await this.today(tx);
      const card = await this.find(tx.flashcard.findFirst({ where: { id } }), 'Card');
      await this.labels(tx, { courseId: body.courseId === undefined ? card.courseId : body.courseId, topicId: body.topicId === undefined ? card.topicId : body.topicId });
      const c = await tx.flashcard.update({
        where: { id },
        data: {
          ...(body.front !== undefined ? { front: body.front } : {}),
          ...(body.back !== undefined ? { back: body.back } : {}),
          ...(body.courseId !== undefined ? { courseId: body.courseId ?? null } : {}),
          ...(body.topicId !== undefined ? { topicId: body.topicId ?? null } : {}),
        },
      });
      return cardDto(c, today);
    });
  }
  removeCard(id: string) {
    return this.sync(async (tx) => {
      await this.find(tx.flashcard.findFirst({ where: { id }, select: { id: true } }), 'Card');
      await tx.flashcard.delete({ where: { id } });
      return { ok: true };
    });
  }
  /** Grades a card and schedules its next review. */
  reviewCard(id: string, body: ReviewInput) {
    return this.sync(async (tx, today) => {
      const card = await this.find(tx.flashcard.findFirst({ where: { id } }), 'Card');
      const next = review(card, body.grade, today);
      await studiedOn(tx, who(), today);
      const c = await tx.flashcard.update({
        where: { id },
        data: { ease: next.ease, intervalDays: next.intervalDays, reps: next.reps, lapses: next.lapses, dueDate: fromYmd(next.dueDate), lastReviewedAt: this.clock() },
      });
      return cardDto(c, today);
    });
  }

  // ---- Quizzes ----------------------------------------------------------------------------

  quizzes() {
    return this.db.tx(async (tx) => {
      const rows = await tx.quiz.findMany({
        orderBy: { createdAt: 'desc' },
        include: { _count: { select: { questions: true } }, attempts: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } },
      });
      return rows.map((q) => ({
        id: q.id, title: q.title, courseId: q.courseId, topicId: q.topicId, questions: q._count.questions,
        last: q.attempts[0] ? { score: q.attempts[0].score, total: q.attempts[0].total, at: q.attempts[0].createdAt } : null,
      }));
    });
  }
  quiz(id: string) {
    return this.db.tx(async (tx) => quizDto(await this.find(tx.quiz.findFirst({ where: { id }, include: { questions: { orderBy: { position: 'asc' } } } }), 'Quiz')));
  }
  addQuiz(body: QuizInput) {
    return this.db.tx(async (tx) => {
      await this.labels(tx, body);
      const q = await tx.quiz.create({ data: { ...who(), title: body.title, courseId: body.courseId ?? null, topicId: body.topicId ?? null } });
      await this.saveQuestions(tx, q.id, body.questions);
      return quizDto(await tx.quiz.findFirstOrThrow({ where: { id: q.id }, include: { questions: { orderBy: { position: 'asc' } } } }));
    });
  }
  /** Replaces the quiz's title, labels and questions. Earlier attempts stay. */
  replaceQuiz(id: string, body: QuizInput) {
    return this.db.tx(async (tx) => {
      await this.find(tx.quiz.findFirst({ where: { id }, select: { id: true } }), 'Quiz');
      await this.labels(tx, body);
      await tx.quiz.update({ where: { id }, data: { title: body.title, courseId: body.courseId ?? null, topicId: body.topicId ?? null } });
      await tx.quizQuestion.deleteMany({ where: { quizId: id } });
      await this.saveQuestions(tx, id, body.questions);
      return quizDto(await tx.quiz.findFirstOrThrow({ where: { id }, include: { questions: { orderBy: { position: 'asc' } } } }));
    });
  }
  removeQuiz(id: string) {
    return this.db.tx(async (tx) => {
      await this.find(tx.quiz.findFirst({ where: { id }, select: { id: true } }), 'Quiz');
      await tx.quiz.delete({ where: { id } });
      return { ok: true };
    });
  }
  /**
   * Scores an attempt. A wrong answer goes into the mistake notebook (once per question while it
   * is open); a right answer puts an open mistake for that question right. A quiz on one topic
   * scored at 80% or better marks the topic mastered in My Planner.
   */
  attempt(id: string, body: QuizAttemptInput) {
    return this.sync(async (tx) => {
      const quiz = await this.find(tx.quiz.findFirst({ where: { id }, include: { questions: { orderBy: { position: 'asc' } } } }), 'Quiz');
      if (body.answers.length !== quiz.questions.length) throw new BadRequestException(`Give one answer per question (${quiz.questions.length})`);
      const results = quiz.questions.map((q, i) => {
        const chosen = body.answers[i]!;
        if (chosen >= q.choices.length) throw new BadRequestException(`Question ${i + 1} has no choice ${chosen + 1}`);
        return { questionId: q.id, chosen, answerIndex: q.answerIndex, correct: chosen === q.answerIndex, explanation: q.explanation };
      });
      const score = results.filter((r) => r.correct).length;
      const total = results.length;
      await tx.quizAttempt.create({ data: { ...who(), quizId: id, score, total, answers: body.answers, createdAt: this.clock() } });

      const open = await tx.mistake.findMany({ where: { resolved: false, quizQuestionId: { in: quiz.questions.map((q) => q.id) } }, select: { id: true, quizQuestionId: true } });
      const openFor = new Set(open.map((m) => m.quizQuestionId));
      const put = results.filter((r) => r.correct && openFor.has(r.questionId)).map((r) => r.questionId);
      if (put.length) await tx.mistake.updateMany({ where: { resolved: false, quizQuestionId: { in: put } }, data: { resolved: true, resolvedAt: this.clock() } });
      const wrong = results.filter((r) => !r.correct && !openFor.has(r.questionId));
      if (wrong.length) {
        await tx.mistake.createMany({
          data: wrong.map((r) => {
            const q = quiz.questions.find((x) => x.id === r.questionId)!;
            return {
              ...who(), source: 'quiz_question', quizQuestionId: q.id, courseId: quiz.courseId, topicId: quiz.topicId,
              question: q.prompt, wrongAnswer: r.chosen < 0 ? null : q.choices[r.chosen]!, rightAnswer: q.choices[q.answerIndex]!, note: q.explanation,
            };
          }),
        });
      }

      let mastered = false;
      if (quiz.topicId && total > 0 && score / total >= MASTERY) {
        mastered = await setTopicStatus(tx, who(), quiz.topicId, 'mastered');
      }
      return { score, total, results, mastered, newMistakes: wrong.length, putRight: put.length };
    });
  }

  // ---- Mistake notebook -------------------------------------------------------------------

  mistakes(q: MistakeQuery) {
    return this.db.tx(async (tx) =>
      (await tx.mistake.findMany({ where: q.resolved ? { resolved: q.resolved === 'true' } : {}, orderBy: { createdAt: 'desc' }, take: 500 })).map(mistakeDto),
    );
  }
  addMistake(body: MistakeInput) {
    return this.sync(async (tx) => {
      await this.labels(tx, body);
      return mistakeDto(
        await tx.mistake.create({
          data: { ...who(), question: body.question, rightAnswer: body.rightAnswer, wrongAnswer: body.wrongAnswer ?? null, note: body.note ?? null, courseId: body.courseId ?? null, topicId: body.topicId ?? null },
        }),
      );
    });
  }
  updateMistake(id: string, body: MistakePatch) {
    return this.sync(async (tx) => {
      const m = await this.find(tx.mistake.findFirst({ where: { id } }), 'Mistake');
      return mistakeDto(
        await tx.mistake.update({
          where: { id },
          data: {
            ...(body.note !== undefined ? { note: body.note ?? null } : {}),
            ...(body.resolved !== undefined && body.resolved !== m.resolved ? { resolved: body.resolved, resolvedAt: body.resolved ? this.clock() : null } : {}),
          },
        }),
      );
    });
  }
  removeMistake(id: string) {
    return this.sync(async (tx) => {
      await this.find(tx.mistake.findFirst({ where: { id }, select: { id: true } }), 'Mistake');
      await tx.mistake.delete({ where: { id } });
      return { ok: true };
    });
  }

  // ---- Helpers ----------------------------------------------------------------------------

  /** Today in the student's time zone (from their planner settings). */
  private async today(tx: Tx) {
    const s = await settingsFor(tx, who());
    return localNow(s.timezone, this.clock()).today;
  }

  /** Runs a change, then replans My Planner so its review sessions match. */
  private sync<T>(fn: (tx: Tx, today: string) => Promise<T>) {
    return this.db.tx(async (tx) => {
      const out = await fn(tx, await this.today(tx));
      await replan(tx, who(), this.clock());
      return out;
    });
  }

  private async find<T>(p: Promise<T | null>, what: string): Promise<T> {
    const row = await p;
    if (!row) throw notFound(what);
    return row;
  }

  /** A course label must be one of the student's planner courses; a topic must belong to it. */
  private async labels(tx: Tx, l: Labels) {
    // Own planner courses or enrolled official ones.
    if (l.courseId && !(await ownsCourse(tx, who(), l.courseId))) throw notFound('Course');
    if (l.topicId) {
      const courseId = await topicCourse(tx, who(), l.topicId);
      if (!courseId) throw notFound('Topic');
      if (l.courseId && courseId !== l.courseId) throw new BadRequestException('The topic must belong to the course');
    }
  }

  private async saveQuestions(tx: Tx, quizId: string, qs: QuizInput['questions']) {
    await tx.quizQuestion.createMany({
      data: qs.map((q, i) => ({ ...who(), quizId, position: i, prompt: q.prompt, choices: q.choices, answerIndex: q.answerIndex, explanation: q.explanation ?? null })),
    });
  }
}

const noteDto = (n: { id: string; title: string; body: string; courseId: string | null; createdAt: Date; updatedAt: Date }) => ({
  id: n.id, title: n.title, body: n.body, courseId: n.courseId, createdAt: n.createdAt, updatedAt: n.updatedAt,
});
const cardDto = (c: CardRow, today: string) => ({
  id: c.id, front: c.front, back: c.back, courseId: c.courseId, topicId: c.topicId,
  ease: c.ease, intervalDays: c.intervalDays, reps: c.reps, lapses: c.lapses,
  dueDate: toYmd(c.dueDate), due: toYmd(c.dueDate) <= today, lastReviewedAt: c.lastReviewedAt,
});
const quizDto = (q: { id: string; title: string; courseId: string | null; topicId: string | null; questions: { id: string; prompt: string; choices: string[]; answerIndex: number; explanation: string | null }[] }) => ({
  id: q.id, title: q.title, courseId: q.courseId, topicId: q.topicId,
  questions: q.questions.map((x) => ({ id: x.id, prompt: x.prompt, choices: x.choices, answerIndex: x.answerIndex, explanation: x.explanation })),
});
const mistakeDto = (m: { id: string; source: string; courseId: string | null; topicId: string | null; question: string; wrongAnswer: string | null; rightAnswer: string; note: string | null; resolved: boolean; resolvedAt: Date | null; createdAt: Date }) => ({
  id: m.id, source: m.source, courseId: m.courseId, topicId: m.topicId, question: m.question, wrongAnswer: m.wrongAnswer,
  rightAnswer: m.rightAnswer, note: m.note, resolved: m.resolved, resolvedAt: m.resolvedAt, createdAt: m.createdAt,
});

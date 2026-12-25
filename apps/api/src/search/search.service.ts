import { Injectable } from '@nestjs/common';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { reachableCourses } from '../courses/courses.service.js';
import { toYmd } from '../planner/planner.store.js';

/** More than anyone has of one thing; it keeps the answer small enough for a phone if somebody does. */
const MOST = 3000;
/** As much of a note or flashcard as is searched. */
const TEXT = 3000;

/**
 * What the app's search looks through: the name of everything a person has in this university or space, in one answer. The
 * searching itself is done on the device (apps/web/lib/search.ts), so it answers at each letter, and without the internet.
 * Row-level security shows each person their own things; official courses are those they are on or run, as in My Courses.
 */
@Injectable()
export class SearchService {
  constructor(private readonly db: DbService) {}

  index() {
    return this.db.tx(async (tx) => {
      const userId = ctx().userId!;
      const courses = await tx.course.findMany({
        where: await reachableCourses(tx),
        select: { id: true, title: true, code: true, term: true, description: true, color: true, archived: true },
        orderBy: [{ archived: 'asc' }, { term: 'desc' }, { title: 'asc' }],
        take: 500,
      });
      const on = { courseId: { in: courses.map((c) => c.id) } };
      const newest = { orderBy: { createdAt: 'desc' }, take: MOST } as const;
      const topics = await tx.courseTopic.findMany({ where: on, select: { id: true, courseId: true, title: true, kind: true, parentId: true }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], take: MOST });
      const exams = await tx.courseAssessment.findMany({ where: on, select: { id: true, courseId: true, title: true, type: true, date: true, time: true }, orderBy: { date: 'asc' }, take: MOST });
      const classes = await tx.courseSession.findMany({ where: on, select: { id: true, courseId: true, kind: true, weekday: true, start: true, end: true, location: true }, orderBy: [{ weekday: 'asc' }, { start: 'asc' }], take: MOST });
      const documents = await tx.document.findMany({ where: on, select: { id: true, courseId: true, title: true, filename: true, mime: true, createdAt: true, places: { where: { userId }, select: { folderId: true } } }, ...newest });
      const folders = await tx.courseFolder.findMany({ where: { userId, ...on }, select: { id: true, courseId: true, name: true, color: true }, orderBy: { position: 'asc' }, take: MOST });
      const links = await tx.courseLink.findMany({ where: { userId, ...on }, select: { id: true, courseId: true, name: true, url: true }, ...newest });
      const files = await tx.studyFile.findMany({ where: { userId, status: 'ready', kind: { not: 'upload' } }, select: { id: true, courseId: true, noteId: true, folderId: true, kind: true, title: true, filename: true, createdAt: true }, ...newest });
      const notes = await tx.$queryRaw<{ id: string; title: string; body: string; courseId: string | null }[]>`
        SELECT id, title, left(body, ${TEXT}::int) AS body, course_id AS "courseId" FROM study_note WHERE user_id = ${userId}::uuid ORDER BY updated_at DESC LIMIT ${MOST}::int`;
      const cards = await tx.flashcard.findMany({ where: { userId }, select: { id: true, front: true, back: true, courseId: true }, ...newest });
      const quizzes = await tx.quiz.findMany({ where: { userId }, select: { id: true, title: true, courseId: true, questions: { select: { prompt: true }, orderBy: { position: 'asc' } } }, ...newest });
      const mistakes = await tx.mistake.findMany({ where: { userId }, select: { id: true, question: true, rightAnswer: true, note: true, courseId: true, resolved: true }, ...newest });
      // My Planner's own: courses added there, their deadlines, weekly classes, and the sessions the person put in themselves.
      const plans = await tx.studyCourse.findMany({ where: { userId }, select: { id: true, title: true }, take: MOST });
      const planTopics = await tx.studyTopic.findMany({ where: { userId }, select: { id: true, courseId: true, title: true }, orderBy: { position: 'asc' }, take: MOST });
      const dues = await tx.assessment.findMany({ where: { userId }, select: { id: true, courseId: true, title: true, type: true, date: true, time: true }, orderBy: { date: 'asc' }, take: MOST });
      const events = await tx.fixedEvent.findMany({ where: { userId }, select: { id: true, title: true, weekday: true, date: true, start: true, end: true }, take: MOST });
      const sessions = await tx.plannerItem.findMany({ where: { userId, source: 'student' }, select: { id: true, title: true, date: true, start: true, courseId: true }, orderBy: { date: 'desc' }, take: 1000 });
      const cut = (s: string) => s.slice(0, TEXT);
      return {
        courses: courses.map((c) => ({ ...c, description: c.description.slice(0, 500) })),
        topics,
        exams: exams.map((e) => ({ ...e, date: toYmd(e.date) })),
        classes,
        documents: documents.map(({ places, ...d }) => ({ ...d, folderId: places[0]?.folderId ?? null })),
        folders,
        links,
        files,
        notes,
        cards: cards.map((c) => ({ ...c, front: cut(c.front), back: cut(c.back) })),
        quizzes: quizzes.map(({ questions, ...q }) => ({ ...q, questions: cut(questions.map((x) => x.prompt).join('\n')) })),
        mistakes: mistakes.map((m) => ({ ...m, question: cut(m.question), rightAnswer: cut(m.rightAnswer) })),
        plans,
        planTopics,
        dues: dues.map((d) => ({ ...d, date: toYmd(d.date) })),
        events: events.map((e) => ({ ...e, date: e.date && toYmd(e.date) })),
        sessions: sessions.map((s) => ({ ...s, date: toYmd(s.date) })),
      };
    });
  }
}

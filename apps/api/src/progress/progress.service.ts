import { Injectable } from '@nestjs/common';
import { addDays, type Ymd } from '@sc/planner';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { courseLabel, enrolledCourses } from '../planner/official.js';
import { fromYmd, localNow, settingsFor, toYmd, type Who } from '../planner/planner.store.js';

const who = (): Who => ({ userId: ctx().userId!, universityId: ctx().universityId! });

/** A card whose next review is this many days away or more counts as learned. */
export const MATURE_DAYS = 21;
/** A topic whose latest quiz is below this share needs more work. */
export const WEAK_BELOW = 0.8;
/** How far back the current streak is counted. */
const STREAK_LOOKBACK = 366;

type Status = 'new' | 'studied' | 'mastered';
interface TopicRow { id: string; title: string; status: Status }
interface CourseRow { id: string; title: string; official: boolean; topics: TopicRow[] }

const pct = (score: number, total: number) => (total ? Math.round((score / total) * 100) : null);

/**
 * My Progress: what the student has done over the last few weeks, read from their finished
 * planner sessions, quiz attempts, mistakes, flashcards and topic statuses. Read-only; row-level
 * security keeps every row to its owner.
 *
 * Missed planner sessions are moved to a later day rather than kept, so the history holds the
 * time actually studied. It is compared with the weekly target from the planner settings.
 */
@Injectable()
export class ProgressService {
  /** Replaced in tests to fix "now". */
  clock: () => Date = () => new Date();

  constructor(private readonly db: DbService) {}

  progress(weeks: number) {
    return this.db.tx(async (tx) => {
      const me = who();
      const s = await settingsFor(tx, me);
      const localDay = (d: Date) => localNow(s.timezone, d).today;
      const today = localDay(this.clock());
      const monday = addDays(today, -((fromYmd(today).getUTCDay() + 6) % 7));
      const from = addDays(monday, -7 * (weeks - 1));

      const [items, doneDays, studyDays, attempts, mistakes, cards, own, official] = await Promise.all([
        tx.plannerItem.findMany({ where: { done: true, date: { gte: fromYmd(from), lte: fromYmd(today) } }, select: { date: true, minutes: true, courseId: true } }),
        tx.plannerItem.findMany({
          where: { done: true, date: { gte: fromYmd(addDays(today, -STREAK_LOOKBACK)), lte: fromYmd(today) } },
          select: { date: true },
          distinct: ['date'],
        }),
        tx.studyDay.findMany({ where: { day: { gte: fromYmd(addDays(today, -STREAK_LOOKBACK)), lte: fromYmd(today) } }, select: { day: true } }),
        tx.quizAttempt.findMany({
          select: { id: true, score: true, total: true, createdAt: true, quiz: { select: { id: true, title: true, courseId: true, topicId: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        tx.mistake.findMany({ select: { courseId: true, topicId: true, resolved: true, resolvedAt: true } }),
        tx.flashcard.findMany({ select: { courseId: true, intervalDays: true } }),
        tx.studyCourse.findMany({ include: { topics: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] } }, orderBy: { createdAt: 'asc' } }),
        enrolledCourses(tx, me),
      ]);

      const courses: CourseRow[] = [
        ...official.map((c) => ({ id: c.id, title: courseLabel(c), official: true, topics: c.topics.map((t) => ({ id: t.id, title: t.title, status: t.status })) })),
        ...own.map((c) => ({ id: c.id, title: c.title, official: false, topics: c.topics.map((t) => ({ id: t.id, title: t.title, status: t.status as Status })) })),
      ];
      const courseTitle = new Map(courses.map((c) => [c.id, c.title]));

      const quizzes = attempts.map((a) => ({ ...a, day: localDay(a.createdAt), percent: pct(a.score, a.total) ?? 0 }));
      const inRange = (d: Ymd) => d >= from && d <= today;

      // ---- Days and weeks -----------------------------------------------------------------
      const minutesOn = new Map<Ymd, number>();
      for (const it of items) minutesOn.set(toYmd(it.date), (minutesOn.get(toYmd(it.date)) ?? 0) + it.minutes);
      const quizzesOn = new Map<Ymd, number>();
      for (const q of quizzes) if (inRange(q.day)) quizzesOn.set(q.day, (quizzesOn.get(q.day) ?? 0) + 1);

      const days: { date: Ymd; minutes: number; quizzes: number }[] = [];
      for (let d = from; d <= today; d = addDays(d, 1)) days.push({ date: d, minutes: minutesOn.get(d) ?? 0, quizzes: quizzesOn.get(d) ?? 0 });

      const weeklyTarget = s.dailyMinutes * (7 - new Set(s.daysOff).size);
      const weekly = Array.from({ length: weeks }, (_, i) => {
        const start = addDays(from, 7 * i);
        const end = addDays(start, 6);
        const inWeek = days.filter((d) => d.date >= start && d.date <= end);
        const qs = quizzes.filter((q) => q.day >= start && q.day <= end);
        return {
          weekStart: start,
          minutes: inWeek.reduce((n, d) => n + d.minutes, 0),
          quizzes: qs.length,
          quizPercent: pct(qs.reduce((n, q) => n + q.score, 0), qs.reduce((n, q) => n + q.total, 0)),
        };
      });

      // ---- Streak: a day counts with a session finished, a quiz taken, a topic marked studied or flashcards reviewed ----
      const active = new Set<Ymd>([...doneDays.map((d) => toYmd(d.date)), ...studyDays.map((d) => toYmd(d.day)), ...quizzes.map((q) => q.day)]);
      let streak = 0;
      for (let d = active.has(today) ? today : addDays(today, -1); active.has(d) && streak <= STREAK_LOOKBACK; d = addDays(d, -1)) streak++;

      // ---- Per course and per topic ---------------------------------------------------------
      const byCourse = courses.map((c) => {
        const qs = quizzes.filter((q) => q.quiz.courseId === c.id);
        const ms = mistakes.filter((m) => m.courseId === c.id);
        const cs = cards.filter((k) => k.courseId === c.id);
        const count = (st: Status) => c.topics.filter((t) => t.status === st).length;
        return {
          id: c.id,
          title: c.title,
          official: c.official,
          topics: { total: c.topics.length, new: count('new'), studied: count('studied'), mastered: count('mastered') },
          minutes: items.filter((it) => it.courseId === c.id).reduce((n, it) => n + it.minutes, 0),
          quizzes: qs.length,
          quizPercent: pct(qs.reduce((n, q) => n + q.score, 0), qs.reduce((n, q) => n + q.total, 0)),
          lastQuizPercent: qs.at(-1)?.percent ?? null,
          openMistakes: ms.filter((m) => !m.resolved).length,
          fixedMistakes: ms.filter((m) => m.resolved).length,
          cards: cs.length,
          learnedCards: cs.filter((k) => k.intervalDays >= MATURE_DAYS).length,
        };
      });

      // Open mistakes and failed quizzes, by the topic they were saved under; those saved for a course as a whole, or for no
      // course at all, count too.
      const weakSpot = (at: { topicId: string | null; title: string | null; courseId: string | null; courseTitle: string | null; status: Status | null }, here: (x: { courseId: string | null; topicId: string | null }) => boolean) => ({
        ...at,
        openMistakes: mistakes.filter((m) => !m.resolved && here(m)).length,
        lastQuizPercent: quizzes.filter((q) => here(q.quiz)).at(-1)?.percent ?? null,
      });
      const topicIds = new Set(courses.flatMap((c) => c.topics.map((t) => t.id)));
      const noTopic = (x: { topicId: string | null }) => !x.topicId || !topicIds.has(x.topicId);
      const weakTopics = [
        ...courses.flatMap((c) => [
          ...c.topics.map((t) => weakSpot({ topicId: t.id, title: t.title, courseId: c.id, courseTitle: c.title, status: t.status }, (x) => x.topicId === t.id)),
          weakSpot({ topicId: null, title: c.title, courseId: c.id, courseTitle: null, status: null }, (x) => x.courseId === c.id && noTopic(x)),
        ]),
        weakSpot({ topicId: null, title: null, courseId: null, courseTitle: null, status: null }, (x) => noTopic(x) && (!x.courseId || !courseTitle.has(x.courseId))),
      ]
        .filter((t) => t.openMistakes > 0 || (t.status !== 'mastered' && t.lastQuizPercent !== null && t.lastQuizPercent < WEAK_BELOW * 100))
        .sort((a, b) => b.openMistakes - a.openMistakes || (a.lastQuizPercent ?? 101) - (b.lastQuizPercent ?? 101))
        .slice(0, 6);

      const recentQuizzes = quizzes
        .slice(-8)
        .reverse()
        .map((q) => ({
          id: q.id,
          quizId: q.quiz.id,
          title: q.quiz.title,
          courseTitle: q.quiz.courseId ? (courseTitle.get(q.quiz.courseId) ?? null) : null,
          score: q.score,
          total: q.total,
          percent: q.percent,
          date: q.day,
        }));

      const rangeQuizzes = quizzes.filter((q) => inRange(q.day));
      const allTopics = courses.flatMap((c) => c.topics);
      return {
        today,
        from,
        weeks,
        weeklyTarget,
        totals: {
          minutes: items.reduce((n, it) => n + it.minutes, 0),
          sessions: items.length,
          activeDays: days.filter((d) => active.has(d.date)).length,
          streak,
          activeToday: active.has(today),
          quizzes: rangeQuizzes.length,
          quizPercent: pct(rangeQuizzes.reduce((n, q) => n + q.score, 0), rangeQuizzes.reduce((n, q) => n + q.total, 0)),
          mistakesFixed: mistakes.filter((m) => m.resolved && m.resolvedAt && inRange(localDay(m.resolvedAt))).length,
          openMistakes: mistakes.filter((m) => !m.resolved).length,
          topics: allTopics.length,
          studied: allTopics.filter((t) => t.status === 'studied').length,
          mastered: allTopics.filter((t) => t.status === 'mastered').length,
        },
        weekly,
        days,
        courses: byCourse,
        weakTopics,
        recentQuizzes,
      };
    });
  }
}

import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { withContext, type Tx } from '@sc/db';
import { addDays } from '@sc/planner';
import type {
  AssessmentInput,
  AssessmentPatch,
  FixedEventInput,
  PlannerItemInput,
  PlannerItemPatch,
  PlannerSettingsInput,
  PlanQuery,
  StudyCourseInput,
  StudyCoursePatch,
  StudyTopicInput,
  StudyTopicPatch,
} from '@sc/schemas';
import { DbService } from '../common/db.service.js';
import { langOf } from '../common/lang.js';
import { ctx } from '../common/request-context.js';
import { courseLabel, enrolledCourses, ownsCourse, sessionLabel, setTopicStatus } from './official.js';
import { nudge } from '../notifications/nudge.js';
import { remind } from '../notifications/notify.js';
import { fromYmd, itemDto, localNow, needsReplan, replan, settingsFor, studiedOn, toYmd, type PlanReport, type Who } from './planner.store.js';

const who = (): Who => ({ userId: ctx().userId!, universityId: ctx().universityId! });
const notFound = (what: string) => new NotFoundException(`${what} not found`);

/**
 * The student's own planner. Every change replans in the same transaction, so the plan the
 * student sees always matches their courses, deadlines and timetable. The hourly sweep
 * (planner.queue.ts) rolls plans forward when a new day starts.
 */
@Injectable()
export class PlannerService {
  private readonly log = new Logger('Planner');
  /** Replaced in tests to fix "now". */
  clock: () => Date = () => new Date();

  constructor(private readonly db: DbService) {}

  // ---- The plan --------------------------------------------------------------------------

  /** The plan between from and to (default: today and the next six days). Rolls it forward first if a day has passed. */
  view(q: PlanQuery = {}) {
    return this.db.tx(async (tx) => {
      const now = this.clock();
      let s = await settingsFor(tx, who());
      if (await needsReplan(tx, who(), s, now)) {
        await replan(tx, who(), now);
        s = await settingsFor(tx, who());
      }
      return this.render(tx, s, now, q);
    });
  }

  replanNow() {
    return this.change(async () => {});
  }

  updateSettings(body: PlannerSettingsInput) {
    return this.change(async (tx) => {
      const s = await settingsFor(tx, who());
      const start = body.startTime ?? s.startTime;
      const end = body.endTime ?? s.endTime;
      if (start >= end) throw new BadRequestException('The study day must start before it ends');
      await tx.plannerSettings.update({ where: { id: s.id }, data: body });
    });
  }

  // ---- Sessions ---------------------------------------------------------------------------

  addItem(body: PlannerItemInput) {
    return this.change(async (tx) => {
      if (body.courseId && !(await ownsCourse(tx, who(), body.courseId))) throw notFound('Course');
      await tx.plannerItem.create({
        data: { ...who(), date: fromYmd(body.date), start: body.start, minutes: body.minutes, title: body.title, courseId: body.courseId ?? null, kind: 'student', source: 'student' },
      });
    });
  }

  updateItem(id: string, body: PlannerItemPatch) {
    return this.change(async (tx) => {
      const item = await tx.plannerItem.findFirst({ where: { id } });
      if (!item) throw notFound('Session');
      const moved = body.date !== undefined || body.start !== undefined || body.minutes !== undefined;
      await tx.plannerItem.update({
        where: { id },
        data: {
          ...(body.done !== undefined ? { done: body.done } : {}),
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.date !== undefined ? { date: fromYmd(body.date) } : {}),
          ...(body.start !== undefined ? { start: body.start } : {}),
          ...(body.minutes !== undefined ? { minutes: body.minutes } : {}),
          // A planner session the student moves stays where they put it.
          locked: body.locked ?? (moved && item.source === 'auto' ? true : item.locked),
        },
      });
      // Finishing a Learn session means the topic has been studied, so the planner moves on.
      if (body.done && item.kind === 'learn' && item.topicId) {
        await setTopicStatus(tx, who(), item.topicId, 'studied', 'new');
      }
    });
  }

  removeItem(id: string) {
    return this.change(async (tx) => {
      const item = await tx.plannerItem.findFirst({ where: { id } });
      if (!item) throw notFound('Session');
      if (item.source !== 'student') {
        throw new ConflictException('Planner sessions come back when the plan is rebuilt. Mark it done, or move it instead.');
      }
      await tx.plannerItem.delete({ where: { id } });
    });
  }

  // ---- Courses and topics ---------------------------------------------------------------

  /** The student's own courses, then the official ones they are enrolled on (read-only but for topic status). */
  courses() {
    return this.db.tx(async (tx) => [
      ...(await tx.studyCourse.findMany({
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          title: true,
          difficulty: true,
          topics: { select: { id: true, title: true, status: true }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
        },
      })).map((c) => ({ ...c, official: false })),
      ...(await enrolledCourses(tx, who())).map((c) => ({
        id: c.id, title: courseLabel(c), difficulty: c.difficulty, official: true,
        topics: c.topics.map((x) => ({ id: x.id, title: x.title, status: x.status })),
      })),
    ]);
  }

  addCourse(body: StudyCourseInput) {
    return this.mutate((tx) => tx.studyCourse.create({ data: { ...who(), ...body }, select: { id: true, title: true, difficulty: true } }));
  }

  updateCourse(id: string, body: StudyCoursePatch) {
    return this.mutate(async (tx) => {
      await this.course(tx, id);
      return tx.studyCourse.update({ where: { id }, data: body, select: { id: true, title: true, difficulty: true } });
    });
  }

  removeCourse(id: string) {
    return this.mutate(async (tx) => {
      await this.course(tx, id);
      // Topics and assessments go with it (foreign keys); clear the labels on the student's own sessions.
      await tx.plannerItem.updateMany({ where: { courseId: id, source: 'student' }, data: { courseId: null } });
      await tx.studyCourse.delete({ where: { id } });
      return { ok: true };
    });
  }

  addTopic(courseId: string, body: StudyTopicInput) {
    return this.mutate(async (tx) => {
      await this.course(tx, courseId);
      const position = await tx.studyTopic.count({ where: { courseId } });
      return tx.studyTopic.create({ data: { ...who(), courseId, position, ...body }, select: { id: true, courseId: true, title: true, status: true } });
    });
  }

  updateTopic(id: string, body: StudyTopicPatch) {
    return this.mutate(async (tx) => {
      if (body.status && body.status !== 'new') await studiedOn(tx, who(), localNow((await settingsFor(tx, who())).timezone, this.clock()).today);
      if (!(await tx.studyTopic.findFirst({ where: { id }, select: { id: true } }))) {
        // An official topic: the student can only set their own status on it.
        if (body.title !== undefined) throw new BadRequestException('Official topics are named by the course');
        if (!body.status || !(await setTopicStatus(tx, who(), id, body.status))) throw notFound('Topic');
        const t = await tx.courseTopic.findFirstOrThrow({ where: { id }, select: { id: true, courseId: true, title: true } });
        return { ...t, status: body.status };
      }
      return tx.studyTopic.update({ where: { id }, data: body, select: { id: true, courseId: true, title: true, status: true } });
    });
  }

  removeTopic(id: string) {
    return this.mutate(async (tx) => {
      if (!(await tx.studyTopic.findFirst({ where: { id }, select: { id: true } }))) throw notFound('Topic');
      await tx.studyTopic.delete({ where: { id } });
      return { ok: true };
    });
  }

  // ---- Assessments ----------------------------------------------------------------------

  assessments() {
    return this.db.tx(async (tx) => [
      ...(await tx.assessment.findMany({ orderBy: [{ date: 'asc' }, { time: 'asc' }] })).map(assessmentDto),
      ...(await enrolledCourses(tx, who())).flatMap((c) =>
        c.assessments.map((a) => ({
          id: a.id, courseId: c.id, title: a.title, type: a.type, date: toYmd(a.date), time: a.time, topicIds: a.topicIds, done: false, weightPercent: a.weightPercent, official: true,
        })),
      ),
    ]);
  }

  addAssessment(body: AssessmentInput) {
    return this.mutate(async (tx) => {
      await this.course(tx, body.courseId);
      await this.topicsOf(tx, body.courseId, body.topicIds);
      const a = await tx.assessment.create({
        data: { ...who(), courseId: body.courseId, title: body.title, type: body.type, date: fromYmd(body.date), time: body.time ?? null, topicIds: body.topicIds, done: body.done, weightPercent: body.weightPercent ?? null },
      });
      return assessmentDto(a);
    });
  }

  updateAssessment(id: string, body: AssessmentPatch) {
    return this.mutate(async (tx) => {
      const a = await tx.assessment.findFirst({ where: { id } });
      if (!a) throw notFound('Assessment');
      if (body.topicIds) await this.topicsOf(tx, a.courseId, body.topicIds);
      const updated = await tx.assessment.update({
        where: { id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.type !== undefined ? { type: body.type } : {}),
          ...(body.date !== undefined ? { date: fromYmd(body.date) } : {}),
          ...(body.time !== undefined ? { time: body.time ?? null } : {}),
          ...(body.topicIds !== undefined ? { topicIds: body.topicIds } : {}),
          ...(body.done !== undefined ? { done: body.done } : {}),
          ...(body.weightPercent !== undefined ? { weightPercent: body.weightPercent ?? null } : {}),
        },
      });
      return assessmentDto(updated);
    });
  }

  removeAssessment(id: string) {
    return this.mutate(async (tx) => {
      if (!(await tx.assessment.findFirst({ where: { id }, select: { id: true } }))) throw notFound('Assessment');
      await tx.assessment.delete({ where: { id } });
      return { ok: true };
    });
  }

  // ---- Timetable and calendar -----------------------------------------------------------

  fixedEvents() {
    return this.db.tx(async (tx) => {
      const lang = await langOf(tx, who().userId);
      return [
        ...(await tx.fixedEvent.findMany({ orderBy: [{ weekday: 'asc' }, { date: 'asc' }, { start: 'asc' }] })).map(fixedDto),
        ...(await enrolledCourses(tx, who())).flatMap((c) =>
          c.sessions.map((s) => ({
            id: s.id, title: sessionLabel(c, s, lang), kind: 'class', weekday: s.weekday, date: null, start: s.start, end: s.end, travelMinutes: 0, official: true,
          })),
        ),
      ];
    });
  }

  addFixedEvent(body: FixedEventInput) {
    return this.mutate(async (tx) =>
      fixedDto(
        await tx.fixedEvent.create({
          data: { ...who(), title: body.title, kind: body.kind, weekday: body.weekday ?? null, date: body.date ? fromYmd(body.date) : null, start: body.start ?? null, end: body.end ?? null, travelMinutes: body.travelMinutes },
        }),
      ),
    );
  }

  removeFixedEvent(id: string) {
    return this.mutate(async (tx) => {
      if (!(await tx.fixedEvent.findFirst({ where: { id }, select: { id: true } }))) throw notFound('Event');
      await tx.fixedEvent.delete({ where: { id } });
      return { ok: true };
    });
  }

  // ---- Hourly roll-forward ---------------------------------------------------------------

  /**
   * Replans every student whose day has turned over, or whose enrolled courses changed, since
   * their plan was last built, each under their own identity. One student's failure is logged
   * and does not stop the rest.
   */
  async sweep(now = this.clock()): Promise<{ checked: number; replanned: number; failed: number; nudged: number }> {
    const rows = await this.db.client.$queryRaw<{ university_id: string; user_id: string; timezone: string; planned_at: Date | null }[]>`
      SELECT university_id, user_id, timezone, planned_at FROM app_planner_due()`;
    let replanned = 0;
    let failed = 0;
    let nudged = 0;
    // Study reminders go to each person from one place only: the one they planned in most recently.
    const nudgeIn = new Map<string, string>();
    for (const r of [...rows].sort((a, b) => (a.planned_at?.getTime() ?? 0) - (b.planned_at?.getTime() ?? 0))) nudgeIn.set(r.user_id, r.university_id);
    for (const r of rows) {
      const w = { userId: r.user_id, universityId: r.university_id };
      try {
        const done = await withContext(this.db.client, w, async (tx) => {
          const due = await needsReplan(tx, w, await settingsFor(tx, w), now);
          if (due) await replan(tx, w, now);
          // Reminders come due as days pass, so they are written here as well as when read.
          const s = await settingsFor(tx, w);
          await remind(tx, w, localNow(s.timezone, now).today, s.lastReport as PlanReport | null);
          return due;
        });
        if (done) replanned++;
      } catch (e) {
        failed++;
        this.log.error(`Replan failed for one student: ${(e as Error).message}`);
      }
      if (nudgeIn.get(r.user_id) !== r.university_id) continue;
      try {
        nudged += await withContext(this.db.client, w, (tx) => nudge(tx, w, r.timezone, now));
      } catch (e) {
        this.log.error(`Study reminder failed for one student: ${(e as Error).message}`);
      }
    }
    return { checked: rows.length, replanned, failed, nudged };
  }

  // ---- Helpers ----------------------------------------------------------------------------

  /** Runs a change, replans, and returns the new plan. */
  private change(fn: (tx: Tx) => Promise<void>) {
    return this.db.tx(async (tx) => {
      const now = this.clock();
      await fn(tx);
      await replan(tx, who(), now);
      return this.render(tx, await settingsFor(tx, who()), now, {});
    });
  }

  /** Runs a change to the planner's inputs, replans, and returns what fn returned. */
  private mutate<T>(fn: (tx: Tx) => Promise<T>) {
    return this.db.tx(async (tx) => {
      const out = await fn(tx);
      await replan(tx, who(), this.clock());
      return out;
    });
  }

  private async course(tx: Tx, id: string) {
    const c = await tx.studyCourse.findFirst({ where: { id }, select: { id: true } });
    if (!c) throw notFound('Course');
    return c;
  }

  private async topicsOf(tx: Tx, courseId: string, ids: string[]) {
    if (!ids.length) return;
    const n = await tx.studyTopic.count({ where: { courseId, id: { in: ids } } });
    if (n !== new Set(ids).size) throw new BadRequestException('Every topic must belong to the assessment’s course');
  }

  private async render(tx: Tx, s: Awaited<ReturnType<typeof settingsFor>>, now: Date, q: PlanQuery) {
    const { today, nowMinutes } = localNow(s.timezone, now);
    const from = q.from ?? today;
    const to = q.to ?? addDays(today, 6);
    if (to < from) throw new BadRequestException('to must not be before from');
    if (from < addDays(today, -366) || to > addDays(today, 366)) throw new BadRequestException('Ask for at most a year either side of today');
    const report = (s.lastReport as PlanReport | null) ?? { unplaced: [], atRisk: [] };
    const hidden = new Set(report.unplaced.map((u) => u.id));
    const rows = await tx.plannerItem.findMany({
      where: { date: { gte: fromYmd(from), lte: fromYmd(to) } },
      orderBy: [{ date: 'asc' }, { start: 'asc' }],
    });
    return {
      today,
      nowMinutes,
      from,
      to,
      plannedAt: s.plannedAt,
      settings: {
        timezone: s.timezone,
        startTime: s.startTime,
        endTime: s.endTime,
        dailyMinutes: s.dailyMinutes,
        sessionMinutes: s.sessionMinutes,
        breakMinutes: s.breakMinutes,
        daysOff: s.daysOff,
        horizonDays: s.horizonDays,
        freeEvenings: s.freeEvenings,
        eveningStart: s.eveningStart,
      },
      items: rows.filter((r) => !hidden.has(r.id)).map(itemDto),
      unplaced: report.unplaced,
      atRisk: report.atRisk,
    };
  }
}

type AssessmentRow = Awaited<ReturnType<Tx['assessment']['findMany']>>[number];
function assessmentDto(a: AssessmentRow) {
  return { id: a.id, courseId: a.courseId, title: a.title, type: a.type, date: toYmd(a.date), time: a.time, topicIds: a.topicIds, done: a.done, weightPercent: a.weightPercent };
}

type FixedRow = Awaited<ReturnType<Tx['fixedEvent']['findMany']>>[number];
function fixedDto(f: FixedRow) {
  return { id: f.id, title: f.title, kind: f.kind, weekday: f.weekday, date: f.date ? toYmd(f.date) : null, start: f.start, end: f.end, travelMinutes: f.travelMinutes };
}

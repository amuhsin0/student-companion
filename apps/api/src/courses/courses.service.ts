import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { Tx } from '@sc/db';
import type { Lang } from '@sc/planner';
import { COVER_MAX_BYTES } from '@sc/schemas';
import type {
  AnnouncementInput,
  CourseAssessmentInput,
  CourseAssessmentPatch,
  CourseInput,
  CoursePatch,
  CourseQuery,
  CourseSessionInput,
  CourseTopicInput,
  CourseTopicPatch,
  EnrollInput,
} from '@sc/schemas';
import { AuditService } from '../common/audit.service.js';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { sniff } from '../files/sniff.js';
import { isClose, notifyStudents } from '../notifications/notify.js';
import { dayText, notices } from '../notifications/phrases.js';

const notFound = () => new NotFoundException('Course not found');
const toYmd = (d: Date) => d.toISOString().slice(0, 10);
const fromYmd = (s: string) => new Date(`${s}T00:00:00Z`);
type MyRole = 'admin' | 'lecturer' | 'student';

/**
 * Official courses. Everyone sees the courses they are enrolled on; lecturers edit the ones
 * they teach; University Admins run every course and Department Admins their department's.
 * Row-level security enforces the same rules (app_can_edit_course, app_is_course_admin);
 * the checks here give clear errors and keep students to their own courses.
 */
@Injectable()
export class CoursesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  list(q: CourseQuery) {
    return this.db.tx(async (tx) => {
      const mine = await tx.enrollment.findMany({ where: { userId: me() }, select: { courseId: true, role: true } });
      const roleOf = new Map(mine.map((e) => [e.courseId, e.role]));
      const rows = await tx.course.findMany({
        where: {
          archived: q.archived === 'true',
          ...(isUniAdmin() ? {} : { OR: [{ id: { in: [...roleOf.keys()] } }, { departmentId: { in: adminDepartments() } }] }),
        },
        include: { department: { select: { code: true } }, _count: { select: { topics: { where: { parts: { none: {} } } }, enrollments: { where: { role: 'STUDENT' } } } } },
        orderBy: [{ term: 'desc' }, { title: 'asc' }],
      });
      return rows.map((c) => ({
        ...summary(c),
        department: c.department?.code ?? null,
        topics: c._count.topics,
        students: c._count.enrollments,
        myRole: myRole(c.departmentId, roleOf.get(c.id)),
      }));
    });
  }

  get(id: string) {
    return this.db.tx(async (tx) => {
      const { course, role, enrolled } = await this.visible(tx, id);
      // Someone enrolled to study it keeps their own progress, even when they also run it (the owner of a personal space).
      const studying = enrolled === 'STUDENT';
      const full = await tx.course.findUniqueOrThrow({
        where: { id },
        include: {
          department: { select: { id: true, code: true, name: true } },
          topics: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
          assessments: { orderBy: [{ date: 'asc' }, { time: 'asc' }] },
          sessions: { orderBy: [{ weekday: 'asc' }, { start: 'asc' }] },
        },
      });
      const progress = studying ? await tx.courseTopicProgress.findMany({ where: { topicId: { in: full.topics.map((t) => t.id) } } }) : [];
      const status = new Map(progress.map((p) => [p.topicId, p.status]));
      const finished = new Set(studying ? (await tx.courseAssessmentDone.findMany({ where: { assessmentId: { in: full.assessments.map((a) => a.id) } }, select: { assessmentId: true } })).map((d) => d.assessmentId) : []);
      const staff = role !== 'student';
      // Everyone sees who teaches; only staff see the students.
      const roster = await tx.enrollment.findMany({
            where: { courseId: id, ...(staff ? {} : { role: 'LECTURER' }) },
            select: { role: true, createdAt: true, user: { select: { id: true, email: true, displayName: true } } },
            orderBy: [{ role: 'desc' }, { createdAt: 'asc' }],
          });
      return {
        ...summary(course),
        department: full.department,
        myRole: role,
        canEdit: staff,
        canEnroll: role === 'admin',
        studying,
        topics: full.topics.map((t) => ({
          id: t.id, title: t.title, position: t.position, kind: t.kind, parentId: t.parentId, ...(studying ? { status: status.get(t.id) ?? 'new' } : {}),
        })),
        assessments: full.assessments.map((a) => ({ ...assessmentDto(a), ...(studying ? { done: finished.has(a.id) } : {}) })),
        sessions: full.sessions.map(sessionDto),
        lecturers: roster.filter((r) => r.role === 'LECTURER').map((r) => r.user),
        ...(staff ? { students: roster.filter((r) => r.role === 'STUDENT').map((r) => ({ ...r.user, enrolledAt: r.createdAt })) } : {}),
      };
    });
  }

  create(body: CourseInput) {
    return this.db.tx(async (tx) => {
      const departmentId = body.departmentId ?? null;
      if (departmentId && !(await tx.department.findUnique({ where: { id: departmentId }, select: { id: true } }))) throw new BadRequestException('No such department in this university');
      if (!isAdminFor(departmentId)) throw new ForbiddenException(isUniAdmin() ? 'Your role cannot do this' : 'Department Admins create courses in their own department');
      mfaForAdmin();
      const code = body.code ?? null;
      await this.codeFree(tx, code, body.term);
      const c = await tx.course.create({ data: { universityId: ctx().universityId!, ...body, code, color: body.color ?? null, departmentId } });
      // In a personal space the owner studies their own courses: enrol them, so My Planner and the AI Tutor include it.
      if (ctx().personal) await tx.enrollment.create({ data: { universityId: ctx().universityId!, courseId: c.id, userId: me(), role: 'STUDENT' } });
      await this.audit.record(tx, { action: 'course.create', targetType: 'course', targetId: c.id, after: summary(c) });
      return summary(c);
    });
  }

  update(id: string, body: CoursePatch) {
    return this.db.tx(async (tx) => {
      const { course, role } = await this.editable(tx, id);
      const adminOnly = (['code', 'term', 'departmentId', 'archived'] as const).filter((k) => body[k] !== undefined);
      if (role !== 'admin' && adminOnly.length) throw new ForbiddenException(`Only an admin can change ${adminOnly.join(', ')}`);
      if (body.departmentId !== undefined) {
        const d = body.departmentId ?? null;
        if (d && !(await tx.department.findUnique({ where: { id: d }, select: { id: true } }))) throw new BadRequestException('No such department in this university');
        if (!isAdminFor(d)) throw new ForbiddenException('You cannot move a course to that department');
      }
      if (body.code !== undefined || body.term !== undefined) await this.codeFree(tx, body.code === undefined ? course.code : body.code, body.term ?? course.term, id);
      const updated = await tx.course.update({ where: { id }, data: { ...body, contentUpdatedAt: new Date() } });
      await this.audit.record(tx, { action: 'course.update', targetType: 'course', targetId: id, before: summary(course), after: summary(updated) });
      return summary(updated);
    });
  }

  // ---- Cover photo (the course's staff; everyone on the course sees it) --------------------

  setCover(id: string, file: { buffer: Buffer } | undefined) {
    if (!file) throw new BadRequestException('Choose a file to upload');
    if (file.buffer.length > COVER_MAX_BYTES) throw new PayloadTooLargeException('Cover photos can be up to 2 MB');
    const type = sniff(file.buffer);
    if (type?.kind !== 'photo' || type.mime === 'image/heic') throw new UnsupportedMediaTypeException('Choose a photo (JPG, PNG, WebP or GIF)');
    const photo = { mime: type.mime, bytes: new Uint8Array(file.buffer) };
    return this.db.tx(async (tx) => {
      await this.editable(tx, id);
      const has = await tx.courseCover.findFirst({ where: { courseId: id }, select: { courseId: true } });
      if (has) await tx.courseCover.update({ where: { courseId: id }, data: photo });
      else await tx.courseCover.create({ data: { courseId: id, universityId: ctx().universityId!, ...photo } });
      return summary(await tx.course.update({ where: { id }, data: { coverAt: new Date() } }));
    });
  }

  removeCover(id: string) {
    return this.db.tx(async (tx) => {
      await this.editable(tx, id);
      await tx.courseCover.deleteMany({ where: { courseId: id } });
      return summary(await tx.course.update({ where: { id }, data: { coverAt: null } }));
    });
  }

  cover(id: string) {
    return this.db.tx(async (tx) => {
      await this.visible(tx, id);
      const c = await tx.courseCover.findFirst({ where: { courseId: id } });
      if (!c) throw new NotFoundException('This course has no cover photo');
      return { mime: c.mime, bytes: Buffer.from(c.bytes) };
    });
  }

  // ---- Topics, assessments, timetable (the course's staff) --------------------------------

  addTopic(courseId: string, body: CourseTopicInput) {
    return this.content(courseId, 'course.topic.add', async (tx) => {
      const parentId = body.kind === 'topic' ? (body.parentId ?? null) : null;
      if (parentId) await this.lecture(tx, courseId, parentId);
      const position = body.position ?? (await tx.courseTopic.count({ where: { courseId, parentId } }));
      const t = await tx.courseTopic.create({ data: { universityId: ctx().universityId!, courseId, title: body.title, position, kind: body.kind, parentId } });
      return topicDto(t);
    });
  }
  updateTopic(courseId: string, id: string, body: CourseTopicPatch) {
    return this.content(courseId, 'course.topic.update', async (tx) => {
      const t = await this.child(tx.courseTopic.findFirst({ where: { id, courseId }, select: { id: true, kind: true, parentId: true } }), 'Topic');
      let position = body.position;
      if (body.parentId !== undefined && body.parentId !== t.parentId) {
        if (t.kind === 'lecture') throw new BadRequestException('A lecture cannot go inside another');
        if (body.parentId) await this.lecture(tx, courseId, body.parentId);
        // Moved to the end of where it went, unless a place was given.
        position ??= await tx.courseTopic.count({ where: { courseId, parentId: body.parentId } });
      }
      return topicDto(await tx.courseTopic.update({ where: { id }, data: { title: body.title, position, parentId: body.parentId } }));
    });
  }
  removeTopic(courseId: string, id: string) {
    return this.content(courseId, 'course.topic.remove', async (tx) => {
      await this.child(tx.courseTopic.findFirst({ where: { id, courseId }, select: { id: true } }), 'Topic');
      // A lecture goes with the topics inside it.
      const gone = new Set([id, ...(await tx.courseTopic.findMany({ where: { parentId: id }, select: { id: true } })).map((x) => x.id)]);
      await tx.courseTopic.delete({ where: { id } });
      // Assessments that listed them no longer do.
      for (const a of await tx.courseAssessment.findMany({ where: { courseId, topicIds: { hasSome: [...gone] } }, select: { id: true, topicIds: true } })) {
        await tx.courseAssessment.update({ where: { id: a.id }, data: { topicIds: a.topicIds.filter((x) => !gone.has(x)) } });
      }
      return { ok: true };
    });
  }

  addAssessment(courseId: string, body: CourseAssessmentInput) {
    return this.content(courseId, 'course.assessment.add', async (tx) => {
      await this.topicsOf(tx, courseId, body.topicIds);
      const a = await tx.courseAssessment.create({
        data: { universityId: ctx().universityId!, courseId, title: body.title, type: body.type, date: fromYmd(body.date), time: body.time ?? null, weightPercent: body.weightPercent ?? null, topicIds: body.topicIds },
      });
      const c = await this.titleOf(tx, courseId);
      if (!past(a.date)) await notifyStudents(tx, ctx().universityId!, courseId, (lang) => ({ title: notices(lang).newAssessment(a.type, c, a.title), body: dayText(lang, a.date, a.time) }), { urgent: isClose(a.date) });
      return assessmentDto(a);
    });
  }
  updateAssessment(courseId: string, id: string, body: CourseAssessmentPatch) {
    return this.content(courseId, 'course.assessment.update', async (tx) => {
      const before = await this.child(tx.courseAssessment.findFirst({ where: { id, courseId } }), 'Assessment');
      if (body.topicIds) await this.topicsOf(tx, courseId, body.topicIds);
      const a = await tx.courseAssessment.update({
        where: { id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.type !== undefined ? { type: body.type } : {}),
          ...(body.date !== undefined ? { date: fromYmd(body.date) } : {}),
          ...(body.time !== undefined ? { time: body.time ?? null } : {}),
          ...(body.weightPercent !== undefined ? { weightPercent: body.weightPercent ?? null } : {}),
          ...(body.topicIds !== undefined ? { topicIds: body.topicIds } : {}),
        },
      });
      if (a.date.getTime() !== before.date.getTime() || (a.time ?? null) !== (before.time ?? null)) {
        const c = await this.titleOf(tx, courseId);
        const text = (lang: Lang) => ({ title: notices(lang).moved(c, a.title), body: notices(lang).movedBody(dayText(lang, a.date, a.time), dayText(lang, before.date, before.time)) });
        if (!past(a.date) || !past(before.date)) await notifyStudents(tx, ctx().universityId!, courseId, text, { urgent: isClose(a.date) || isClose(before.date) });
      }
      return assessmentDto(a);
    });
  }
  removeAssessment(courseId: string, id: string) {
    return this.content(courseId, 'course.assessment.remove', async (tx) => {
      await this.child(tx.courseAssessment.findFirst({ where: { id, courseId }, select: { id: true } }), 'Assessment');
      await tx.courseAssessment.delete({ where: { id } });
      return { ok: true };
    });
  }

  addSession(courseId: string, body: CourseSessionInput) {
    return this.content(courseId, 'course.session.add', async (tx) =>
      sessionDto(await tx.courseSession.create({ data: { universityId: ctx().universityId!, courseId, kind: body.kind, weekday: body.weekday, start: body.start, end: body.end, location: body.location ?? null } })),
    );
  }
  removeSession(courseId: string, id: string) {
    return this.content(courseId, 'course.session.remove', async (tx) => {
      await this.child(tx.courseSession.findFirst({ where: { id, courseId }, select: { id: true } }), 'Class');
      await tx.courseSession.delete({ where: { id } });
      return { ok: true };
    });
  }

  // ---- Enrolment (admins) -----------------------------------------------------------------

  /** Enrols members of the university by email. Unknown emails and existing enrolments are reported, not errors. */
  enroll(courseId: string, body: EnrollInput) {
    return this.db.tx(async (tx) => {
      const { role, course } = await this.editable(tx, courseId);
      if (role !== 'admin') throw new ForbiddenException('Only an admin can enrol people');
      if (ctx().personal) throw new ForbiddenException('A personal study space is private: nobody else can be enrolled');
      mfaForAdmin();
      const emails = [...new Set(body.emails)];
      const members = await tx.membership.findMany({
        where: { universityId: ctx().universityId, user: { email: { in: emails } } },
        select: { user: { select: { id: true, email: true } } },
      });
      const byEmail = new Map(members.map((m) => [m.user.email, m.user.id]));
      const existing = new Set((await tx.enrollment.findMany({ where: { courseId, userId: { in: [...byEmail.values()] } }, select: { userId: true } })).map((e) => e.userId));
      const add = emails.filter((e) => byEmail.has(e) && !existing.has(byEmail.get(e)!));
      if (add.length) {
        await tx.enrollment.createMany({ data: add.map((e) => ({ universityId: ctx().universityId!, courseId, userId: byEmail.get(e)!, role: body.role })) });
        await this.audit.record(tx, { action: 'course.enroll', targetType: 'course', targetId: courseId, after: { role: body.role, emails: add } });
      }
      return {
        added: add,
        already: emails.filter((e) => byEmail.has(e) && existing.has(byEmail.get(e)!)),
        notMembers: emails.filter((e) => !byEmail.has(e)),
      };
    });
  }
  unenroll(courseId: string, userId: string) {
    return this.db.tx(async (tx) => {
      const { role } = await this.editable(tx, courseId);
      if (role !== 'admin') throw new ForbiddenException('Only an admin can unenrol people');
      mfaForAdmin();
      const e = await tx.enrollment.findFirst({ where: { courseId, userId }, select: { id: true, role: true } });
      if (!e) throw new NotFoundException('Not enrolled');
      await tx.enrollment.delete({ where: { id: e.id } });
      await tx.course.update({ where: { id: courseId }, data: { contentUpdatedAt: new Date() } });
      await this.audit.record(tx, { action: 'course.unenroll', targetType: 'course', targetId: courseId, before: { userId, role: e.role } });
      return { ok: true };
    });
  }

  // ---- Announcements (staff) -------------------------------------------------------------

  /** Sends a message to every student enrolled on the course, as a notification. */
  announce(courseId: string, body: AnnouncementInput) {
    return this.db.tx(async (tx) => {
      const { course } = await this.editable(tx, courseId);
      const sent = await notifyStudents(tx, ctx().universityId!, courseId, { title: `${course.title}: ${body.title}`, body: body.body });
      await this.audit.record(tx, { action: 'course.announce', targetType: 'course', targetId: courseId, after: { title: body.title, sent } });
      return { sent };
    });
  }

  // ---- Helpers ----------------------------------------------------------------------------

  private async titleOf(tx: Tx, courseId: string) {
    return (await tx.course.findFirst({ where: { id: courseId }, select: { title: true } }))?.title ?? '';
  }

  /** A code names one course in a term. Courses without a code never clash. */
  private async codeFree(tx: Tx, code: string | null | undefined, term: string, except?: string) {
    if (!code) return;
    const clash = await tx.course.findFirst({ where: { code, term, ...(except ? { id: { not: except } } : {}) }, select: { id: true } });
    if (clash) throw new ConflictException(`${code} already exists for ${term}`);
  }

    private visible(tx: Tx, id: string) {
    return visibleCourse(tx, id);
  }

  /** As visible(), but the caller must be the course's staff. */
  private editable(tx: Tx, id: string) {
    return editableCourse(tx, id);
  }

  /** A change to a course's content: checked, audited, and marking enrolled plans for rebuilding. */
  private content<T>(courseId: string, action: string, fn: (tx: Tx) => Promise<T>) {
    return this.db.tx(async (tx) => {
      await this.editable(tx, courseId);
      const out = await fn(tx);
      await tx.course.update({ where: { id: courseId }, data: { contentUpdatedAt: new Date() } });
      await this.audit.record(tx, { action, targetType: 'course', targetId: courseId, after: out as object });
      return out;
    });
  }

  private async child<T>(p: Promise<T | null>, what: string): Promise<T> {
    const row = await p;
    if (!row) throw new NotFoundException(`${what} not found`);
    return row;
  }

  /** A lecture of this course, to put a topic in. */
  private async lecture(tx: Tx, courseId: string, id: string) {
    const l = await tx.courseTopic.findFirst({ where: { id, courseId }, select: { kind: true } });
    if (!l) throw new NotFoundException('Lecture not found');
    if (l.kind !== 'lecture') throw new BadRequestException('Topics go inside a lecture, not inside another topic');
  }

  private async topicsOf(tx: Tx, courseId: string, ids: string[]) {
    if (!ids.length) return;
    const n = await tx.courseTopic.count({ where: { courseId, id: { in: ids } } });
    if (n !== new Set(ids).size) throw new BadRequestException('Every topic must belong to this course');
  }
}

const me = () => ctx().userId!;
const roles = () => ctx().roles ?? [];
const isUniAdmin = () => roles().some((r) => r.role === 'UNIVERSITY_ADMIN');
const adminDepartments = () => roles().filter((r) => r.role === 'DEPARTMENT_ADMIN' && r.departmentId).map((r) => r.departmentId!);
const isAdminFor = (departmentId: string | null) => isUniAdmin() || (!!departmentId && adminDepartments().includes(departmentId));
/** Admin powers need a two-factor sign-in, as everywhere else in the API. */
function mfaForAdmin() {
  // A personal space has nobody else's data in it, so its owner needs no second factor.
  if (!ctx().mfa && !ctx().personal) throw new ForbiddenException({ code: 'mfa_required', message: 'Enter a code from your authenticator app to do this' });
}
function myRole(departmentId: string | null, enrolled?: string): MyRole | null {
  if (isAdminFor(departmentId)) return 'admin';
  if (enrolled === 'LECTURER') return 'lecturer';
  if (enrolled === 'STUDENT') return 'student';
  return null;
}

type CourseRow = { id: string; code: string | null; title: string; term: string; description: string; difficulty: number; archived: boolean; departmentId: string | null; tutorMode: string; color: string | null; coverAt: Date | null };
const summary = (c: CourseRow) => ({
  id: c.id, code: c.code, title: c.title, term: c.term, description: c.description, difficulty: c.difficulty, archived: c.archived, departmentId: c.departmentId, tutorMode: c.tutorMode,
  color: c.color, coverAt: c.coverAt,
});
/** Nobody needs to hear about a date that has gone by. A day's grace, as it may still be today where a student is. */
const past = (d: Date) => d.getTime() < Date.now() - 2 * 86_400_000;
const assessmentDto = (a: { id: string; title: string; type: string; date: Date; time: string | null; weightPercent: number | null; topicIds: string[] }) => ({
  id: a.id, title: a.title, type: a.type, date: toYmd(a.date), time: a.time, weightPercent: a.weightPercent, topicIds: a.topicIds,
});
const topicDto = (t: { id: string; title: string; position: number; kind: string; parentId: string | null }) => ({
  id: t.id, title: t.title, position: t.position, kind: t.kind, parentId: t.parentId,
});
const sessionDto = (s: { id: string; kind: string; weekday: number; start: string; end: string; location: string | null }) => ({
  id: s.id, kind: s.kind, weekday: s.weekday, start: s.start, end: s.end, location: s.location,
});

/** The course and the caller's role on it; 404 when they have none (so its existence is not revealed). */
/** The courses the caller sees in My Courses, as a filter: those they are on, and those an admin runs. */
export async function reachableCourses(tx: Tx) {
  if (isUniAdmin()) return {};
  const mine = await tx.enrollment.findMany({ where: { userId: me() }, select: { courseId: true } });
  return { OR: [{ id: { in: mine.map((e) => e.courseId) } }, { departmentId: { in: adminDepartments() } }] };
}

/** The course and the caller's role on it; 404 when they have none (so its existence is not revealed). */
export async function visibleCourse(tx: Tx, id: string) {
  const course = await tx.course.findFirst({ where: { id } });
  if (!course) throw notFound();
  const e = await tx.enrollment.findFirst({ where: { courseId: id, userId: me() }, select: { role: true } });
  const role = myRole(course.departmentId, e?.role);
  if (!role) throw notFound();
  return { course, role, enrolled: e?.role ?? null };
}

/** As visibleCourse(), but the caller must be the course's staff (and admins signed in with two factors). */
export async function editableCourse(tx: Tx, id: string) {
  const v = await visibleCourse(tx, id);
  if (v.role === 'student') throw new ForbiddenException('Only the course’s lecturers and admins can change it');
  if (v.role === 'admin') mfaForAdmin();
  return v as { course: typeof v.course; role: 'admin' | 'lecturer' };
}

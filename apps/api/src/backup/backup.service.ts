import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Tx } from '@sc/db';
import { Backup, PHOTO_MAX_BYTES, PlannerSettingsInput } from '@sc/schemas';
import { gunzipSync, gzipSync } from 'node:zlib';
import { AuditService } from '../common/audit.service.js';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { restoredId } from '../common/restored-id.js';
import { sniff } from '../files/sniff.js';
import { replan, settingsFor, type Who } from '../planner/planner.store.js';

const who = (): Who => ({ userId: ctx().userId!, universityId: ctx().universityId! });
/** Both do a lot in one transaction, so a backup is one moment in time and a restore is all or nothing. */
const TIMEOUT_MS = 120_000;
const MAX_JSON = 60 * 1024 * 1024;
const damaged = () => new BadRequestException('This is not a ZANORA backup file, or it is damaged.');

type Row = { id: string };
/** A table as restore() uses it: which of these ids are here already (and this person's to see), and adding new rows. */
interface Table {
  findMany(a: { where: { id: { in: string[] } }; select: { id: true } }): Promise<Row[]>;
  createMany(a: { data: object[] }): Promise<{ count: number }>;
}
type TableName =
  | 'department' | 'course' | 'courseTopic' | 'courseAssessment' | 'courseSession' | 'studyCourse' | 'studyTopic' | 'assessment' | 'fixedEvent' | 'plannerItem'
  | 'studyNote' | 'flashcard' | 'quiz' | 'quizQuestion' | 'quizAttempt' | 'mistake' | 'tutorThread' | 'tutorMessage' | 'studyFile' | 'document' | 'courseFolder' | 'courseLink';

const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));
/** How a finished exam went, as it can be kept: a mark goes with what it is out of, and is not above it. */
const fairMark = ({ rating, mark, markOf }: { rating: number | null; mark: number | null; markOf: number | null }) =>
  mark !== null && markOf && mark <= markOf ? { rating, mark, markOf } : { rating, mark: null, markOf: null };
const isRow = <T>(x: T | null | undefined | ''): x is T => !!x;

/**
 * The backup file: everything a person keeps in this space, to keep on their own device and put back later, into this account
 * or a new one. The website packs this JSON with their photos, recordings and course materials into one file.
 */
@Injectable()
export class BackupService {
  private readonly log = new Logger('Backup');

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** The backup's JSON, gzipped (a response can be about 4.5 MB at most). */
  async make(): Promise<Buffer> {
    const { userId } = who();
    const personal = !!ctx().personal;
    const mine = { where: { userId } };
    const data = await this.db.tx(async (tx) => {
      const person = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true, school: true, college: true, studyYear: true, goal: true, photo: { select: { bytes: true } } } });
      const enrolled = new Map((await tx.enrollment.findMany({ ...mine, select: { courseId: true, role: true } })).map((e) => [e.courseId, e.role]));
      // In a personal space the courses are this person's own. A university's courses belong to the university.
      const courses = personal ? await tx.course.findMany({ orderBy: { createdAt: 'asc' } }) : [];
      const own = { where: { courseId: { in: courses.map((c) => c.id) } } };
      const files = await tx.studyFile.findMany({ where: { userId, status: 'ready', kind: { not: 'upload' } }, orderBy: { createdAt: 'asc' } });
      const finished = await tx.courseAssessmentDone.findMany(mine);
      return {
        app: 'zanora',
        version: 1,
        createdAt: new Date(),
        person: { ...person, photo: person.photo ? Buffer.from(person.photo.bytes).toString('base64') : null },
        departments: personal ? await tx.department.findMany({ select: { id: true, name: true, code: true } }) : [],
        courses: courses.map((c) => ({ ...c, role: enrolled.get(c.id) ?? null })),
        courseTopics: await tx.courseTopic.findMany(own),
        courseAssessments: await tx.courseAssessment.findMany(own),
        courseSessions: await tx.courseSession.findMany(own),
        topicProgress: await tx.courseTopicProgress.findMany(mine),
        plannerSettings: await tx.plannerSettings.findFirst(mine),
        studyCourses: await tx.studyCourse.findMany(mine),
        studyTopics: await tx.studyTopic.findMany(mine),
        assessments: await tx.assessment.findMany(mine),
        fixedEvents: await tx.fixedEvent.findMany(mine),
        // The planner writes the rest again by itself.
        plannerItems: await tx.plannerItem.findMany({ where: { userId, OR: [{ source: 'student' }, { done: true }, { locked: true }] } }),
        notes: await tx.studyNote.findMany(mine),
        flashcards: await tx.flashcard.findMany(mine),
        quizzes: await tx.quiz.findMany(mine),
        quizQuestions: await tx.quizQuestion.findMany(mine),
        quizAttempts: await tx.quizAttempt.findMany(mine),
        mistakes: await tx.mistake.findMany(mine),
        tutorThreads: await tx.tutorThread.findMany(mine),
        tutorMessages: await tx.tutorMessage.findMany(mine),
        notifications: await tx.notificationPreference.findFirst(mine),
        assessmentsDone: finished.map((d) => d.assessmentId),
        results: finished.filter((d) => d.rating !== null || d.mark !== null),
        folders: await tx.courseFolder.findMany(mine),
        links: await tx.courseLink.findMany(mine),
        documentPlaces: await tx.documentPlace.findMany(mine),
        files: files.map((f) => ({ ...f, thumb: f.thumb ? Buffer.from(f.thumb).toString('base64') : null })),
        documents: await tx.document.findMany({ ...own, orderBy: { createdAt: 'asc' } }),
        covers: courses.filter((c) => c.coverAt).map((c) => c.id),
      };
    }, TIMEOUT_MS);
    // Read back through the same rules as a restore. That drops what a backup does not need, and means a backup that could not be put back is never handed out.
    return gzipSync(JSON.stringify(Backup.parse(JSON.parse(JSON.stringify(data)))));
  }

  /**
   * Puts a backup back: adds what is missing and leaves everything already here as it is, so nothing is ever overwritten and
   * restoring twice is harmless. Returns what it added, and the files the website should now send (with the course or note each goes on).
   */
  async restore(gz: Buffer | undefined) {
    if (!gz?.length) throw new BadRequestException('Choose a file to upload');
    let backup: Backup;
    try {
      backup = Backup.parse(JSON.parse(gunzipSync(gz, { maxOutputLength: MAX_JSON }).toString('utf8')));
    } catch {
      throw damaged();
    }
    try {
      return await this.db.tx((tx) => this.putBack(tx, backup), TIMEOUT_MS);
    } catch (e) {
      // Rows that fit the rules above but not the database's own (a changed file): nothing was saved.
      if (!(e instanceof Prisma.PrismaClientKnownRequestError || e instanceof Prisma.PrismaClientUnknownRequestError)) throw e;
      this.log.warn(`A backup could not be put back: ${e.message.split('\n').at(-1)}`);
      throw damaged();
    }
  }

  private async putBack(tx: Tx, b: Backup) {
    const w = who();
    const personal = !!ctx().personal;
    const table = (name: TableName) => tx[name] as unknown as Table;

    /** Where each old row is now: itself, the copy an earlier restore made, one that is the same thing, or the id it is about to get. And the rows to add. */
    const place = async <T extends Row>(name: TableName, rows: T[], same?: (row: T) => string | undefined) => {
      const here = new Set<string>();
      for (const ids of chunks(rows.flatMap((r) => [r.id, restoredId(w, r.id)]), 5000)) {
        for (const r of await table(name).findMany({ where: { id: { in: ids } }, select: { id: true } })) here.add(r.id);
      }
      const to = new Map<string, string>();
      const fresh: T[] = [];
      for (const r of rows) {
        const copy = restoredId(w, r.id);
        const now = here.has(r.id) ? r.id : here.has(copy) ? copy : same?.(r);
        if (!now && !to.has(r.id)) fresh.push({ ...r, id: copy });
        to.set(r.id, now ?? copy);
      }
      return { to, fresh };
    };
    const add = async (name: TableName, data: object[]) => {
      for (const part of chunks(data, 500)) await table(name).createMany({ data: part });
      return data.length;
    };
    /** Rows whose parent is here, pointed at where that parent is now. */
    const under = <K extends string, X extends Record<K, string>>(key: K, at: Map<string, string>, xs: X[]) => xs.filter((x) => at.has(x[key])).map((x) => ({ ...x, [key]: at.get(x[key])! }));
    const join = (into: Map<string, string>, from: Map<string, string>) => from.forEach((v, k) => into.set(k, v));

    const courseAt = new Map<string, string>();
    const topicAt = new Map<string, string>();
    const testAt = new Map<string, string>();
    const topicsOf = (ids: string[]) => ids.map((t) => topicAt.get(t)).filter(isRow);

    // Their profile comes back where it is empty.
    const user = await tx.user.findUniqueOrThrow({ where: { id: w.userId }, select: { school: true, college: true, studyYear: true, goal: true, photoAt: true } });
    const { school, college, studyYear, goal } = b.person;
    const photo = !user.photoAt && b.person.photo ? Buffer.from(b.person.photo, 'base64') : null;
    const type = photo && photo.length <= PHOTO_MAX_BYTES ? sniff(photo) : null;
    if (photo && type?.kind === 'photo') {
      await tx.userPhoto.deleteMany({ where: { userId: w.userId } });
      await tx.userPhoto.create({ data: { userId: w.userId, mime: type.mime, bytes: new Uint8Array(photo) } });
    }
    await tx.user.update({
      where: { id: w.userId },
      data: {
        school: user.school ?? school, college: user.college ?? college, studyYear: user.studyYear ?? studyYear, goal: user.goal ?? goal,
        ...(type?.kind === 'photo' ? { photoAt: new Date() } : {}),
      },
    });

    // ---- Courses: a personal space's own. In a university, only the courses this person is on are pointed at.
    let courses = 0;
    if (personal) {
      const codes = new Map((await tx.department.findMany({ select: { id: true, code: true } })).map((d) => [d.code, d.id]));
      const departments = await place('department', b.departments, (d) => codes.get(d.code));
      await add('department', departments.fresh.map((d) => ({ ...d, universityId: w.universityId })));

      const now = await tx.course.findMany({ select: { id: true, code: true, title: true, term: true } });
      // The same course typed in again since the backup: what was on it goes back onto that one.
      const placed = await place('course', b.courses, (c) => now.find((n) => n.term === c.term && (c.code ? n.code === c.code : n.title === c.title))?.id);
      join(courseAt, placed.to);
      courses = await add('course', placed.fresh.map(({ role: _, departmentId, ...c }) => ({ ...c, universityId: w.universityId, departmentId: (departmentId && departments.to.get(departmentId)) || null })));
      await tx.enrollment.createMany({ data: placed.fresh.flatMap((c) => (c.role ? [{ ...w, courseId: c.id, role: c.role }] : [])) });

      const on = { where: { courseId: { in: [...new Set(courseAt.values())] } } };
      // A topic is matched by its course, its lecture's title and its own (two lectures may each have an "Introduction").
      const titleIn = (rows: { id: string; title: string }[]) => new Map(rows.map((r) => [r.id, r.title]));
      const testKey = (x: { courseId: string; title: string; date: Date }) => `${x.courseId}|${x.title}|${x.date.toISOString().slice(0, 10)}`;
      const classKey = (x: { courseId: string; weekday: number; start: string; kind: string }) => `${x.courseId}|${x.weekday}|${x.start}|${x.kind}`;
      const topicRows = await tx.courseTopic.findMany(on);
      const hereTitles = titleIn(topicRows);
      const backupTitles = titleIn(b.courseTopics);
      const topicKey = (x: { courseId: string; title: string; parentId: string | null }, titles: Map<string, string>) => `${x.courseId}|${(x.parentId && titles.get(x.parentId)) ?? ''}|${x.title}`;
      const topicsHere = new Map(topicRows.map((x) => [topicKey(x, hereTitles), x.id]));
      const testsHere = new Map((await tx.courseAssessment.findMany(on)).map((x) => [testKey(x), x.id]));
      const classesHere = new Map((await tx.courseSession.findMany(on)).map((x) => [classKey(x), x.id]));

      const topics = await place('courseTopic', under('courseId', courseAt, b.courseTopics), (x) => topicsHere.get(topicKey(x, backupTitles)));
      join(topicAt, topics.to);
      // Lectures before the topics inside them.
      const lecturesFirst = [...topics.fresh].sort((x, y) => Number(!!x.parentId) - Number(!!y.parentId));
      await add('courseTopic', lecturesFirst.map((x) => ({ ...x, universityId: w.universityId, parentId: (x.parentId && topics.to.get(x.parentId)) || null })));
      const tests = await place('courseAssessment', under('courseId', courseAt, b.courseAssessments), (x) => testsHere.get(testKey(x)));
      join(testAt, tests.to);
      await add('courseAssessment', tests.fresh.map((x) => ({ ...x, universityId: w.universityId, topicIds: topicsOf(x.topicIds) })));
      const classes = await place('courseSession', under('courseId', courseAt, b.courseSessions), (x) => classesHere.get(classKey(x)));
      await add('courseSession', classes.fresh.map((x) => ({ ...x, universityId: w.universityId })));
    } else {
      const on = await tx.enrollment.findMany({ where: { userId: w.userId }, select: { courseId: true, course: { select: { topics: { select: { id: true } }, assessments: { select: { id: true } } } } } });
      for (const e of on) {
        courseAt.set(e.courseId, e.courseId);
        e.course.topics.forEach((t) => topicAt.set(t.id, t.id));
        e.course.assessments.forEach((a) => testAt.set(a.id, a.id));
      }
    }
    const known = new Set((await tx.courseTopicProgress.findMany({ where: { userId: w.userId }, select: { topicId: true } })).map((p) => p.topicId));
    const progress = new Map(under('topicId', topicAt, b.topicProgress).filter((p) => !known.has(p.topicId)).map((p) => [p.topicId, p.status]));
    await tx.courseTopicProgress.createMany({ data: [...progress].map(([topicId, status]) => ({ ...w, topicId, status })) });

    const done = [...new Set(b.assessmentsDone.flatMap((id) => testAt.get(id) ?? []))];
    const went = new Map(b.results.map((r) => [testAt.get(r.assessmentId), fairMark(r)]));
    await tx.courseAssessmentDone.createMany({ data: done.map((assessmentId) => ({ ...went.get(assessmentId), ...w, assessmentId })), skipDuplicates: true });

    // ---- My Planner. Its settings come back only where nobody has changed them since.
    const s = await settingsFor(tx, w);
    const untouched = s.startTime === '16:00' && s.endTime === '23:00' && s.dailyMinutes === 180 && s.sessionMinutes === 50 && s.breakMinutes === 10 && !s.daysOff.length && !s.freeEvenings.length;
    const saved = PlannerSettingsInput.safeParse(b.plannerSettings ?? {});
    if (untouched && b.plannerSettings && saved.success) await tx.plannerSettings.update({ where: { id: s.id }, data: saved.data });

    const typed = await place('studyCourse', b.studyCourses);
    join(courseAt, typed.to);
    const plannerCourses = await add('studyCourse', typed.fresh.map((x) => ({ ...x, ...w })));
    const typedTopics = await place('studyTopic', under('courseId', typed.to, b.studyTopics));
    join(topicAt, typedTopics.to);
    await add('studyTopic', typedTopics.fresh.map((x) => ({ ...x, ...w })));
    const typedTests = await place('assessment', under('courseId', typed.to, b.assessments));
    join(testAt, typedTests.to);
    await add('assessment', typedTests.fresh.map((x) => ({ ...x, ...fairMark(x), ...w, topicIds: topicsOf(x.topicIds) })));
    await add('fixedEvent', (await place('fixedEvent', b.fixedEvents)).fresh.map((x) => ({ ...x, ...w })));

    // A course or topic that is not here leaves the row without that label.
    const courseOf = (x: { courseId: string | null }) => ({ courseId: (x.courseId && courseAt.get(x.courseId)) || null });
    const topicOf = (x: { topicId: string | null }) => ({ topicId: (x.topicId && topicAt.get(x.topicId)) || null });
    const items = (await place('plannerItem', b.plannerItems)).fresh;
    await add('plannerItem', items.map((x) => ({ ...x, ...w, ...courseOf(x), ...topicOf(x), assessmentId: (x.assessmentId && testAt.get(x.assessmentId)) || null })));

    // ---- Study Library
    const notesAt = await place('studyNote', b.notes);
    const notes = await add('studyNote', notesAt.fresh.map((x) => ({ ...x, ...w, ...courseOf(x) })));
    const flashcards = await add('flashcard', (await place('flashcard', b.flashcards)).fresh.map((x) => ({ ...x, ...w, ...courseOf(x), ...topicOf(x) })));
    const quizAt = await place('quiz', b.quizzes);
    const quizzes = await add('quiz', quizAt.fresh.map((x) => ({ ...x, ...w, ...courseOf(x), ...topicOf(x) })));
    // A quiz changed since the backup has its own questions now: the old ones are not added beside them.
    const newQuizzes = new Set(quizAt.fresh.map((q) => q.id));
    const questions = await place('quizQuestion', under('quizId', quizAt.to, b.quizQuestions));
    await add('quizQuestion', questions.fresh.filter((x) => newQuizzes.has(x.quizId)).map((x) => ({ ...x, ...w })));
    await add('quizAttempt', (await place('quizAttempt', under('quizId', quizAt.to, b.quizAttempts))).fresh.map((x) => ({ ...x, ...w })));
    const missed = (await place('mistake', b.mistakes)).fresh;
    const mistakes = await add('mistake', missed.map((x) => ({ ...x, ...w, ...courseOf(x), ...topicOf(x), quizQuestionId: (x.quizQuestionId && questions.to.get(x.quizQuestionId)) || null })));

    const threads = await place('tutorThread', b.tutorThreads);
    await add('tutorThread', threads.fresh.map((x) => ({ ...x, ...w, ...courseOf(x) })));
    await add('tutorMessage', (await place('tutorMessage', under('threadId', threads.to, b.tutorMessages))).fresh.map((x) => ({ ...x, ...w })));

    if (!(await tx.notificationPreference.findFirst({ select: { id: true } }))) {
      const n = b.notifications;
      const off = (kind: string) => b.muted.includes(kind);
      if (n) await tx.notificationPreference.create({ data: { ...w, ...n, ...(n.quietFrom && n.quietTo && n.quietFrom !== n.quietTo ? {} : { quietFrom: null, quietTo: null }) } });
      else if (off('study') || off('deadline')) await tx.notificationPreference.create({ data: { ...w, studyLead: off('study') ? null : 10, exams: !off('deadline'), assignments: !off('deadline') } });
    }

    // ---- Useful links and folders, on the courses that are here now.
    await add('courseLink', (await place('courseLink', under('courseId', courseAt, b.links))).fresh.map((x) => ({ ...x, ...w })));
    const folders = await place('courseFolder', under('courseId', courseAt, b.folders));
    await add('courseFolder', folders.fresh.map((x) => ({ ...x, ...w })));
    const placedDocs = new Set((await tx.documentPlace.findMany({ select: { documentId: true } })).map((p) => p.documentId));

    // ---- The files the website sends next: each one's id in the backup, and the course or note it goes on now.
    const copies = b.files.map((f) => restoredId(w, f.id));
    await tx.studyFile.deleteMany({ where: { status: 'uploading', id: { in: copies } } }); // Left half-sent by a restore that was interrupted.
    const newFiles = new Set((await place('studyFile', b.files)).fresh.map((f) => f.id));
    const newDocuments = new Set((await place('document', personal ? b.documents : [])).fresh.map((d) => d.id));
    const covered = new Set((await tx.course.findMany({ where: { coverAt: { not: null } }, select: { id: true } })).map((c) => c.id));
    const send = {
      files: b.files
        .filter((f) => newFiles.has(restoredId(w, f.id)))
        .map((f) => ({ id: f.id, ...courseOf(f), noteId: (f.noteId && notesAt.to.get(f.noteId)) || null, folderId: (f.folderId && folders.to.get(f.folderId)) || null }))
        .filter((f) => !!f.courseId !== !!f.noteId),
      documents: under('courseId', courseAt, b.documents).filter((d) => newDocuments.has(restoredId(w, d.id))).map((d) => {
        const p = b.documentPlaces.find((x) => x.documentId === d.id);
        return { id: d.id, courseId: d.courseId, folderId: (p && !placedDocs.has(restoredId(w, d.id)) && folders.to.get(p.folderId)) || null };
      }),
      covers: personal ? b.covers.flatMap((id) => (courseAt.has(id) && !covered.has(courseAt.get(id)!) ? [{ id, courseId: courseAt.get(id)! }] : [])) : [],
    };

    await replan(tx, w, new Date());
    const added = { courses: courses + plannerCourses, notes, flashcards, quizzes, mistakes };
    await this.audit.record(tx, { action: 'backup.restore', targetType: 'user', targetId: w.userId, after: added });
    return { added, send };
  }
}

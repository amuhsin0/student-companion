import { z } from 'zod';
import { COURSE_COLORS, ENROLLMENT_ROLES, SESSION_KINDS, WebAddress } from './courses.js';
import { OWN_FILE_KINDS } from './files.js';
import { DEFAULT_NOTIFICATION_PREFS, STUDY_LEADS } from './notifications.js';
import { ASSESSMENT_TYPES, RATINGS } from './planner.js';

/** As in Settings › Profile (index.ts, which this file cannot import from). */
const STUDY_YEARS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

// A backup file's contents (data.json inside it). The file comes back from a person's device, so everything in it is checked
// as strictly as if they had typed it. Keys this version does not know are dropped.

const id = z.uuid();
const ref = id.nullable().catch(null);
const when = z.coerce.date();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const text = (max: number, min = 1) => z.string().min(min).max(max).refine((s) => !s.includes('\u0000'));
const status = z.enum(['new', 'studied', 'mastered']);
const points = z.number().min(0).max(10_000).nullable().default(null).catch(null);
/** How a finished exam went. A mark without what it is out of, or above it, is left out where it is put back (see fairMark in the API). */
const howItWent = { rating: z.literal([...RATINGS]).nullable().default(null).catch(null), mark: points, markOf: points };
const rows = <T extends z.ZodType>(row: T, max = 20_000) => z.array(row).max(max).default([]);

export const Backup = z.object({
  app: z.literal('zanora'),
  version: z.literal(1),
  createdAt: when,
  person: z.object({
    displayName: text(120).nullable(), school: text(160).nullable(),
    college: text(160).nullable().default(null).catch(null), studyYear: z.literal([...STUDY_YEARS]).nullable().default(null).catch(null), goal: text(160).nullable().default(null).catch(null),
    /** Their profile photo, as base64. */
    photo: z.string().max(1_500_000).nullable().default(null).catch(null),
  }),
  departments: rows(z.object({ id, name: text(160), code: text(160) }), 200),
  courses: rows(
    z.object({
      id, departmentId: ref, code: text(32).nullable(), title: text(160), term: text(32), description: text(5000, 0), difficulty: z.number().int().min(1).max(5),
      color: z.enum(COURSE_COLORS).nullable().catch(null), archived: z.boolean(), tutorMode: z.enum(['open', 'hints', 'off']), role: z.enum(ENROLLMENT_ROLES).nullable(), createdAt: when,
    }),
    2000,
  ),
  courseTopics: rows(
    z.object({ id, courseId: id, position: z.number().int().min(0).max(1_000_000), title: text(160), kind: z.enum(['topic', 'lecture']).catch('topic'), parentId: ref.default(null) }),
  ),
  courseAssessments: rows(
    z.object({ id, courseId: id, title: text(160), type: z.enum(ASSESSMENT_TYPES), date: when, time: hhmm.nullable(), weightPercent: z.number().int().min(0).max(100).nullable(), topicIds: z.array(id).max(100) }),
  ),
  courseSessions: rows(z.object({ id, courseId: id, kind: z.enum(SESSION_KINDS), weekday: z.number().int().min(0).max(6), start: hhmm, end: hhmm, location: text(120).nullable() })),
  topicProgress: rows(z.object({ topicId: id, status })),
  plannerSettings: z
    .object({
      startTime: hhmm, endTime: hhmm, dailyMinutes: z.number().int(), sessionMinutes: z.number().int(), breakMinutes: z.number().int(),
      daysOff: z.array(z.number().int().min(0).max(6)).max(7), horizonDays: z.number().int(), freeEvenings: z.array(z.number().int().min(0).max(6)).max(7), eveningStart: hhmm,
    })
    .nullable(),
  studyCourses: rows(z.object({ id, title: text(160), difficulty: z.number().int().min(1).max(5), createdAt: when }), 2000),
  studyTopics: rows(z.object({ id, courseId: id, title: text(160), status, position: z.number().int().min(0).max(1_000_000) })),
  assessments: rows(
    z.object({
      id, courseId: id, title: text(160), type: z.enum(ASSESSMENT_TYPES), date: when, time: hhmm.nullable(), topicIds: z.array(id).max(100), done: z.boolean(),
      weightPercent: z.number().int().min(0).max(100).nullable(), ...howItWent,
    }),
  ),
  fixedEvents: rows(
    z.object({
      id, title: text(160), kind: z.enum(['class', 'university', 'personal']), weekday: z.number().int().min(0).max(6).nullable(), date: when.nullable(), start: hhmm.nullable(), end: hhmm.nullable(),
      travelMinutes: z.number().int().min(0).max(600),
    }),
  ),
  plannerItems: rows(
    z.object({
      id, date: when, start: hhmm, minutes: z.number().int().min(1).max(1440), title: text(400), kind: text(40), source: z.enum(['auto', 'student']), locked: z.boolean(), done: z.boolean(),
      courseId: ref, assessmentId: ref, topicId: ref, why: text(1000, 0).nullable(),
    }),
  ),
  notes: rows(z.object({ id, courseId: ref, title: text(160), body: text(200_000, 0), createdAt: when, updatedAt: when })),
  flashcards: rows(
    z.object({
      id, courseId: ref, topicId: ref, front: text(2000), back: text(4000), ease: z.number().min(1.3).max(10), intervalDays: z.number().int().min(0).max(100_000), reps: z.number().int().min(0),
      lapses: z.number().int().min(0), dueDate: when, lastReviewedAt: when.nullable(), createdAt: when,
    }),
  ),
  quizzes: rows(z.object({ id, courseId: ref, topicId: ref, title: text(160), createdAt: when })),
  quizQuestions: rows(
    z
      .object({ id, quizId: id, position: z.number().int().min(0).max(1000), prompt: text(2000), choices: z.array(text(500)).min(2).max(8), answerIndex: z.number().int().min(0), explanation: text(2000, 0).nullable() })
      .refine((q) => q.answerIndex < q.choices.length),
  ),
  quizAttempts: rows(
    z
      .object({ id, quizId: id, score: z.number().int().min(0), total: z.number().int().min(0), answers: z.array(z.number().int().min(-1).max(7)).max(50), createdAt: when })
      .refine((a) => a.score <= a.total),
  ),
  mistakes: rows(
    z.object({
      id, courseId: ref, topicId: ref, source: z.enum(['manual', 'quiz_question']), quizQuestionId: ref, question: text(2000), wrongAnswer: text(2000, 0).nullable(), rightAnswer: text(2000),
      note: text(2000, 0).nullable(), resolved: z.boolean(), resolvedAt: when.nullable(), createdAt: when,
    }),
  ),
  tutorThreads: rows(z.object({ id, courseId: ref, title: text(1000), createdAt: when, updatedAt: when })),
  tutorMessages: rows(
    z.object({
      id, threadId: id, role: z.enum(['user', 'assistant']), content: text(200_000, 0), mode: z.enum(['explain', 'simple', 'steps', 'hints']), citations: z.array(z.record(z.string(), z.unknown())).max(100), createdAt: when,
    }),
  ),
  /** What they chose about notifications. */
  notifications: z
    .object({
      enabled: z.boolean(), studyLead: z.literal([...STUDY_LEADS]).nullable().catch(DEFAULT_NOTIFICATION_PREFS.studyLead), exams: z.boolean(), assignments: z.boolean(),
      quietFrom: hhmm.nullable(), quietTo: hhmm.nullable(),
    })
    .nullable()
    .default(null)
    .catch(null),
  /** Kinds of notification they turned off, in backups from before there were four kinds. */
  muted: z.array(text(40)).max(50).default([]),
  /** Exams and assignments on official courses (courseAssessments, or a university's own) that they had finished. */
  assessmentsDone: z.array(id).max(5000).default([]),
  /** How those went, where they said so. */
  results: rows(z.object({ assessmentId: id, ...howItWent }), 5000),
  // What is in the backup file beside this JSON: the bytes of files/<id>, documents/<id> and covers/<courseId>.
  /** Their own folders on courses, and which folder each file and course material was in. */
  folders: rows(z.object({ id, courseId: id, name: text(80), position: z.number().int().min(0).max(1_000_000), color: z.enum(COURSE_COLORS).nullable().catch(null) }), 2000),
  /** The web pages they keep on courses. */
  links: rows(z.object({ id, courseId: id, name: text(80), url: WebAddress, createdAt: when })),
  documentPlaces: rows(z.object({ documentId: id, folderId: id })),
  files: rows(
    z.object({ id, kind: z.enum(OWN_FILE_KINDS), courseId: ref, noteId: ref, folderId: ref.default(null), title: text(200), filename: text(200), size: z.number().int().min(1), durationSec: z.number().int().min(0).nullable(), thumb: z.string().max(60_000).nullable() }),
  ),
  documents: rows(z.object({ id, courseId: id, title: text(200), filename: text(200), size: z.number().int().min(1), aiEnabled: z.boolean() })),
  covers: z.array(id).max(2000).default([]),
});
export type Backup = z.infer<typeof Backup>;

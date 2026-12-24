import { z } from 'zod';
import { ASSESSMENT_TYPES } from './planner.js';

// Requests for official courses (My Courses). Dates and times are the university's calendar.

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');
const title = z.string().trim().min(1).max(160);

/** How the AI Tutor treats a course: any mode, hints only, or not at all. Set by the course's staff. */
export const COURSE_TUTOR_MODES = ['open', 'hints', 'off'] as const;
export const CourseTutorMode = z.enum(COURSE_TUTOR_MODES);
export type CourseTutorMode = z.infer<typeof CourseTutorMode>;

export const SESSION_KINDS = ['lecture', 'lab', 'tutorial', 'seminar'] as const;
export const ENROLLMENT_ROLES = ['STUDENT', 'LECTURER'] as const;

/** The cover colours a course can have. The website draws each as a gradient. */
export const COURSE_COLORS = ['blue', 'indigo', 'violet', 'purple', 'pink', 'rose', 'red', 'orange', 'amber', 'lime', 'emerald', 'teal', 'cyan', 'brown', 'slate', 'black'] as const;
export type CourseColor = (typeof COURSE_COLORS)[number];
/** A cover photo, which the website makes smaller before sending. */
export const COVER_MAX_BYTES = 2 * 1024 * 1024;

const courseFields = {
  /** Optional: an empty code means none. */
  code: z.string().trim().max(32).nullish().transform((s) => (s === undefined ? undefined : s ? s.toUpperCase() : null)),
  title,
  term: z.string().trim().min(1).max(32),
  description: z.string().trim().max(5000),
  difficulty: z.number().int().min(1).max(5),
  departmentId: z.uuid().nullish(),
  color: z.enum(COURSE_COLORS).nullish(),
};
export const CourseInput = z.object({ ...courseFields, description: courseFields.description.default(''), difficulty: courseFields.difficulty.default(3) });
export type CourseInput = z.infer<typeof CourseInput>;
export const CoursePatch = z.object({ ...courseFields, archived: z.boolean(), tutorMode: CourseTutorMode }).partial();
export type CoursePatch = z.infer<typeof CoursePatch>;
export const CourseQuery = z.object({ archived: z.enum(['true', 'false']).optional() });
export type CourseQuery = z.infer<typeof CourseQuery>;

/** A topic, or a lecture: a heading that holds topics of its own. A topic can go inside a lecture (one level only). */
export const COURSE_TOPIC_KINDS = ['topic', 'lecture'] as const;
export const CourseTopicInput = z
  .object({
    title,
    position: z.number().int().min(0).max(1000).optional(),
    kind: z.enum(COURSE_TOPIC_KINDS).default('topic'),
    /** The lecture to put a topic in. */
    parentId: z.uuid().nullish(),
  })
  .refine((t) => !(t.kind === 'lecture' && t.parentId), { message: 'A lecture cannot go inside another', path: ['parentId'] });
export type CourseTopicInput = z.infer<typeof CourseTopicInput>;
/** Renames or moves one. A topic can move into a lecture, into another, or out (parentId null). */
export const CourseTopicPatch = z
  .object({ title, position: z.number().int().min(0).max(1000), parentId: z.uuid().nullable() })
  .partial()
  .refine((p) => Object.values(p).some((v) => v !== undefined), { message: 'Nothing to change' });
export type CourseTopicPatch = z.infer<typeof CourseTopicPatch>;

/** A person's own folder for a course's files. */
export const FolderInput = z.object({ name: z.string().trim().min(1).max(80), color: z.enum(COURSE_COLORS).optional() });
export type FolderInput = z.infer<typeof FolderInput>;
export const FolderPatch = z
  .object({ name: z.string().trim().min(1).max(80), position: z.number().int().min(0).max(1000), color: z.enum(COURSE_COLORS) })
  .partial()
  .refine((p) => Object.values(p).some((v) => v !== undefined), { message: 'Nothing to change' });
export type FolderPatch = z.infer<typeof FolderPatch>;
/** The address of a web page, whole: http or https only, so tapping a link never runs anything in the app. */
export const WebAddress = z.string().trim().max(2000).regex(/^https?:\/\/\S+$/i, 'Enter the address of a web page').pipe(z.url('Enter the address of a web page'));
/** A web page a person keeps on a course, under a name of their own. */
export const LinkInput = z.object({ name: z.string().trim().min(1).max(80), url: WebAddress });
export type LinkInput = z.infer<typeof LinkInput>;
export const LinkPatch = LinkInput.partial().refine((p) => Object.values(p).some((v) => v !== undefined), { message: 'Nothing to change' });
export type LinkPatch = z.infer<typeof LinkPatch>;
/** Puts a file or a course material in one of the person's folders, or takes it out (null). */
export const FolderPlace = z.object({ folderId: z.uuid().nullable() });
export type FolderPlace = z.infer<typeof FolderPlace>;

const assessmentFields = {
  title,
  type: z.enum(ASSESSMENT_TYPES),
  date: z.iso.date(),
  time: hhmm.nullish(),
  weightPercent: z.number().int().min(0).max(100).nullish(),
  topicIds: z.array(z.uuid()).max(100),
};
export const CourseAssessmentInput = z.object({ ...assessmentFields, topicIds: assessmentFields.topicIds.default([]) });
export type CourseAssessmentInput = z.infer<typeof CourseAssessmentInput>;
export const CourseAssessmentPatch = z.object(assessmentFields).partial();
export type CourseAssessmentPatch = z.infer<typeof CourseAssessmentPatch>;

export const CourseSessionInput = z
  .object({
    kind: z.enum(SESSION_KINDS).default('lecture'),
    weekday: z.number().int().min(0).max(6),
    start: hhmm,
    end: hhmm,
    location: z.string().trim().max(120).nullish(),
  })
  .refine((s) => s.start < s.end, { message: 'Start must be before end', path: ['end'] });
export type CourseSessionInput = z.infer<typeof CourseSessionInput>;

export const EnrollInput = z.object({
  emails: z.array(z.email().toLowerCase()).min(1).max(500),
  role: z.enum(ENROLLMENT_ROLES).default('STUDENT'),
});
export type EnrollInput = z.infer<typeof EnrollInput>;

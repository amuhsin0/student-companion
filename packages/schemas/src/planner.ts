import { z } from 'zod';

// Requests for the student's own planner (My Planner). Times are the student's wall clock,
// dates are calendar days in the student's time zone (planner_settings.timezone).

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');
const ymd = z.iso.date();
const title = z.string().trim().min(1).max(160);

export const ASSESSMENT_TYPES = ['final', 'midterm', 'quiz', 'lab', 'assignment', 'project', 'report'] as const;
export const TOPIC_STATUSES = ['new', 'studied', 'mastered'] as const;
export const FIXED_KINDS = ['class', 'university', 'personal'] as const;

const validZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const PlannerSettingsInput = z
  .object({
    timezone: z.string().refine(validZone, 'Unknown time zone'),
    startTime: hhmm,
    endTime: hhmm,
    dailyMinutes: z.number().int().min(30).max(720),
    sessionMinutes: z.number().int().min(15).max(180),
    breakMinutes: z.number().int().min(0).max(60),
    daysOff: z.array(z.number().int().min(0).max(6)).max(6).transform((d) => [...new Set(d)].sort()),
    horizonDays: z.number().int().min(1).max(28),
    /** Evenings kept free: nothing planned after eveningStart on these weekdays. */
    freeEvenings: z.array(z.number().int().min(0).max(6)).max(7).transform((d) => [...new Set(d)].sort()),
    eveningStart: hhmm,
  })
  .partial()
  .refine((s) => !s.startTime || !s.endTime || s.startTime < s.endTime, { message: 'Start must be before end', path: ['endTime'] });
export type PlannerSettingsInput = z.infer<typeof PlannerSettingsInput>;

// Each *Patch is built from the fields without their defaults: a field left out of an edit is
// left alone, not reset to its default.

const courseFields = { title, difficulty: z.number().int().min(1).max(5) };
export const StudyCourseInput = z.object({ ...courseFields, difficulty: courseFields.difficulty.default(3) });
export type StudyCourseInput = z.infer<typeof StudyCourseInput>;
export const StudyCoursePatch = z.object(courseFields).partial();
export type StudyCoursePatch = z.infer<typeof StudyCoursePatch>;

const topicFields = { title, status: z.enum(TOPIC_STATUSES) };
export const StudyTopicInput = z.object({ ...topicFields, status: topicFields.status.default('new') });
export type StudyTopicInput = z.infer<typeof StudyTopicInput>;
export const StudyTopicPatch = z.object(topicFields).partial();
export type StudyTopicPatch = z.infer<typeof StudyTopicPatch>;

const assessmentFields = {
  title,
  type: z.enum(ASSESSMENT_TYPES),
  date: ymd,
  time: hhmm.nullish(),
  topicIds: z.array(z.uuid()).max(100),
  done: z.boolean(),
  /** Share of the course grade, 0–100. */
  weightPercent: z.number().int().min(0).max(100).nullish(),
};
/** How a finished exam or assignment went, from bad (1) to excellent (5). */
export const RATINGS = [1, 2, 3, 4, 5] as const;
/** A mark such as 17.5 out of 20. */
const points = (min: number) => z.number().min(min).max(10_000).transform((n) => Math.round(n * 100) / 100);
const result = {
  rating: z.literal([...RATINGS]).nullable(),
  mark: points(0).nullable(),
  markOf: points(0.01).nullable(),
};
export const AssessmentInput = z.object({
  courseId: z.uuid(),
  ...assessmentFields,
  topicIds: assessmentFields.topicIds.default([]),
  done: assessmentFields.done.default(false),
});
export type AssessmentInput = z.infer<typeof AssessmentInput>;
/** Saying how it went also says it is finished; saying it is not finished takes that back. */
export const AssessmentPatch = z
  .object({ ...assessmentFields, ...result })
  .partial()
  .refine((a) => (a.mark == null) === (a.markOf == null), { message: 'Give the mark and what it is out of, or neither', path: ['markOf'] })
  .refine((a) => a.mark == null || a.markOf == null || a.mark <= a.markOf, { message: 'The mark is more than it is out of', path: ['mark'] })
  .refine((a) => a.done !== false || (a.rating == null && a.mark == null), { message: 'Finish it first', path: ['done'] });
export type AssessmentPatch = z.infer<typeof AssessmentPatch>;

/** A weekly class (weekday) or a dated event (date). No start/end means all day: no study that day. */
export const FixedEventInput = z
  .object({
    title,
    kind: z.enum(FIXED_KINDS),
    weekday: z.number().int().min(0).max(6).nullish(),
    date: ymd.nullish(),
    start: hhmm.nullish(),
    end: hhmm.nullish(),
    /** Minutes to get there and back, kept free around it. */
    travelMinutes: z.number().int().min(0).max(240).default(0),
  })
  .refine((f) => (f.weekday == null) !== (f.date == null), { message: 'Give either a weekday or a date', path: ['date'] })
  .refine((f) => (f.start == null) === (f.end == null), { message: 'Give both start and end, or neither', path: ['end'] })
  .refine((f) => !f.start || !f.end || f.start < f.end, { message: 'Start must be before end', path: ['end'] });
export type FixedEventInput = z.infer<typeof FixedEventInput>;

/** A session the student adds themself. The planner never moves it. */
export const PlannerItemInput = z.object({
  date: ymd,
  start: hhmm,
  minutes: z.number().int().min(5).max(600),
  title,
  courseId: z.uuid().nullish(),
});
export type PlannerItemInput = z.infer<typeof PlannerItemInput>;

/** Changing the date, start or length of a planner session locks it, so replanning leaves it there. */
export const PlannerItemPatch = z
  .object({
    done: z.boolean(),
    locked: z.boolean(),
    date: ymd,
    start: hhmm,
    minutes: z.number().int().min(5).max(600),
    title,
  })
  .partial();
export type PlannerItemPatch = z.infer<typeof PlannerItemPatch>;

export const PlanQuery = z.object({
  from: ymd.optional(),
  to: ymd.optional(),
});
export type PlanQuery = z.infer<typeof PlanQuery>;

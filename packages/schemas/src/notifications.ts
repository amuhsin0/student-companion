import { z } from 'zod';

// Requests for Notifications: a person's own messages, what they chose about them, and course announcements from staff.

/** The four kinds there are. ai_budget is for admins only: the AI Tutor's monthly allowance is running out. */
export const NOTIFICATION_KINDS = ['study', 'exam', 'assignment', 'course', 'ai_budget'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NotificationQuery = z.object({
  unread: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  /** An ISO time: only notifications created before it (for the next page). */
  before: z.iso.datetime().optional(),
});
export type NotificationQuery = z.infer<typeof NotificationQuery>;

/** How long before a planned session its reminder can come, in minutes. */
export const STUDY_LEADS = [0, 5, 10, 15, 30, 60] as const;
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');

export const NotificationPrefs = z.object({
  /** Off: no reminders, nothing pushed, no unread count. */
  enabled: z.boolean(),
  /** Minutes before a planned session; null for no study reminders. */
  studyLead: z.literal([...STUDY_LEADS]).nullable(),
  exams: z.boolean(),
  assignments: z.boolean(),
  /** When nothing is pushed, "HH:MM" where the person is. It can run past midnight. Null: no quiet hours. */
  quiet: z.object({ from: clock, to: clock }).refine((q) => q.from !== q.to, { message: 'Quiet hours must start and end at different times', path: ['to'] }).nullable(),
});
export type NotificationPrefs = z.infer<typeof NotificationPrefs>;

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = { enabled: true, studyLead: 10, exams: true, assignments: true, quiet: { from: '22:00', to: '08:00' } };

/** Only what changes. */
export const NotificationPrefsInput = NotificationPrefs.partial();
export type NotificationPrefsInput = z.infer<typeof NotificationPrefsInput>;

/** A message from a course's lecturers or admins to every student enrolled on it. */
export const AnnouncementInput = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(4000),
});
export type AnnouncementInput = z.infer<typeof AnnouncementInput>;

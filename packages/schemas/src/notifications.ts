import { z } from 'zod';

// Requests for Notifications: a person's own in-app messages, and course announcements from staff.

export const NOTIFICATION_KINDS = ['study', 'announcement', 'course_change', 'enrolled', 'deadline', 'at_risk', 'ai_budget'] as const;
export const NotificationKind = z.enum(NOTIFICATION_KINDS);
export type NotificationKind = z.infer<typeof NotificationKind>;

export const NotificationQuery = z.object({
  unread: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  /** An ISO time: only notifications created before it (for the next page). */
  before: z.iso.datetime().optional(),
});
export type NotificationQuery = z.infer<typeof NotificationQuery>;

export const NotificationPrefsInput = z.object({
  muted: z.array(NotificationKind).max(NOTIFICATION_KINDS.length),
  /** When study reminders come, "HH:MM" where the person is; null for around the time they usually study. Left out: unchanged. */
  studyTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)').nullable().optional(),
});
export type NotificationPrefsInput = z.infer<typeof NotificationPrefsInput>;

/** A message from a course's lecturers or admins to every student enrolled on it. */
export const AnnouncementInput = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(4000),
});
export type AnnouncementInput = z.infer<typeof AnnouncementInput>;

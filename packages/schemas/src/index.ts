import { z } from 'zod';

/** Roles a person can hold inside one university. Platform Owner is a flag on the user, not a membership. */
export const Role = z.enum(['UNIVERSITY_ADMIN', 'DEPARTMENT_ADMIN', 'LECTURER', 'STUDENT']);
export type Role = z.infer<typeof Role>;

export const ADMIN_ROLES: readonly Role[] = ['UNIVERSITY_ADMIN', 'DEPARTMENT_ADMIN'];

const slug = z
  .string()
  .min(2)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens');

export const CreateUniversity = z.object({
  name: z.string().trim().min(2).max(160),
  slug,
  region: z.enum(['eu', 'us', 'uk', 'me', 'apac']),
  firstAdminEmail: z.email().toLowerCase(),
});
export type CreateUniversity = z.infer<typeof CreateUniversity>;

export const CreateDepartment = z.object({
  name: z.string().trim().min(2).max(160),
  /** Needed in a university; in a personal space the name stands in for it. */
  code: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .regex(/^[A-Za-z0-9-]+$/)
    .transform((s) => s.toUpperCase())
    .optional(),
});
export type CreateDepartment = z.infer<typeof CreateDepartment>;

export const AddMembership = z
  .object({
    email: z.email().toLowerCase(),
    role: Role,
    departmentId: z.uuid().optional(),
  })
  .refine((m) => m.role !== 'DEPARTMENT_ADMIN' || m.departmentId, {
    message: 'A Department Admin needs a department',
    path: ['departmentId'],
  });
export type AddMembership = z.infer<typeof AddMembership>;

export const AuditQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.iso.datetime().optional(),
});
export type AuditQuery = z.infer<typeof AuditQuery>;

export const DevLogin = z.object({
  email: z.email().toLowerCase(),
  name: z.string().trim().max(120).optional(),
  mfa: z.boolean().default(false),
});
export type DevLogin = z.infer<typeof DevLogin>;

export * from './planner.js';
export * from './library.js';
export * from './courses.js';
export * from './notifications.js';
export * from './tutor.js';
export * from './files.js';
export * from './backup.js';

/** The languages the app speaks: English, Arabic, Kurdish Sorani and Kurdish Badini. */
export const Locale = z.enum(['en', 'ar', 'ckb', 'kmr']);
export type Locale = z.infer<typeof Locale>;

/** A profile photo as uploaded: the website sends one of about 640 px. */
export const PHOTO_MAX_BYTES = 1024 * 1024;
/** The year they study in: 1 to 7, and 8 for a postgraduate. */
export const STUDY_YEARS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
const ownLine = z.string().trim().max(160).nullable().transform((s) => s || null).optional();

/** Settings › Profile, and the app language. Any of them. An empty school, college or goal removes it. */
export const ProfilePatch = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    school: ownLine,
    college: ownLine,
    studyYear: z.literal([...STUDY_YEARS]).nullable().optional(),
    goal: ownLine,
    locale: Locale.optional(),
    emailDigest: z.boolean().optional(),
  })
  .refine((p) => Object.values(p).some((v) => v !== undefined), { message: 'Nothing to change' });
export type ProfilePatch = z.infer<typeof ProfilePatch>;

/** A 6-digit authenticator code, or a recovery code such as "k7d2m-q9xpa". */
export const MfaCode = z.object({ code: z.string().trim().min(6).max(20) });
export type MfaCode = z.infer<typeof MfaCode>;

/** Settings › Delete my account: the person types their own email address to confirm. */
export const DeleteAccount = z.object({ confirm: z.string().trim().toLowerCase() });
export type DeleteAccount = z.infer<typeof DeleteAccount>;

/** Platform Owner: turn off someone's two-step sign-in when they have lost their phone and recovery codes. */
export const ResetTwoStep = z.object({ email: z.email().toLowerCase() });
export type ResetTwoStep = z.infer<typeof ResetTwoStep>;

import { z } from 'zod';

// A person's own photos, voice recordings and PDFs, and large files on their way to becoming course materials. The host limits each
// request to about 4.5 MB, so files are sent and fetched in parts of FILE_PART_BYTES (the last one may be shorter).

export const FILE_PART_BYTES = 3 * 1024 * 1024;
/** What a person keeps for themselves on a course or a note. A PDF is one the app made from their photos. */
export const OWN_FILE_KINDS = ['photo', 'audio', 'pdf'] as const;
export const FILE_KINDS = [...OWN_FILE_KINDS, 'upload'] as const;
export type FileKind = (typeof FILE_KINDS)[number];
const MB = 1024 * 1024;
/** The largest file of each kind. A recording is about 14 MB an hour. */
export const FILE_MAX_BYTES: Record<FileKind, number> = { photo: 15 * MB, audio: 60 * MB, pdf: 30 * MB, upload: 15 * MB };
/** How many parts a file of this size is sent in. */
export const partsOf = (size: number) => Math.max(1, Math.ceil(size / FILE_PART_BYTES));

const title = z.string().trim().min(1).max(200);

/** Announces a file. Its parts follow, then "complete". It goes on one course or one note. */
export const FileBegin = z
  .object({
    kind: z.enum(FILE_KINDS),
    title,
    filename: z.string().trim().min(1).max(200),
    size: z.number().int().min(1),
    courseId: z.uuid().nullish(),
    noteId: z.uuid().nullish(),
    durationSec: z.number().int().min(0).max(86_400).nullish(),
    /** A small preview of a photo, or of a PDF's first page: base64 of a JPEG, PNG or WebP. */
    thumb: z.string().max(60_000).regex(/^[A-Za-z0-9+/]+={0,2}$/).nullish(),
    /** From a backup: the file this one replaces, so restoring twice does not add it twice. */
    restoreOf: z.uuid().optional(),
    /** One of the person's folders on the course. */
    folderId: z.uuid().nullish(),
  })
  .refine((f) => !!f.courseId !== !!f.noteId, { message: 'A file goes on a course or a note', path: ['courseId'] })
  .refine((f) => f.kind !== 'upload' || !!f.courseId, { message: 'Course materials go on a course', path: ['courseId'] })
  .refine((f) => !f.folderId || !!f.courseId, { message: 'Folders are on courses', path: ['folderId'] });
export type FileBegin = z.infer<typeof FileBegin>;

export const FilePatch = z
  .object({ title, folderId: z.uuid().nullable() })
  .partial()
  .refine((p) => Object.values(p).some((v) => v !== undefined), { message: 'Nothing to change' });
export type FilePatch = z.infer<typeof FilePatch>;
export const FileQuery = z
  .object({ courseId: z.uuid().optional(), noteId: z.uuid().optional() })
  .refine((q) => !!q.courseId !== !!q.noteId, { message: 'Ask for one course or one note' });
export type FileQuery = z.infer<typeof FileQuery>;

/** Turns an uploaded file (kind upload) into course material. */
export const DocumentFromUpload = z.object({
  fileId: z.uuid(),
  title: title.optional(),
  aiEnabled: z.boolean().optional(),
  restoreOf: z.uuid().optional(),
});
export type DocumentFromUpload = z.infer<typeof DocumentFromUpload>;

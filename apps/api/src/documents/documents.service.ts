import { BadRequestException, ConflictException, Injectable, NotFoundException, PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import { Prisma, type Tx } from '@sc/db';
import { FILE_PART_BYTES, type DocumentFields, type DocumentFromUpload, type DocumentPatch } from '@sc/schemas';
import { AuditService } from '../common/audit.service.js';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { restoredId } from '../common/restored-id.js';
import { editableCourse, visibleCourse } from '../courses/courses.service.js';
import { FileStore } from '../files/file-store.js';
import { FilesService } from '../files/files.service.js';
import { notifyStudents } from '../notifications/notify.js';
import { notices } from '../notifications/phrases.js';
import { ExtractError, extractPages, kindOf, MAX_BYTES, mimeOf, passages } from './extract.js';

const notFound = () => new NotFoundException('Document not found');

type DocRow = { id: string; courseId: string; title: string; filename: string; mime: string; size: number; status: string; error: string | null; pageCount: number; aiEnabled: boolean; createdAt: Date; updatedAt: Date };
const dto = (d: DocRow) => ({
  id: d.id, courseId: d.courseId, title: d.title, filename: d.filename, mime: d.mime, size: d.size, status: d.status,
  error: d.error, pageCount: d.pageCount, aiEnabled: d.aiEnabled, createdAt: d.createdAt, updatedAt: d.updatedAt,
});

export interface Hit { chunkId: string; documentId: string; courseId: string; title: string; page: number; text: string; rank: number }

/**
 * Searches passages the caller may see (row-level security: enrolled on the course, or its
 * staff). With aiOnly, only documents the lecturer has made available to the AI Tutor.
 */
export async function searchPassages(tx: Tx, q: string, opts: { courseIds?: string[]; aiOnly?: boolean; limit?: number } = {}): Promise<Hit[]> {
  const limit = opts.limit ?? 8;
  const courses = opts.courseIds;
  if (courses && !courses.length) return [];
  // websearch_to_tsquery ANDs every word; a question rarely matches all of them, so the words are ORed instead.
  const words = [...new Set(q.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])].slice(0, 30);
  if (!words.length) return [];
  const query = words.join(' OR ');
  const rows = await tx.$queryRaw<{ chunk_id: string; document_id: string; course_id: string; title: string; page: number; text: string; rank: number }[]>`
    SELECT c.id AS chunk_id, c.document_id, c.course_id, d.title, c.page, c.text,
           ts_rank_cd(c.tsv, websearch_to_tsquery('english', ${query})) AS rank
    FROM document_chunk c JOIN document d ON d.id = c.document_id
    WHERE c.tsv @@ websearch_to_tsquery('english', ${query})
      AND d.status = 'ready'
      ${opts.aiOnly ? Prisma.sql`AND d.ai_enabled` : Prisma.empty}
      ${courses ? Prisma.sql`AND c.course_id IN (${Prisma.join(courses.map((id) => Prisma.sql`${id}::uuid`))})` : Prisma.empty}
    ORDER BY rank DESC, c.position ASC
    LIMIT ${limit}`;
  return rows.map((r) => ({ chunkId: r.chunk_id, documentId: r.document_id, courseId: r.course_id, title: r.title, page: r.page, text: r.text, rank: Number(r.rank) }));
}

/**
 * Course materials. A course's lecturers and admins upload, rename, hide from the tutor and
 * delete them; everyone enrolled reads them. Text is extracted when the file is uploaded.
 */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly store: FileStore,
  ) {}

  list(courseId: string) {
    return this.db.tx(async (tx) => {
      await visibleCourse(tx, courseId);
      const docs = await tx.document.findMany({ where: { courseId }, orderBy: { createdAt: 'desc' } });
      // Which of the caller's own folders each is in (row-level security shows only theirs).
      const places = new Map((await tx.documentPlace.findMany({ where: { documentId: { in: docs.map((d) => d.id) } } })).map((p) => [p.documentId, p.folderId]));
      return docs.map((d) => ({ ...dto(d), folderId: places.get(d.id) ?? null }));
    });
  }

  get(id: string) {
    return this.db.tx(async (tx) => dto(await this.find(tx, id)));
  }

  /** The page texts as extracted, for the in-app reader. */
  text(id: string) {
    return this.db.tx(async (tx) => {
      const d = await this.find(tx, id);
      const chunks = await tx.documentChunk.findMany({ where: { documentId: id }, orderBy: { position: 'asc' }, select: { id: true, page: true, text: true } });
      return { ...dto(d), passages: chunks };
    });
  }

  async file(id: string) {
    const { d, f } = await this.db.tx(async (tx) => {
      const d = await this.find(tx, id);
      const f = await tx.documentFile.findFirst({ where: { documentId: id } });
      if (!f) throw notFound();
      await this.store.countDownload(tx, d.size);
      return { d, f };
    });
    return { filename: d.filename, mime: d.mime, bytes: await this.store.read(f) };
  }

  async part(id: string, n: number) {
    const start = n * FILE_PART_BYTES;
    const { f, length } = await this.db.tx(async (tx) => {
      const d = await this.find(tx, id);
      if (n < 0 || start >= d.size) throw notFound();
      const length = Math.min(FILE_PART_BYTES, d.size - start);
      // Only the part is read from the database, not the whole file.
      const [f] = await tx.$queryRaw<{ bytes: Uint8Array<ArrayBuffer> | null; objectKey: string | null }[]>`
        SELECT substring(bytes FROM ${start + 1}::int FOR ${length}::int) AS bytes, object_key AS "objectKey" FROM document_file WHERE document_id = ${id}::uuid`;
      if (!f) throw notFound();
      await this.store.countDownload(tx, length);
      return { f, length };
    });
    return f.bytes ? Buffer.from(f.bytes) : this.store.read(f, { start, length });
  }

  /** Turns a file that was sent in parts into course material. The parts are gone afterwards, whether or not it could be used. */
  async fromUpload(courseId: string, body: DocumentFromUpload) {
    const id = body.restoreOf && restoredId({ userId: ctx().userId!, universityId: ctx().universityId! }, body.restoreOf);
    const file = await this.db.tx(async (tx) => {
      const f = await this.files.uploaded(tx, body.fileId, courseId);
      await tx.studyFile.delete({ where: { id: body.fileId } });
      if (id && (await tx.document.findFirst({ where: { id }, select: { id: true } }))) throw new ConflictException('That file is already here');
      return f;
    }, 60_000);
    return this.upload(courseId, file, { ...(body.title ? { title: body.title } : {}) }, { ...(id ? { id } : {}), ...(body.aiEnabled !== undefined ? { aiEnabled: body.aiEnabled } : {}) });
  }

  /** restored: from a backup, so it keeps its id and nobody is told about "new material". */
  async upload(courseId: string, file: { originalname: string; buffer: Buffer; size: number } | undefined, fields: DocumentFields, restored: { id?: string; aiEnabled?: boolean } = {}) {
    if (!file) throw new BadRequestException('Choose a file to upload');
    if (file.size > MAX_BYTES) throw new PayloadTooLargeException('Files can be up to 15 MB');
    const filename = file.originalname.replace(/[\\/]/g, '_').slice(0, 200) || 'document';
    const kind = kindOf(file.buffer, filename);
    if (!kind) throw new UnsupportedMediaTypeException('Upload a PDF, or a plain text or Markdown file');

    // Extract first, outside the transaction: a damaged file is saved as failed, with the reason.
    let pages: string[] = [];
    let error: string | null = null;
    try {
      pages = await extractPages(file.buffer, kind);
      if (!pages.some((p) => p.trim())) error = 'No text was found. Scanned pages need text recognition, which is not available yet.';
    } catch (e) {
      error = e instanceof ExtractError ? e.message : 'The file could not be read.';
    }
    const parts = error ? [] : passages(pages);

    // Nothing is put away for someone who may not add it, or when there is no room.
    await this.db.tx(async (tx) => {
      await editableCourse(tx, courseId);
      await this.files.checkRoom(tx, file.size);
    });
    const kept = await this.store.keep(file.buffer);
    return this.db.tx(async (tx) => {
      const { course } = await editableCourse(tx, courseId);
      const universityId = ctx().universityId!;
      const d = await tx.document.create({
        data: {
          ...restored, universityId, courseId, uploadedBy: ctx().userId!, filename, mime: mimeOf(kind, filename), size: file.size,
          title: fields.title ?? filename.replace(/\.[^.]+$/, ''), status: error ? 'failed' : 'ready', error, pageCount: pages.length,
        },
      });
      await this.store.saved(tx, kept);
      await tx.documentFile.create({ data: { documentId: d.id, universityId, ...kept } });
      if (parts.length) await tx.documentChunk.createMany({ data: parts.map((p) => ({ ...p, universityId, documentId: d.id, courseId })) });
      await this.audit.record(tx, { action: 'document.upload', targetType: 'document', targetId: d.id, after: { courseId, title: d.title, size: d.size, status: d.status } });
      if (!error && !restored.id) {
        // Once a day for each course, however many files are added.
        await notifyStudents(tx, universityId, courseId, (lang) => ({ title: notices(lang).newMaterial(course.title), body: d.title }), { once: `material:${courseId}:${new Date().toISOString().slice(0, 10)}` });
      }
      return dto(d);
    }, 30_000);
  }

  update(id: string, body: DocumentPatch) {
    return this.db.tx(async (tx) => {
      const d = await this.find(tx, id);
      await editableCourse(tx, d.courseId);
      const u = await tx.document.update({
        where: { id },
        data: { ...(body.title !== undefined ? { title: body.title } : {}), ...(body.aiEnabled !== undefined ? { aiEnabled: body.aiEnabled } : {}) },
      });
      await this.audit.record(tx, { action: 'document.update', targetType: 'document', targetId: id, before: { title: d.title, aiEnabled: d.aiEnabled }, after: { title: u.title, aiEnabled: u.aiEnabled } });
      return dto(u);
    });
  }

  remove(id: string) {
    return this.db.tx(async (tx) => {
      const d = await this.find(tx, id);
      await editableCourse(tx, d.courseId);
      await tx.document.delete({ where: { id } });
      await this.audit.record(tx, { action: 'document.delete', targetType: 'document', targetId: id, before: { courseId: d.courseId, title: d.title } });
      return { ok: true };
    });
  }

  /** Searches the materials of the caller's courses, or one course. */
  search(q: string, courseId?: string) {
    return this.db.tx(async (tx) => {
      if (courseId) await visibleCourse(tx, courseId);
      const hits = await searchPassages(tx, q, { ...(courseId ? { courseIds: [courseId] } : {}), limit: 20 });
      return hits.map((h) => ({ ...h, text: h.text.length > 400 ? h.text.slice(0, 400) + '…' : h.text }));
    });
  }

  private async find(tx: Tx, id: string) {
    const d = await tx.document.findFirst({ where: { id } });
    if (!d) throw notFound();
    return d;
  }
}

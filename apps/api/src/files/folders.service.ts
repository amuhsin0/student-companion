import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@sc/db';
import { OWN_FILE_KINDS, type FolderInput, type FolderPatch } from '@sc/schemas';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { visibleCourse } from '../courses/courses.service.js';

const who = () => ({ userId: ctx().userId!, universityId: ctx().universityId! });
const notFound = () => new NotFoundException('Folder not found');
/** Plenty for one course, and keeps a slip of the finger from making thousands. */
const MOST = 50;

type FolderRow = { id: string; courseId: string; name: string; color: string | null; position: number; _count?: { files: number; places: number } };
const dto = (f: FolderRow) => ({ id: f.id, courseId: f.courseId, name: f.name, color: f.color, position: f.position, count: (f._count?.files ?? 0) + (f._count?.places ?? 0) });
const counted = { _count: { select: { files: { where: { status: 'ready', kind: { in: [...OWN_FILE_KINDS] } } }, places: true } } } satisfies Prisma.CourseFolderInclude;

/**
 * A person's own folders on a course, to sort its files into: their photos and recordings, and the course's materials.
 * Row-level security keeps each folder to the person who made it. Deleting one leaves its files on the course.
 */
@Injectable()
export class FoldersService {
  constructor(private readonly db: DbService) {}

  list(courseId: string) {
    return this.db.tx(async (tx) => {
      await visibleCourse(tx, courseId);
      const rows = await tx.courseFolder.findMany({ where: { courseId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], include: counted });
      return rows.map(dto);
    });
  }

  create(courseId: string, body: FolderInput) {
    return this.db.tx(async (tx) => {
      await visibleCourse(tx, courseId);
      const n = await tx.courseFolder.count({ where: { courseId } });
      if (n >= MOST) throw new BadRequestException(`A course can have up to ${MOST} folders`);
      return dto(await tx.courseFolder.create({ data: { ...who(), courseId, name: body.name, color: body.color ?? null, position: n } }));
    });
  }

  update(id: string, body: FolderPatch) {
    return this.db.tx(async (tx) => {
      if (!(await tx.courseFolder.findFirst({ where: { id }, select: { id: true } }))) throw notFound();
      return dto(await tx.courseFolder.update({ where: { id }, data: body, include: counted }));
    });
  }

  remove(id: string) {
    return this.db.tx(async (tx) => {
      if (!(await tx.courseFolder.findFirst({ where: { id }, select: { id: true } }))) throw notFound();
      await tx.courseFolder.delete({ where: { id } });
    });
  }

  /** Puts a course material in one of the person's folders on its course, or takes it out. Only for them. */
  placeDocument(documentId: string, folderId: string | null) {
    return this.db.tx(async (tx) => {
      const d = await tx.document.findFirst({ where: { id: documentId }, select: { courseId: true } });
      if (!d) throw new NotFoundException('Document not found');
      const key = { userId_documentId: { userId: who().userId, documentId } };
      if (!folderId) {
        await tx.documentPlace.deleteMany({ where: { documentId } });
        return { folderId: null };
      }
      if (!(await tx.courseFolder.findFirst({ where: { id: folderId, courseId: d.courseId }, select: { id: true } }))) throw notFound();
      await tx.documentPlace.upsert({ where: key, create: { ...who(), documentId, folderId }, update: { folderId } });
      return { folderId };
    });
  }
}

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { LinkInput, LinkPatch } from '@sc/schemas';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { visibleCourse } from './courses.service.js';

const notFound = () => new NotFoundException('Link not found');
/** Plenty for one course, and keeps a slip of the finger from making thousands. */
const MOST = 100;
const shown = { id: true, courseId: true, name: true, url: true, createdAt: true } as const;

/**
 * The useful links a person keeps on a course (a video, a program to download), each under a name of their own. Row-level
 * security keeps them to the person who added them.
 */
@Injectable()
export class LinksService {
  constructor(private readonly db: DbService) {}

  list(courseId: string) {
    return this.db.tx(async (tx) => {
      await visibleCourse(tx, courseId);
      return tx.courseLink.findMany({ where: { courseId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: shown });
    });
  }

  create(courseId: string, body: LinkInput) {
    return this.db.tx(async (tx) => {
      await visibleCourse(tx, courseId);
      if ((await tx.courseLink.count({ where: { courseId } })) >= MOST) throw new BadRequestException(`A course can have up to ${MOST} links`);
      return tx.courseLink.create({ data: { userId: ctx().userId!, universityId: ctx().universityId!, courseId, ...body }, select: shown });
    });
  }

  update(id: string, body: LinkPatch) {
    return this.db.tx(async (tx) => {
      if (!(await tx.courseLink.findFirst({ where: { id }, select: { id: true } }))) throw notFound();
      return tx.courseLink.update({ where: { id }, data: body, select: shown });
    });
  }

  remove(id: string) {
    return this.db.tx(async (tx) => {
      if (!(await tx.courseLink.findFirst({ where: { id }, select: { id: true } }))) throw notFound();
      await tx.courseLink.delete({ where: { id } });
    });
  }
}

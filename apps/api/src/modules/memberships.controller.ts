import { BadRequestException, Body, ConflictException, Controller, Get, Post } from '@nestjs/common';
import { AddMembership } from '@sc/schemas';
import { Roles, NotInPersonalSpace } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';

@NotInPersonalSpace()
@Controller('memberships')
export class MembershipsController {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  @Roles('UNIVERSITY_ADMIN', 'DEPARTMENT_ADMIN')
  @Get()
  list() {
    return this.db.tx((tx) =>
      tx.membership.findMany({
        where: { universityId: ctx().universityId },
        select: { id: true, role: true, departmentId: true, user: { select: { id: true, email: true, displayName: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    );
  }

  /** Adds a person to this university by email; they are linked to their sign-in the first time they log in. */
  @Roles('UNIVERSITY_ADMIN')
  @Post()
  add(@Body(new ZodPipe(AddMembership)) body: AddMembership) {
    return this.db.tx(async (tx) => {
      if (body.departmentId) {
        const dept = await tx.department.findUnique({ where: { id: body.departmentId }, select: { id: true } });
        if (!dept) throw new BadRequestException('No such department in this university');
      }
      const [{ id: userId }] = await tx.$queryRaw<{ id: string }[]>`SELECT app_user_id_for_email(${body.email}) AS id`;
      const existing = await tx.membership.findFirst({
        where: { universityId: ctx().universityId, userId, role: body.role, departmentId: body.departmentId ?? null },
        select: { id: true },
      });
      if (existing) throw new ConflictException('This person already has that role');
      const m = await tx.membership.create({
        data: { universityId: ctx().universityId!, userId, role: body.role, departmentId: body.departmentId ?? null },
        select: { id: true, role: true, departmentId: true, userId: true },
      });
      await this.audit.record(tx, { action: 'membership.add', targetType: 'membership', targetId: m.id, after: { ...m, email: body.email } });
      return m;
    });
  }
}

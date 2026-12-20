import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CreateDepartment } from '@sc/schemas';
import { Roles } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';

@Controller('departments')
export class DepartmentsController {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  @Get()
  list() {
    return this.db.tx((tx) =>
      tx.department.findMany({ select: { id: true, name: true, code: true }, orderBy: { name: 'asc' } }),
    );
  }

  @Roles('UNIVERSITY_ADMIN')
  @Post()
  async create(@Body(new ZodPipe(CreateDepartment)) body: CreateDepartment) {
    // In a personal space these are the departments its owner studies in, which have no codes.
    const code = body.code ?? (ctx().personal ? body.name : undefined);
    if (!code) throw new BadRequestException('A department needs a code');
    return this.db.tx(async (tx) => {
      const clash = await tx.department.findFirst({ where: { code }, select: { id: true } });
      if (clash) throw new ConflictException(ctx().personal ? 'You have already added that department' : `Department code ${code} is already used`);
      const dept = await tx.department.create({
        data: { universityId: ctx().universityId!, name: body.name, code },
        select: { id: true, name: true, code: true },
      });
      await this.audit.record(tx, { action: 'department.create', targetType: 'department', targetId: dept.id, after: dept });
      return dept;
    });
  }

  /** Personal spaces only: in a university this would also remove the department's admins. Its courses stay, without a department. */
  @Roles('UNIVERSITY_ADMIN')
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', new ParseUUIDPipe()) id: string) {
    if (!ctx().personal) throw new ForbiddenException('Departments can be removed only in a personal study space');
    await this.db.tx(async (tx) => {
      const dept = await tx.department.findFirst({ where: { id }, select: { id: true, name: true } });
      if (!dept) throw new NotFoundException('Department not found');
      await tx.department.delete({ where: { id } });
      await this.audit.record(tx, { action: 'department.delete', targetType: 'department', targetId: id, before: dept });
    });
  }
}

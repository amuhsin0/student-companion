import { Body, ConflictException, Controller, Get, Post } from '@nestjs/common';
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
    return this.db.tx(async (tx) => {
      const clash = await tx.department.findFirst({ where: { code: body.code }, select: { id: true } });
      if (clash) throw new ConflictException(`Department code ${body.code} is already used`);
      const dept = await tx.department.create({
        data: { universityId: ctx().universityId!, name: body.name, code: body.code },
        select: { id: true, name: true, code: true },
      });
      await this.audit.record(tx, { action: 'department.create', targetType: 'department', targetId: dept.id, after: dept });
      return dept;
    });
  }
}

import { Controller, Get, Query } from '@nestjs/common';
import { AuditQuery } from '@sc/schemas';
import { Roles } from '../auth/decorators.js';
import { DbService } from '../common/db.service.js';
import { ZodPipe } from '../common/zod.pipe.js';

@Controller('audit-events')
export class AuditController {
  constructor(private readonly db: DbService) {}

  @Roles('UNIVERSITY_ADMIN')
  @Get()
  list(@Query(new ZodPipe(AuditQuery)) q: AuditQuery) {
    return this.db.tx((tx) =>
      tx.auditEvent.findMany({
        where: q.before ? { createdAt: { lt: new Date(q.before) } } : undefined,
        orderBy: { createdAt: 'desc' },
        take: q.limit,
      }),
    );
  }
}

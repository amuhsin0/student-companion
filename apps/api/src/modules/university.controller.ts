import { Controller, Get } from '@nestjs/common';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';

@Controller('university')
export class UniversityController {
  constructor(private readonly db: DbService) {}

  @Get()
  current() {
    return this.db.tx((tx) =>
      tx.university.findUniqueOrThrow({
        where: { id: ctx().universityId },
        select: { id: true, name: true, slug: true, region: true, status: true },
      }),
    );
  }
}

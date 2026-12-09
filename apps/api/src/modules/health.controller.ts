import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators.js';
import { DbService } from '../common/db.service.js';
import { NoRateLimit } from '../common/rate-limit.js';

@Controller('health')
export class HealthController {
  constructor(private readonly db: DbService) {}

  @Public()
  @NoRateLimit()
  @Get()
  async health() {
    await this.db.client.$queryRaw`SELECT 1`;
    return { ok: true };
  }
}

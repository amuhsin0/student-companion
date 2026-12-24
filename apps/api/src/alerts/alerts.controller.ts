import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import { NoTenant, Public } from '../auth/decorators.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { AlertsService } from './alerts.service.js';
import { describe, device } from './clean.js';

const CrashReport = z.object({
  name: z.string().max(200).default('Error'),
  message: z.string().max(4000),
  stack: z.string().max(20_000).optional(),
  /** The page it happened on. */
  path: z.string().max(500),
});
type CrashReport = z.infer<typeof CrashReport>;

/** Crashes on people's screens, sent by the website (apps/web/lib/report.ts). Works signed out too, and never says who it was. */
@Controller('problems')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Public()
  @NoTenant()
  @RateLimit('problem')
  @Post()
  @HttpCode(204)
  report(@Body(new ZodPipe(CrashReport)) body: CrashReport, @Headers('user-agent') agent?: string) {
    this.alerts.record(describe('website', body, body.path, device(agent)));
  }
}

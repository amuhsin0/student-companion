import { Controller, ForbiddenException, Headers, HttpCode, Inject, NotFoundException, Post } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '../auth/decorators.js';
import { CONFIG, type Config } from '../config.js';
import { PlannerService } from '../planner/planner.service.js';
import { EmailService } from '../email/email.service.js';
import { FileStore } from '../files/file-store.js';
import { PushService } from '../push/push.service.js';

/**
 * The background work a long-running server does on a timer, for hosts without one (Vercel): rolls plans forward,
 * writes reminders that have come due, pushes new notifications, sends the daily emails that are due and tidies file storage. Called
 * every 15 minutes by a scheduler with CRON_SECRET. Off (404) when CRON_SECRET is not set.
 */
@Controller('cron')
export class CronController {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly planner: PlannerService,
    private readonly push: PushService,
    private readonly email: EmailService,
    private readonly files: FileStore,
  ) {}

  @Public()
  @Post('tick')
  @HttpCode(200)
  async tick(@Headers('authorization') auth?: string) {
    const secret = this.config.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    const got = Buffer.from(auth ?? '');
    const expected = Buffer.from(`Bearer ${secret}`);
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) throw new ForbiddenException();
    const planner = await this.planner.sweep();
    const pushed = await this.push.tick();
    const emailed = await this.email.tick();
    return { ...planner, pushed, emailed, ...(await this.files.tick()) };
  }
}

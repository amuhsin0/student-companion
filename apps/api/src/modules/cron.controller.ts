import { BadRequestException, Body, CanActivate, Controller, ExecutionContext, ForbiddenException, HttpCode, Inject, Injectable, NotFoundException, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Request } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { FILE_PART_BYTES } from '@sc/schemas';
import { memoryStorage } from 'multer';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Public } from '../auth/decorators.js';
import { CONFIG, type Config } from '../config.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PlannerService } from '../planner/planner.service.js';
import { AlertsService } from '../alerts/alerts.service.js';
import { EmailService } from '../email/email.service.js';
import { FileStore } from '../files/file-store.js';
import { BackgroundService } from '../notifications/background.service.js';

/** A piece of a nightly copy of the database. name is when it was made (UTC), as 2026-12-24-2300. */
const BackupPart = z
  .object({
    name: z.string().regex(/^\d{4}-\d{2}-\d{2}-\d{4}$/),
    n: z.coerce.number().int().min(0).max(98),
    parts: z.coerce.number().int().min(1).max(99),
    dumped: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  })
  .refine((p) => p.n < p.parts, { message: 'n must be below parts', path: ['n'] });
type BackupPart = z.infer<typeof BackupPart>;

/** Lets in only the scheduler, which sends CRON_SECRET. A guard, so nothing is read from the request before this. Off (404) without the secret. */
@Injectable()
class CronSecret implements CanActivate {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  canActivate(context: ExecutionContext) {
    const secret = this.config.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    const got = Buffer.from(context.switchToHttp().getRequest<Request>().headers.authorization ?? '');
    const expected = Buffer.from(`Bearer ${secret}`);
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) throw new ForbiddenException();
    return true;
  }
}

/**
 * The background work a long-running server does on a timer, for hosts without one (Vercel): rolls plans forward,
 * writes reminders that have come due, pushes new notifications, sends the daily emails that are due, tidies file storage and emails about anything that broke. Called
 * every 15 minutes by a scheduler with CRON_SECRET. Off (404) when CRON_SECRET is not set.
 * Also takes the nightly copies of the database, which .github/workflows/backup.yml makes, into file storage.
 */
@Controller('cron')
@UseGuards(CronSecret)
export class CronController {
  constructor(
    private readonly planner: PlannerService,
    private readonly background: BackgroundService,
    private readonly email: EmailService,
    private readonly files: FileStore,
    private readonly alerts: AlertsService,
  ) {}

  @Public()
  @Post('tick')
  @HttpCode(200)
  async tick() {
    // First, so that alerts still go out when one of the jobs after it is what keeps failing.
    const alerted = await this.alerts.tick();
    const planner = await this.planner.sweep();
    const { reminded, pushed } = await this.background.tick();
    const emailed = await this.email.tick();
    return { ...planner, reminded: planner.reminded + reminded, pushed, emailed, alerted, ...(await this.files.tick()) };
  }

  /** One piece of a copy, in the order made. Pieces are as big as file parts, which fit through the website to here. */
  @Public()
  @Post('backup')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: FILE_PART_BYTES + 1, files: 1 } }))
  async backup(@Body(new ZodPipe(BackupPart)) part: BackupPart, @UploadedFile() file?: Express.Multer.File) {
    if (!file?.size || file.size > FILE_PART_BYTES) throw new BadRequestException(`Send the piece as file, up to ${FILE_PART_BYTES} bytes`);
    return this.files.keepBackup(part.name, part.n, part.parts, file.buffer, part.n === 0 ? part.dumped : undefined);
  }
}

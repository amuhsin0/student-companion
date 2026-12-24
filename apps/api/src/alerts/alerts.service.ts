import { ConsoleLogger, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, type LogLevel } from '@nestjs/common';
import { waitUntil } from '@vercel/functions';
import { DbService } from '../common/db.service.js';
import { SERVERLESS } from '../common/serverless.js';
import { CONFIG, type Config } from '../config.js';
import { EmailService } from '../email/email.service.js';
import { alertMail, type AlertRow } from './alert-mail.js';
import { describe, keyOf, type Problem } from './clean.js';

const EVERY_MS = 5 * 60_000;
/** Problems one process saves in a minute. A fault in a loop must not become a flood of writes. */
const PER_MINUTE = 60;
/** Problems kept in memory while the database cannot be reached. */
const BACKLOG = 20;

/**
 * Emails whoever runs ZANORA when something breaks: requests the server could not finish (AlertsFilter), errors that
 * background jobs log (AlertingLogger) and crashes the website sends (AlertsController). To ALERT_EMAIL, or else to the
 * address the emails are sent from. On when email is set up. See clean.ts for what is left out.
 */
@Injectable()
export class AlertsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Alerts');
  private readonly saving = new Set<Promise<void>>();
  private readonly backlog = new Map<string, Problem>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private closed = false;
  private minute = 0;
  private inMinute = 0;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: DbService,
    private readonly email: EmailService,
  ) {}

  onModuleInit() {
    // On Vercel, POST /cron/tick runs tick().
    if (!this.email.enabled || this.config.NODE_ENV === 'test' || SERVERLESS) return;
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
    this.timer.unref();
  }

  async onModuleDestroy() {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    await this.settled();
  }

  /** Notes a problem, without holding up or failing whatever found it. */
  record(p: Problem) {
    if (this.closed) return;
    const minute = Math.floor(Date.now() / 60_000);
    if (minute !== this.minute) [this.minute, this.inMinute] = [minute, 0];
    if (++this.inMinute > PER_MINUTE) return;
    const work = this.save(p).finally(() => this.saving.delete(work));
    this.saving.add(work);
    // On Vercel, keeps the function awake until it is saved, though the answer has gone out.
    waitUntil(work);
  }

  /** Everything noted so far is saved (or waiting for the database). */
  async settled() {
    while (this.saving.size) await Promise.all(this.saving);
  }

  private async save(p: Problem) {
    const key = keyOf(p);
    try {
      await this.db.client.$executeRaw`SELECT app_error_record(${key}, ${p.source}, ${p.name}, ${p.message}, ${p.place}, ${p.detail})`;
      this.backlog.delete(key);
    } catch (e) {
      // Often the database itself is what broke. Kept here, and saved by the next tick() of this process.
      if (this.backlog.size < BACKLOG) this.backlog.set(key, p);
      this.log.warn(`A problem could not be saved: ${(e as Error).name}`);
    }
  }

  /** Sends the email that is due, if any. Returns how many problems it told about. Never throws. */
  async tick(): Promise<number> {
    if (!this.email.enabled || this.running) return 0;
    this.running = true;
    try {
      for (const p of [...this.backlog.values()]) await this.save(p);
      const rows = await this.db.client.$queryRaw<AlertRow[]>`SELECT * FROM app_error_claim()`;
      if (!rows.length) return 0;
      try {
        await this.email.send({ from: this.email.from, to: this.config.ALERT_EMAIL ?? this.config.SMTP_USER!, ...alertMail(rows), headers: { 'Auto-Submitted': 'auto-generated' } });
      } catch (e) {
        for (const r of rows) await this.db.client.$executeRaw`SELECT app_error_unclaim(${r.key}, ${r.times}::int, ${r.was}::timestamptz)`;
        this.log.warn(`An alert could not be sent (${(e as { code?: string }).code ?? 'error'}); trying again on the next run`);
        return 0;
      }
      return rows.length;
    } catch (e) {
      this.log.warn(`Alerts could not run: ${(e as Error).name}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}

/** The usual log, which also notes the errors in it: background jobs log what went wrong and carry on. */
export class AlertingLogger extends ConsoleLogger {
  constructor(private readonly alerts: AlertsService, logLevels: LogLevel[]) {
    super({ logLevels });
  }

  override error(message: unknown, ...rest: unknown[]) {
    super.error(message, ...(rest as string[]));
    const context = typeof rest.at(-1) === 'string' ? (rest.at(-1) as string) : 'ZANORA';
    // Requests that failed are noted by AlertsFilter, which knows what was asked for.
    if (context === 'ExceptionsHandler') return;
    this.alerts.record(describe('background', message instanceof Error ? message : { name: 'Error', message: String(message) }, context));
  }
}

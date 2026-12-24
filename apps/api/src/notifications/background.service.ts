import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';
import { SERVERLESS } from '../common/serverless.js';
import { PushService } from '../push/push.service.js';
import { RemindersService } from './reminders.service.js';
import { WakeService } from './wake.service.js';

const EVERY_MS = 15_000;

export interface Ran {
  /** Reminders written. */
  reminded: number;
  /** Pushes delivered. */
  pushed: number;
  /** Steps that failed as a whole. They are logged. */
  failed: number;
}

/**
 * Everything that has to happen at its time: reminders are written, waiting notifications are pushed, and the next wake-up
 * call is booked. A server that runs all the time does this every 15 seconds. On Vercel it runs after each request, and
 * when the API wakes itself (WakeService).
 */
@Injectable()
export class BackgroundService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Background');
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<Ran> | null = null;
  private again = false;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly reminders: RemindersService,
    private readonly push: PushService,
    private readonly wake: WakeService,
  ) {}

  onModuleInit() {
    if (SERVERLESS || this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Does what is due. Called while it runs, it goes round once more, so nothing written meanwhile is missed. */
  tick(now?: Date): Promise<Ran> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run(now).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(at?: Date): Promise<Ran> {
    const ran: Ran = { reminded: 0, pushed: 0, failed: 0 };
    do {
      this.again = false;
      const now = at ?? new Date();
      const step = async <T>(what: string, fn: () => Promise<T>, none: T): Promise<T> => {
        try {
          return await fn();
        } catch (e) {
          this.log.error(`${what} failed: ${(e as Error).message}`);
          ran.failed++;
          return none;
        }
      };
      ran.reminded += await step('Reminders', () => this.reminders.tick(now), 0);
      ran.pushed += await step('Push', () => this.push.tick(now), 0);
      await step('Wake', () => this.wake.arm(now), null);
    } while (this.again);
    return ran;
  }
}

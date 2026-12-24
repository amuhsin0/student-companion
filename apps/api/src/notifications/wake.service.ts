import { Injectable, Logger } from '@nestjs/common';
import { DbService } from '../common/db.service.js';

/** The queue the calls go through: the same name as in vercel.json. */
const TOPIC = 'wake';

/**
 * On Vercel no server runs all the time, and GitHub starts the scheduled job hours late. So the API books a call to itself
 * for the moment the next reminder is due: a message in a Vercel Queue that is held back until then, and goes to
 * api/wake.mjs of the version that is online then. One call is booked at a time, and each books the next. If one is lost,
 * the next request to the API or the scheduled job (POST /cron/tick) books another.
 */
@Injectable()
export class WakeService {
  private readonly log = new Logger('Wake');
  /** Replaced in tests. */
  book: (at: Date, seconds: number) => Promise<unknown> = async (at, seconds) => {
    // Queue, not send(): that would wake the version of the API that booked the call, even after a newer one is online.
    const { Queue } = await import('@vercel/queue');
    return new Queue().send(TOPIC, { at: at.toISOString() }, { delaySeconds: seconds, retentionSeconds: seconds + 3600 });
  };
  /** Only online: a preview must not book calls that send people's reminders. */
  enabled = process.env.VERCEL_ENV === 'production';

  constructor(private readonly db: DbService) {}

  /** Books the next call, unless one is booked for then or sooner. Returns when it is. */
  async arm(now: Date): Promise<Date | null> {
    if (!this.enabled) return null;
    const [row] = await this.db.client.$queryRaw<{ at: Date | null }[]>`SELECT app_wake_book(${now.toISOString()}::timestamptz) AS at`;
    if (!row?.at) return null;
    try {
      await this.book(row.at, Math.max(1, Math.ceil((row.at.getTime() - now.getTime()) / 1000)));
      return row.at;
    } catch (e) {
      this.log.error(`Could not book the next wake-up call: ${(e as Error).message}`);
      await this.db.client.$executeRaw`SELECT app_wake_release(${row.at.toISOString()}::timestamptz)`;
      return null;
    }
  }
}

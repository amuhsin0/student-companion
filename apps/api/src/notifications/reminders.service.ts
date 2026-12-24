import { Injectable, Logger } from '@nestjs/common';
import { withContext } from '@sc/db';
import { DbService } from '../common/db.service.js';
import { refreshReminders } from './reminders.js';

const BATCH = 50;

/**
 * Writes the reminders that have come due for everyone with a phone or browser to send them to, each under their own
 * identity. Their next time is in planner_settings.next_reminder_at; a change to their plan or settings empties it, and they
 * are then looked at again. People with no device get theirs when they open the app, and from PlannerService.sweep.
 */
@Injectable()
export class RemindersService {
  private readonly log = new Logger('Reminders');

  constructor(private readonly db: DbService) {}

  /** Returns how many reminders were written. */
  async tick(now: Date): Promise<number> {
    let written = 0;
    for (;;) {
      const rows = await this.db.client.$queryRaw<{ university_id: string; user_id: string }[]>`SELECT * FROM app_reminders_claim(${now.toISOString()}::timestamptz, ${BATCH}::int)`;
      for (const r of rows) {
        const who = { userId: r.user_id, universityId: r.university_id };
        try {
          written += (await withContext(this.db.client, who, (tx) => refreshReminders(tx, who, now))).written;
        } catch (e) {
          this.log.error(`Reminders failed for one person: ${(e as Error).message}`);
        }
      }
      if (rows.length < BATCH) return written;
    }
  }
}

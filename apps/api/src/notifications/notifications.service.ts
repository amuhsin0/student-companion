import { Injectable, NotFoundException } from '@nestjs/common';
import type { Tx } from '@sc/db';
import type { NotificationPrefsInput, NotificationQuery } from '@sc/schemas';
import { NOTIFICATION_KINDS } from '@sc/schemas';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { localNow, needsReplan, replan, settingsFor, type PlanReport, type Who } from '../planner/planner.store.js';
import { mutedKinds, remind } from './notify.js';

const who = (): Who => ({ userId: ctx().userId!, universityId: ctx().universityId! });

type Row = { id: string; kind: string; title: string; body: string | null; link: string | null; courseId: string | null; readAt: Date | null; createdAt: Date };
const dto = (n: Row) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link, courseId: n.courseId, read: !!n.readAt, createdAt: n.createdAt });

/**
 * A person's own notifications. Row-level security keeps every row to its owner. Reading the
 * list or the unread count first writes any reminders that have come due, so they appear even
 * without the hourly job (which does the same from PlannerService.sweep).
 */
@Injectable()
export class NotificationsService {
  /** Replaced in tests to fix "now". */
  clock: () => Date = () => new Date();

  constructor(private readonly db: DbService) {}

  list(q: NotificationQuery) {
    return this.db.tx(async (tx) => {
      await this.catchUp(tx);
      const hidden = [...(await mutedKinds(tx))];
      const rows = await tx.notification.findMany({
        where: {
          ...(hidden.length ? { kind: { notIn: hidden } } : {}),
          ...(q.unread === 'true' ? { readAt: null } : q.unread === 'false' ? { readAt: { not: null } } : {}),
          ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: q.limit,
      });
      return rows.map(dto);
    });
  }

  count() {
    return this.db.tx(async (tx) => {
      await this.catchUp(tx);
      const hidden = [...(await mutedKinds(tx))];
      return { unread: await tx.notification.count({ where: { readAt: null, ...(hidden.length ? { kind: { notIn: hidden } } : {}) } }) };
    });
  }

  read(id: string, read = true) {
    return this.db.tx(async (tx) => {
      const n = await tx.notification.findFirst({ where: { id }, select: { id: true } });
      if (!n) throw new NotFoundException('Notification not found');
      return dto(await tx.notification.update({ where: { id }, data: { readAt: read ? this.clock() : null } }));
    });
  }

  readAll() {
    return this.db.tx(async (tx) => ({ updated: (await tx.notification.updateMany({ where: { readAt: null }, data: { readAt: this.clock() } })).count }));
  }

  remove(id: string) {
    return this.db.tx(async (tx) => {
      const r = await tx.notification.deleteMany({ where: { id } });
      if (!r.count) throw new NotFoundException('Notification not found');
      return { ok: true };
    });
  }

  prefs() {
    return this.db.tx(async (tx) => {
      const p = await tx.notificationPreference.findFirst({ select: { muted: true, studyTime: true } });
      return { kinds: NOTIFICATION_KINDS, muted: p?.muted ?? [], studyTime: p?.studyTime ?? null };
    });
  }

  setPrefs(body: NotificationPrefsInput) {
    return this.db.tx(async (tx) => {
      const muted = [...new Set(body.muted)];
      const data = { muted, ...(body.studyTime !== undefined ? { studyTime: body.studyTime } : {}) };
      const found = await tx.notificationPreference.findFirst({ select: { id: true } });
      const p = found
        ? await tx.notificationPreference.update({ where: { id: found.id }, data })
        : await tx.notificationPreference.create({ data: { ...who(), ...data } });
      return { kinds: NOTIFICATION_KINDS, muted: p.muted, studyTime: p.studyTime };
    });
  }

  /** Brings the plan up to today if needed (its at-risk list feeds reminders), then writes due reminders. */
  private async catchUp(tx: Tx) {
    const now = this.clock();
    let s = await settingsFor(tx, who());
    if (await needsReplan(tx, who(), s, now)) {
      await replan(tx, who(), now);
      s = await settingsFor(tx, who());
    }
    await remind(tx, who(), localNow(s.timezone, now).today, s.lastReport as PlanReport | null);
  }
}

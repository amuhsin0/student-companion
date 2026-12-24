import { Injectable, NotFoundException } from '@nestjs/common';
import type { Tx } from '@sc/db';
import type { NotificationKind, NotificationPrefs, NotificationPrefsInput, NotificationQuery } from '@sc/schemas';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { needsReplan, settingsFor, type Who } from '../planner/planner.store.js';
import { ignoredDays, prefsFrom, refreshReminders } from './reminders.js';
import { GIVE_UP_AFTER } from './rules.js';

const who = (): Who => ({ userId: ctx().userId!, universityId: ctx().universityId! });

/** Kinds from before there were four, in case the version of the API before this wrote some while it was being replaced. */
const OLD_KINDS: Record<string, NotificationKind> = { announcement: 'course', course_change: 'course', enrolled: 'course', deadline: 'assignment', at_risk: 'assignment' };

type Row = { id: string; kind: string; title: string; body: string | null; link: string | null; courseId: string | null; urgent: boolean; readAt: Date | null; createdAt: Date };
const dto = (n: Row) => ({
  id: n.id, kind: OLD_KINDS[n.kind] ?? (n.kind as NotificationKind), title: n.title, body: n.body, link: n.link, courseId: n.courseId, urgent: n.urgent, read: !!n.readAt, createdAt: n.createdAt,
});

/**
 * A person's own notifications. Row-level security keeps every row to its owner. Reading the
 * list or the unread count first writes any reminders that have come due, so they appear even
 * without the background job (BackgroundService), which writes them on time for people with a device.
 */
@Injectable()
export class NotificationsService {
  /** Replaced in tests to fix "now". */
  clock: () => Date = () => new Date();

  constructor(private readonly db: DbService) {}

  list(q: NotificationQuery) {
    return this.db.tx(async (tx) => {
      await this.catchUp(tx);
      const rows = await tx.notification.findMany({
        where: {
          ...this.shown(await this.chosen(tx)),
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
      const prefs = await this.chosen(tx);
      return { unread: prefs.enabled ? await tx.notification.count({ where: { ...this.shown(prefs), readAt: null } }) : 0 };
    });
  }

  read(id: string, read = true) {
    return this.db.tx(async (tx) => {
      const n = await tx.notification.findFirst({ where: { id, dismissedAt: null }, select: { id: true } });
      if (!n) throw new NotFoundException('Notification not found');
      return dto(await tx.notification.update({ where: { id }, data: { readAt: read ? this.clock() : null } }));
    });
  }

  readAll() {
    return this.db.tx(async (tx) => ({ updated: (await tx.notification.updateMany({ where: { readAt: null, dismissedAt: null }, data: { readAt: this.clock() } })).count }));
  }

  /** The row stays, unseen, so that the reminder it was is not written again. It counts as read, which tells it from one taken back because it was no longer true. */
  remove(id: string) {
    return this.db.tx(async (tx) => {
      const r = await tx.notification.updateMany({ where: { id, dismissedAt: null }, data: { dismissedAt: this.clock(), readAt: this.clock(), pushDue: false } });
      if (!r.count) throw new NotFoundException('Notification not found');
      return { ok: true };
    });
  }

  prefs() {
    return this.db.tx(async (tx) => this.prefsDto(tx, await this.chosen(tx)));
  }

  setPrefs(body: NotificationPrefsInput) {
    return this.db.tx(async (tx) => {
      const { quiet, ...rest } = body;
      const data = { ...rest, ...(quiet !== undefined ? { quietFrom: quiet?.from ?? null, quietTo: quiet?.to ?? null } : {}) };
      const found = await tx.notificationPreference.findFirst({ select: { id: true } });
      const p = found
        ? await tx.notificationPreference.update({ where: { id: found.id }, data })
        : await tx.notificationPreference.create({ data: { ...who(), ...data } });
      // Their reminders are worked out again, with this.
      const s = await settingsFor(tx, who());
      await tx.$executeRaw`UPDATE planner_settings SET next_reminder_at = NULL WHERE id = ${s.id}::uuid`;
      return this.prefsDto(tx, prefsFrom(p));
    });
  }

  private async prefsDto(tx: Tx, p: NotificationPrefs) {
    const s = await settingsFor(tx, who());
    /** Study reminders stopped by themselves, as several in a row went unanswered. */
    const studyPaused = p.enabled && p.studyLead !== null && (await ignoredDays(tx, s.timezone, this.clock())) >= GIVE_UP_AFTER;
    return { ...p, timezone: s.timezone, studyPaused };
  }

  private async chosen(tx: Tx) {
    return prefsFrom(await tx.notificationPreference.findFirst());
  }

  /** Not what was removed, is past, or is of a kind turned off. */
  private shown(p: NotificationPrefs) {
    const off = [...(p.studyLead === null || !p.enabled ? ['study'] : []), ...(p.exams && p.enabled ? [] : ['exam']), ...(p.assignments && p.enabled ? [] : ['assignment'])];
    return { dismissedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: this.clock() } }], ...(off.length ? { kind: { notIn: off } } : {}) };
  }

  /** Writes reminders that have come due. The website asks for the count every minute, so nothing is done until something can have changed. */
  private async catchUp(tx: Tx) {
    const now = this.clock();
    const s = await settingsFor(tx, who());
    if (s.nextReminderAt && s.nextReminderAt > now && !(await needsReplan(tx, who(), s, now))) return;
    await refreshReminders(tx, who(), now);
  }
}

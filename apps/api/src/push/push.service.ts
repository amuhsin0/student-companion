import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { withContext } from '@sc/db';
import { randomUUID } from 'node:crypto';
import webpush from 'web-push';
import { CONFIG, type Config } from '../config.js';
import { DbService } from '../common/db.service.js';
import { langOf, withSide } from '../common/lang.js';
import { notices } from '../notifications/phrases.js';
import { prefsFrom } from '../notifications/reminders.js';
import { sortOut, type Waiting } from '../notifications/rules.js';

/**
 * The push services browsers use. The API only ever sends to these, so a made-up "endpoint" cannot
 * make it post to anything else (such as a server inside the hosting network).
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^(.+\.)?push\.apple\.com$/, /^.+\.notify\.windows\.com$/];

export function isPushEndpoint(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

/** A row of app_push_waiting(). */
interface WaitingRow {
  id: string;
  kind: string;
  urgent: boolean;
  title: string;
  body: string | null;
  link: string | null;
  expires_at: Date | null;
  timezone: string;
  enabled: boolean;
  study_lead: number | null;
  exams: boolean;
  assignments: boolean;
  quiet_from: string | null;
  quiet_to: string | null;
  next_deadline_at: Date | null;
}
type Note = Waiting & { title: string; body: string | null; link: string | null };
interface Device {
  endpoint: string;
  p256dh: string;
  auth: string;
  /** A browser from before the person's Android app had notifications of its own. */
  replaced: boolean;
}
interface Outgoing {
  payload: object;
  ttl: number;
  urgency: webpush.Urgency;
}

type Send = (sub: webpush.PushSubscription, payload: string, options: webpush.RequestOptions) => Promise<{ statusCode: number }>;

const BATCH = 100;
const DAY_S = 24 * 60 * 60;

/**
 * Sends notifications to the phones and browsers their recipients turned push on in. For each person with something waiting
 * it decides what goes now, together in one push, and what waits or stays in the app (sortOut in notifications/rules.ts).
 * Devices the push service says are gone are forgotten. On only when VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are set.
 * Run by BackgroundService.
 */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly log = new Logger('Push');
  /** Replaced in tests. */
  send: Send = (sub, payload, options) => webpush.sendNotification(sub, payload, options);

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: DbService,
  ) {}

  get enabled() {
    return !!(this.config.VAPID_PUBLIC_KEY && this.config.VAPID_PRIVATE_KEY);
  }

  get publicKey() {
    return this.enabled ? this.config.VAPID_PUBLIC_KEY! : null;
  }

  private get contact() {
    if (this.config.PUSH_CONTACT) return this.config.PUSH_CONTACT;
    return this.config.WEB_ORIGIN.split(',')[0]!.trim();
  }

  onModuleInit() {
    if (!this.enabled) this.log.warn('VAPID keys are not set: push notifications are off');
  }

  /** Sends what may go now. Returns how many pushes were delivered, one for each device. */
  async tick(now = new Date()): Promise<number> {
    if (!this.enabled) return 0;
    let sent = 0;
    for (;;) {
      const people = await this.db.client.$queryRaw<{ id: string }[]>`SELECT id FROM app_push_people(${now.toISOString()}::timestamptz, ${BATCH}::int) AS id`;
      const results = await Promise.allSettled(people.map((p) => this.person(p.id, now)));
      for (const r of results) {
        if (r.status === 'fulfilled') sent += r.value;
        else this.log.error(`Push failed for one person: ${(r.reason as Error).message}`);
      }
      // Everyone looked at has nothing left that may go now, unless looking failed: then it is tried again on the next run.
      if (people.length < BATCH || results.some((r) => r.status === 'rejected')) return sent;
    }
  }

  /** Decides for one person and notes it down, then sends. A push is noted before it goes, so a crash loses one rather than sending it twice. */
  private async person(userId: string, now: Date): Promise<number> {
    const { devices, push } = await withContext(this.db.client, { userId }, async (tx) => {
      const rows = await tx.$queryRaw<WaitingRow[]>`SELECT * FROM app_push_waiting(${userId}::uuid, ${now.toISOString()}::timestamptz)`;
      const recent = await tx.$queryRaw<{ at: Date; routine: boolean }[]>`SELECT * FROM app_push_recent(${userId}::uuid, ${new Date(now.getTime() - 2 * DAY_S * 1000).toISOString()}::timestamptz)`;
      const v = sortOut(rows.map(noteFrom), recent, now);
      const id = randomUUID();
      const devices = await tx.$queryRaw<Device[]>`SELECT * FROM app_push_settle(${userId}::uuid, ${now.toISOString()}::timestamptz, ${id}::uuid,
        ${v.send.map((n) => n.id)}::uuid[], ${v.drop.map((n) => n.id)}::uuid[], ${v.hold.map((h) => h.row.id)}::uuid[], ${v.hold.map((h) => h.until.toISOString())}::timestamptz[])`;
      return { devices, push: v.send.length ? compose(v.send, id, await langOf(tx, userId), now) : null };
    });
    if (!push) return 0;
    const done = await Promise.all(devices.map((d) => this.deliver(d, push)));
    return done.filter(Boolean).length;
  }

  private async deliver(d: Device, push: Outgoing): Promise<boolean> {
    if (!isPushEndpoint(d.endpoint)) {
      await this.forget(d.endpoint);
      return false;
    }
    try {
      const payload = JSON.stringify(d.replaced ? { ...push.payload, inApp: true } : push.payload);
      await this.send({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, {
        vapidDetails: { subject: this.contact, publicKey: this.config.VAPID_PUBLIC_KEY!, privateKey: this.config.VAPID_PRIVATE_KEY! },
        TTL: push.ttl,
        urgency: push.urgency,
        timeout: 10_000,
      });
      return true;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      // 404 and 410: the person turned notifications off or uninstalled; 400/413: the subscription is unusable.
      if (status === 404 || status === 410 || status === 400 || status === 413) await this.forget(d.endpoint);
      else this.log.warn(`Push failed (${status ?? (e as Error).message})`);
      return false;
    }
  }

  private forget(endpoint: string) {
    return this.db.client.$executeRaw`SELECT app_push_forget(${endpoint})`;
  }
}

const noteFrom = (r: WaitingRow): Note => ({
  id: r.id, kind: r.kind, urgent: r.urgent, title: r.title, body: r.body, link: r.link, expiresAt: r.expires_at, timezone: r.timezone, nextDeadline: r.next_deadline_at,
  prefs: prefsFrom({ enabled: r.enabled, studyLead: r.study_lead, exams: r.exams, assignments: r.assignments, quietFrom: r.quiet_from, quietTo: r.quiet_to }),
});

/** One notification as it is, or several as one: "3 things to remember", with each on a line. */
function compose(notes: Note[], id: string, lang: Parameters<typeof notices>[0], now: Date): Outgoing {
  const [first] = notes as [Note, ...Note[]];
  const one = notes.length === 1;
  const mixed = notes.some((n) => n.kind !== first.kind);
  const words = notices(lang);
  // A phone that is off or asleep gets it later, but not once it is of no use.
  const ends = notes.map((n) => (n.expiresAt ? Math.ceil((n.expiresAt.getTime() - now.getTime()) / 1000) : DAY_S));
  return {
    payload: {
      // Opened, these count as read.
      ids: notes.map((n) => n.id),
      kind: first.kind,
      // For the app: what the kind is called, or that there are several, which then look like ZANORA itself.
      label: mixed ? 'ZANORA' : (words.kinds[first.kind] ?? 'ZANORA'),
      ...(mixed ? { mixed } : {}),
      lang,
      title: withSide(one ? first.title : words.several(notes.length)),
      body: withSide(one ? (first.body ?? '') : notes.map((n) => n.title).join('\n')),
      link: one ? (first.link ?? '/notifications') : '/notifications',
      // A newer study reminder takes the place of one still on the phone; everything else stands on its own.
      tag: one && first.kind === 'study' ? 'study' : id,
    },
    ttl: Math.min(DAY_S, Math.max(60, ...ends)),
    // "high" wakes a sleeping phone. The rest can wait until it is next looked at.
    urgency: notes.some((n) => n.urgent || n.kind === 'study') ? 'high' : 'normal',
  };
}

import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import webpush from 'web-push';
import { CONFIG, type Config } from '../config.js';
import { DbService } from '../common/db.service.js';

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

export interface PushRow {
  notification_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  title: string;
  body: string | null;
  link: string | null;
  /** The notification's kind (study, deadline...). */
  kind?: string;
}

type Send = (sub: webpush.PushSubscription, payload: string, options: webpush.RequestOptions) => Promise<{ statusCode: number }>;

const EVERY_MS = 10_000;
const BATCH = 100;

/**
 * Sends new notifications to the phones and browsers their recipients turned push on in. Every
 * ten seconds it claims the notifications waiting (app_push_claim, safe with several API
 * processes) and sends each to the push service of each device. Devices the push service says
 * are gone are forgotten. On only when VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are set.
 */
@Injectable()
export class PushService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Push');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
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
    if (!this.enabled) {
      this.log.warn('VAPID keys are not set: push notifications are off');
      return;
    }
    if (this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Sends what is waiting. Returns how many pushes were delivered. */
  async tick(): Promise<number> {
    if (!this.enabled || this.running) return 0;
    this.running = true;
    let sent = 0;
    try {
      for (;;) {
        const rows = await this.db.client.$queryRaw<PushRow[]>`SELECT * FROM app_push_claim(${BATCH}::int)`;
        const results = await Promise.allSettled(rows.map((r) => this.deliver(r)));
        sent += results.filter((r) => r.status === 'fulfilled' && r.value).length;
        if (rows.length < BATCH) break;
      }
    } catch (e) {
      this.log.error(`Push run failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
    return sent;
  }

  private async deliver(r: PushRow): Promise<boolean> {
    if (!isPushEndpoint(r.endpoint)) {
      await this.forget(r.endpoint);
      return false;
    }
    // A newer study reminder takes the place of an older one still on the phone; everything else stands on its own.
    const payload = JSON.stringify({ id: r.notification_id, title: r.title, body: r.body ?? '', link: r.link ?? '/notifications', tag: r.kind === 'study' ? 'study' : r.notification_id });
    try {
      await this.send({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, payload, {
        vapidDetails: { subject: this.contact, publicKey: this.config.VAPID_PUBLIC_KEY!, privateKey: this.config.VAPID_PRIVATE_KEY! },
        TTL: 24 * 60 * 60,
        urgency: 'normal',
        timeout: 10_000,
      });
      return true;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      // 404 and 410: the person turned notifications off or uninstalled; 400/413: the subscription is unusable.
      if (status === 404 || status === 410 || status === 400 || status === 413) await this.forget(r.endpoint);
      else this.log.warn(`Push failed (${status ?? (e as Error).message})`);
      return false;
    }
  }

  private forget(endpoint: string) {
    return this.db.client.$executeRaw`SELECT app_push_forget(${endpoint})`;
  }
}

import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import { CONFIG, webOrigins, type Config } from '../config.js';
import { DbService } from '../common/db.service.js';
import { digestMail, type DigestItem } from './digest.js';
import { SERVERLESS } from '../common/serverless.js';

export interface DigestRow {
  user_id: string;
  email: string;
  display_name: string | null;
  locale: string | null;
  /** When their previous summary went out (null for none), so a failed send can be tried again. */
  since: Date | null;
  items: DigestItem[];
  total: number;
}

export interface OutgoingMail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
}
type Send = (mail: OutgoingMail) => Promise<unknown>;

const EVERY_MS = 5 * 60_000;
const BATCH = 20;
/** How long one run may keep sending, so it ends well inside the 5 minutes a Vercel function may run. */
const BUDGET_MS = 60_000;

/**
 * The daily email: once a day, after 07:00 where each person is, a summary of the notifications they have not read.
 * Each run claims the people whose summary is due (app_email_claim, safe with several API processes) and sends them
 * one by one through SMTP (Gmail). On only when SMTP_USER and SMTP_PASS are set.
 */
@Injectable()
export class EmailService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Email');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private transport: Transporter | null = null;
  /** Replaced in tests. */
  send: Send = (mail) => this.smtp().sendMail(mail);

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: DbService,
  ) {}

  get enabled() {
    return !!(this.config.SMTP_USER && this.config.SMTP_PASS);
  }

  private get from() {
    return this.config.EMAIL_FROM || `"ZANORA" <${this.config.SMTP_USER}>`;
  }

  private get web() {
    return webOrigins(this.config)[0]!.replace(/\/+$/, '');
  }

  private smtp() {
    this.transport ??= nodemailer.createTransport({
      host: this.config.SMTP_HOST,
      port: this.config.SMTP_PORT,
      secure: this.config.SMTP_PORT === 465,
      auth: { user: this.config.SMTP_USER!, pass: this.config.SMTP_PASS! },
      pool: true,
      maxConnections: 2,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
    return this.transport;
  }

  onModuleInit() {
    if (!this.enabled) {
      this.log.warn('SMTP_USER and SMTP_PASS are not set: the daily email is off');
      return;
    }
    if (this.config.NODE_ENV === 'test') return;
    // On Vercel only POST /cron/tick runs this, and waits for it: a timer there can freeze halfway through a send.
    if (SERVERLESS) return;
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.transport?.close();
  }

  /** The signature on a person's "stop these emails" link. It never expires; it only ever turns emails off. */
  token(userId: string) {
    const key = createHmac('sha256', Buffer.from(this.config.SSO_SECRET_KEY, 'base64')).update('email-digest-off').digest();
    return createHmac('sha256', key).update(userId).digest('base64url').slice(0, 32);
  }

  checkToken(userId: unknown, token: unknown): userId is string {
    if (typeof userId !== 'string' || typeof token !== 'string' || !/^[0-9a-f-]{36}$/i.test(userId)) return false;
    const a = Buffer.from(token);
    const b = Buffer.from(this.token(userId.toLowerCase()));
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** The page a person opens from an email to stop them, and the address mail apps post to for one-click unsubscribe. */
  stopLinks(userId: string) {
    const q = `u=${userId}&t=${this.token(userId)}`;
    return { page: `${this.web}/unsubscribe?${q}`, oneClick: `${this.config.API_PUBLIC_URL.replace(/\/+$/, '')}/email/unsubscribe?${q}` };
  }

  /** Sends the summaries that are due. Returns how many went out. */
  async tick(): Promise<number> {
    if (!this.enabled || this.running) return 0;
    this.running = true;
    let sent = 0;
    const until = Date.now() + BUDGET_MS;
    try {
      while (Date.now() < until) {
        const rows = await this.db.client.$queryRaw<DigestRow[]>`SELECT * FROM app_email_claim(${BATCH}::int)`;
        let stop = false;
        for (const r of rows) {
          // After a failure that is not about one address (a wrong password, Gmail's daily limit), the rest wait for the next run.
          if (stop) {
            await this.unclaim(r);
            continue;
          }
          const result = await this.deliver(r);
          if (result === 'sent') sent++;
          else if (result === 'retry') {
            await this.unclaim(r);
            stop = true;
          }
        }
        if (stop || rows.length < BATCH) break;
      }
    } catch (e) {
      this.log.error(`Email run failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
    return sent;
  }

  private async deliver(r: DigestRow): Promise<'sent' | 'skip' | 'retry'> {
    const links = this.stopLinks(r.user_id);
    const mail = digestMail({ lang: r.locale, name: r.display_name, items: r.items, total: r.total }, { web: this.web, stop: links.page });
    try {
      await this.send({
        from: this.from,
        to: r.email,
        ...mail,
        headers: { 'List-Unsubscribe': `<${links.oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click', 'Auto-Submitted': 'auto-generated' },
      });
      return 'sent';
    } catch (e) {
      const err = e as { code?: string; responseCode?: number; rejected?: unknown[] };
      // The mail server refused this one address: skip them today rather than hold up everyone else.
      if (Array.isArray(err.rejected) && err.rejected.length) {
        this.log.warn(`Email refused for one address (${err.responseCode ?? err.code ?? 'unknown'})`);
        return 'skip';
      }
      this.log.warn(`Email failed (${err.code ?? 'error'}${err.responseCode ? ` ${err.responseCode}` : ''}); trying again on the next run`);
      return 'retry';
    }
  }

  private unclaim(r: DigestRow) {
    return this.db.client.$executeRaw`SELECT app_email_unclaim(${r.user_id}::uuid, ${r.since}::timestamptz)`;
  }

  /** Turns the daily email off for someone, from the link in one of their emails. */
  async unsubscribe(userId: string) {
    await this.db.client.$executeRaw`SELECT app_email_unsubscribe(${userId.toLowerCase()}::uuid)`;
  }
}

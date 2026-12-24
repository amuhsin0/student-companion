import {
  ArgumentsHost,
  CanActivate,
  Catch,
  ExceptionFilter,
  ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Redis } from 'ioredis';
import { CONFIG, webOrigins, type Config } from '../config.js';
import { ctx } from './request-context.js';

/**
 * Every limit in one place. Each counts requests in a fixed window: per IP address, per signed-in user, or per university.
 * IP limits are generous because a whole school can share one address; per-user limits do the fine work.
 */
export const RULES = {
  /** Every request from one address. */
  ip: { by: 'ip', limit: 2000, windowSec: 60 },
  /** Starting or finishing a sign-in (Google, development). A class of 30 signing in at once is about 90. */
  signIn: { by: 'ip', limit: 200, windowSec: 300, redirect: true },
  signInJson: { by: 'ip', limit: 200, windowSec: 300 },
  /** Refreshing the access token: every page load and every 15 minutes. */
  refresh: { by: 'ip', limit: 1000, windowSec: 300 },
  /** Everything one signed-in person does. */
  user: { by: 'user', limit: 300, windowSec: 60 },
  /** Everything inside one university or space, so one cannot crowd out the others. */
  university: { by: 'university', limit: 20000, windowSec: 60 },
  /** AI Tutor questions: each one is a paid model call. */
  aiMinute: { by: 'user', limit: 10, windowSec: 60 },
  aiDay: { by: 'user', limit: 200, windowSec: 86_400 },
  /** Course material uploads (each is read and split into passages). */
  upload: { by: 'user', limit: 60, windowSec: 3600 },
  /** Photos and recordings added. High enough for putting a whole backup back. */
  files: { by: 'user', limit: 600, windowSec: 3600 },
  /** Entering authenticator or recovery codes: 10 tries in 5 minutes against a million possible codes. */
  mfa: { by: 'user', limit: 10, windowSec: 300 },
  /** "Stop these emails" links, which work without signing in. */
  emailOff: { by: 'ip', limit: 30, windowSec: 300 },
  /** Crash reports from the website, which work without signing in. */
  problem: { by: 'ip', limit: 60, windowSec: 300 },
  /** The Android app saving its phone, which works with a ticket instead of signing in. */
  appPush: { by: 'ip', limit: 120, windowSec: 300 },
  /** Making a backup file, and putting one back. */
  export: { by: 'user', limit: 10, windowSec: 3600 },
} as const satisfies Record<string, Rule>;

interface Rule {
  by: 'ip' | 'user' | 'university';
  limit: number;
  windowSec: number;
  /** A browser page, not a fetch: send the browser back to the sign-in page with a message instead of a JSON error. */
  redirect?: boolean;
}
export type RuleName = keyof typeof RULES;

const RATE_LIMIT = 'sc:rate-limit';
/** Extra limits for one route, on top of the ip, user and university limits every route has. */
export const RateLimit = (...rules: RuleName[]) => SetMetadata(RATE_LIMIT, rules);
const SKIP = 'sc:rate-limit-skip';
/** No limits at all (health checks). */
export const NoRateLimit = () => SetMetadata(SKIP, true);

// ---- Counters ----

export interface Counter {
  /** Counts one request in this window and returns the count so far. */
  hit(key: string, windowMs: number): Promise<number>;
  close?(): Promise<void>;
}

/** For one API process (development, tests, a single server). */
export class MemoryCounter implements Counter {
  private readonly counts = new Map<string, { n: number; expires: number }>();
  private lastSweep = Date.now();

  async hit(key: string, windowMs: number) {
    const now = Date.now();
    if (now - this.lastSweep > 60_000) {
      this.lastSweep = now;
      for (const [k, v] of this.counts) if (v.expires <= now) this.counts.delete(k);
    }
    const entry = this.counts.get(key);
    if (entry && entry.expires > now) return ++entry.n;
    this.counts.set(key, { n: 1, expires: now + windowMs });
    return 1;
  }
}

/** Shared by every API process through Redis, when REDIS_URL is set. */
export class RedisCounter implements Counter {
  constructor(private readonly redis: Redis) {}

  async hit(key: string, windowMs: number) {
    const res = await this.redis.multi().incr(key).pexpire(key, windowMs).exec();
    const err = res?.find(([e]) => e)?.[0];
    if (err || !res) throw err ?? new Error('Redis transaction aborted');
    return Number(res[0]![1]);
  }

  async close() {
    await this.redis.quit().catch(() => {});
  }
}

// ---- The limiter ----

export class RateLimited extends HttpException {
  constructor(readonly retryAfter: number, readonly redirect: boolean) {
    const wait = retryAfter < 90 ? `${retryAfter} seconds` : retryAfter < 5400 ? `${Math.ceil(retryAfter / 60)} minutes` : `${Math.ceil(retryAfter / 3600)} hours`;
    super({ statusCode: 429, code: 'rate_limited', message: `Too many requests. Try again in ${wait}.`, retryAfter }, 429);
  }
}

@Injectable()
export class RateLimiter implements OnModuleDestroy {
  private readonly log = new Logger('RateLimiter');
  readonly on: boolean;
  private readonly counter: Counter;
  private warned = 0;

  constructor(@Inject(CONFIG) config: Config) {
    this.on = config.RATE_LIMIT !== 'off';
    this.counter = config.REDIS_URL
      ? new RedisCounter(new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false }))
      : new MemoryCounter();
  }

  /** Throws RateLimited when any of these rules is over its limit. Rules whose key is unknown (no user yet) are skipped. */
  async check(names: readonly RuleName[], keys: { ip?: string; user?: string; university?: string }) {
    if (!this.on) return;
    const now = Date.now();
    let blocked = null as { retryAfter: number; redirect: boolean } | null;
    for (const name of names) {
      const rule: Rule = RULES[name];
      const id = keys[rule.by];
      if (!id) continue;
      const windowMs = rule.windowSec * 1000;
      const slot = Math.floor(now / windowMs);
      let n: number;
      try {
        n = await this.counter.hit(`rl:${name}:${id}:${slot}`, windowMs);
      } catch (e) {
        // A counter outage must not take the app down with it: let the request through and say so in the log, at most once a minute.
        if (now - this.warned > 60_000) {
          this.warned = now;
          this.log.warn(`Rate limits are not being counted: ${(e as Error).message}`);
        }
        return;
      }
      if (n > rule.limit) {
        const retryAfter = Math.max(1, Math.ceil(((slot + 1) * windowMs - now) / 1000));
        if (!blocked || retryAfter > blocked.retryAfter) blocked = { retryAfter, redirect: !!rule.redirect || !!blocked?.redirect };
      }
    }
    if (blocked) throw new RateLimited(blocked.retryAfter, blocked.redirect);
  }

  async onModuleDestroy() {
    await this.counter.close?.();
  }
}

const routeRules = (reflector: Reflector, context: ExecutionContext) => {
  const targets = [context.getHandler(), context.getClass()];
  if (reflector.getAllAndOverride<boolean>(SKIP, targets)) return null;
  return reflector.getAllAndOverride<RuleName[]>(RATE_LIMIT, targets) ?? [];
};

/** Runs first, before sign-in is checked, so a flood from one address is turned away cheaply. */
@Injectable()
export class IpRateLimitGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly limiter: RateLimiter) {}

  async canActivate(context: ExecutionContext) {
    const extra = routeRules(this.reflector, context);
    if (!extra || !this.limiter.on) return true;
    const ip = context.switchToHttp().getRequest<Request>().ip ?? 'unknown';
    await this.limiter.check(['ip', ...extra.filter((r) => RULES[r].by === 'ip')], { ip });
    return true;
  }
}

/** Runs last, once the user and university are known. */
@Injectable()
export class UserRateLimitGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly limiter: RateLimiter) {}

  async canActivate(context: ExecutionContext) {
    const extra = routeRules(this.reflector, context);
    if (!extra || !this.limiter.on) return true;
    const c = ctx();
    if (!c.userId) return true;
    await this.limiter.check(['user', 'university', ...extra.filter((r) => RULES[r].by !== 'ip')], { user: c.userId, university: c.universityId });
    return true;
  }
}

/** Sends 429 with Retry-After, or for a sign-in page, back to the sign-in page with a message. */
@Catch(RateLimited)
export class RateLimitFilter implements ExceptionFilter {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  catch(e: RateLimited, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    res.setHeader('Retry-After', String(e.retryAfter));
    if (e.redirect) return res.redirect(302, new URL('/sign-in?error=rate_limited', webOrigins(this.config)[0]).toString());
    res.status(429).json(e.getResponse());
  }
}

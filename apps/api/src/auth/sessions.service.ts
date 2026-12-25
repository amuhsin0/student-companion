import { Inject, Injectable } from '@nestjs/common';
import { withContext } from '@sc/db';
import type { CookieOptions, Request, Response } from 'express';
import { DbService } from '../common/db.service.js';
import { CONFIG, type Config, publicPath } from '../config.js';
import { randomToken, sha256 } from './crypto.js';
import { ACCESS_TTL_SECONDS, TokensService } from './tokens.service.js';

export const REFRESH_COOKIE = 'sc_refresh';
const REFRESH_TTL_MS = 14 * 24 * 3600 * 1000;

export interface IssuedSession {
  accessToken: string;
  expiresIn: number;
  user: { id: string; email: string; displayName: string | null; locale: string | null; isPlatformOwner: boolean };
}

/** Refresh tokens live in an httpOnly cookie and only as a hash in the database; access tokens last 15 minutes. */
@Injectable()
export class SessionsService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: DbService,
    private readonly tokens: TokensService,
  ) {}

  private cookie(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.API_PUBLIC_URL.startsWith('https://'),
      path: publicPath(this.config, '/auth'),
      maxAge: REFRESH_TTL_MS,
    };
  }

  async start(res: Response, req: Request, userId: string, mfa: boolean): Promise<IssuedSession> {
    const refresh = randomToken();
    const [{ id: sid }] = await this.db.client.$queryRaw<{ id: string }[]>`
      SELECT app_session_create(${userId}::uuid, ${sha256(refresh)}, ${mfa}, ${new Date(Date.now() + REFRESH_TTL_MS)},
        ${req.ip ?? null}, ${req.get('user-agent')?.slice(0, 300) ?? null}) AS id`;
    res.cookie(REFRESH_COOKIE, refresh, this.cookie());
    return this.issue(userId, mfa, sid);
  }

  /**
   * Swaps the refresh cookie for a new one. Null means signed out (unknown, expired or reused token). The last one used
   * works again while its replacement was never used: the answer with it was lost (a phone closed the app).
   */
  async rotate(res: Response, req: Request, refresh: string): Promise<IssuedSession | null> {
    const next = randomToken();
    const rows = await this.db.client.$queryRaw<{ user_id: string; mfa: boolean; session_id: string }[]>`
      SELECT * FROM app_session_rotate(${sha256(refresh)}, ${sha256(next)}, ${new Date(Date.now() + REFRESH_TTL_MS)},
        ${req.ip ?? null}, ${req.get('user-agent')?.slice(0, 300) ?? null})`;
    if (rows.length === 0) {
      this.clear(res);
      return null;
    }
    res.cookie(REFRESH_COOKIE, next, this.cookie());
    return this.issue(rows[0].user_id, rows[0].mfa, rows[0].session_id);
  }

  async end(res: Response, refresh: string | undefined) {
    if (refresh) await this.db.client.$executeRaw`SELECT app_session_revoke(${sha256(refresh)})`;
    this.clear(res);
  }

  /**
   * Marks the signed-in person's current session as having passed the second step and returns a new access token saying so.
   * Refreshes keep it for the rest of the session. Null when that session has ended.
   */
  async stepUp(userId: string, sessionId: string): Promise<IssuedSession | null> {
    const rows = await withContext(this.db.client, { userId }, (tx) => tx.$queryRaw<{ ok: boolean }[]>`SELECT app_session_step_up(${sessionId}::uuid) AS ok`);
    return rows[0]?.ok ? this.issue(userId, true, sessionId) : null;
  }

  clear(res: Response) {
    const { maxAge: _m, ...opts } = this.cookie();
    res.clearCookie(REFRESH_COOKIE, opts);
  }

  private async issue(userId: string, mfa: boolean, sid: string): Promise<IssuedSession> {
    const user = await withContext(this.db.client, { userId }, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true, displayName: true, locale: true, isPlatformOwner: true } }),
    );
    const accessToken = await this.tokens.sign({ sub: user.id, email: user.email, mfa, sid });
    return { accessToken, expiresIn: ACCESS_TTL_SECONDS, user };
  }
}

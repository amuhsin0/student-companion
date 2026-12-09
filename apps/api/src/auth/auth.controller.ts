import { Body, Controller, Get, HttpCode, Inject, NotFoundException, Post, Query, Req, Res, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { DevLogin } from '@sc/schemas';
import type { Request, Response } from 'express';
import * as oidc from 'openid-client';
import { readCookie } from '../common/cookies.js';
import { DbService } from '../common/db.service.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CONFIG, webOrigins, type Config, publicPath } from '../config.js';
import { seal, unseal } from './crypto.js';
import { Public } from './decorators.js';
import { REFRESH_COOKIE, SessionsService } from './sessions.service.js';
import { googleAuthoritative, GoogleService } from './google.service.js';
import { TokensService } from './tokens.service.js';

const GOOGLE_COOKIE = 'sc_google';
const SIGN_IN_TTL_MS = 10 * 60 * 1000;

interface Pending {
  verifier: string;
  state: string;
  nonce: string;
  returnTo: string;
  exp: number;
}

/** Only paths on the web app, never another site ("//evil.example" or "/\\evil"). */
const safeReturn = (p: unknown) =>
  typeof p === 'string' && /^\/(?![/\\])[A-Za-z0-9\-._~/?=&%]*$/.test(p) && p.length < 300 ? p : '/dashboard';

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: DbService,
    private readonly sessions: SessionsService,
    private readonly tokens: TokensService,
    private readonly google: GoogleService,
  ) {}

  private web(path: string) {
    return new URL(path, webOrigins(this.config)[0]).toString();
  }

  /** Which ways to sign in the sign-in page should offer. */
  @Get('providers')
  providers() {
    return { google: this.google.enabled, dev: !!this.config.AUTH_DEV_LOGIN };
  }

  private googleFail(res: Response, code: string) {
    res.clearCookie(GOOGLE_COOKIE, { path: publicPath(this.config, '/auth/google') });
    res.redirect(302, this.web(`/sign-in?error=${code}`));
  }

  /** Sign-in with Google, the only way in, step 1: the sign-in page's button sends the browser here. */
  @Get('google/start')
  @RateLimit('signIn')
  async googleStart(@Query('returnTo') returnTo: string, @Res() res: Response) {
    if (!this.google.enabled) return this.googleFail(res, 'google_off');
    let config: oidc.Configuration;
    try {
      config = await this.google.config();
    } catch {
      return this.googleFail(res, 'google_unreachable');
    }
    const pending: Pending = {
      verifier: oidc.randomPKCECodeVerifier(),
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
      returnTo: safeReturn(returnTo),
      exp: Date.now() + SIGN_IN_TTL_MS,
    };
    res.cookie(GOOGLE_COOKIE, seal(this.google.key, JSON.stringify(pending)), {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.API_PUBLIC_URL.startsWith('https://'),
      path: publicPath(this.config, '/auth/google'),
      maxAge: SIGN_IN_TTL_MS,
    });
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: this.google.redirectUri,
      scope: 'openid email profile',
      code_challenge: await oidc.calculatePKCECodeChallenge(pending.verifier),
      code_challenge_method: 'S256',
      state: pending.state,
      nonce: pending.nonce,
      prompt: 'select_account',
    });
    res.redirect(302, url.toString());
  }

  /** Sign-in with Google, step 2: Google sends the browser back here with a code. */
  @Get('google/callback')
  @RateLimit('signIn')
  async googleCallback(@Req() req: Request, @Res() res: Response) {
    const raw = readCookie(req, GOOGLE_COOKIE);
    const opened = raw ? unseal(this.google.key, raw) : null;
    const pending = opened ? (JSON.parse(opened) as Pending) : null;
    if (!pending || pending.exp < Date.now()) return this.googleFail(res, 'sso_expired');
    res.clearCookie(GOOGLE_COOKIE, { path: publicPath(this.config, '/auth/google') });
    if (!this.google.enabled) return this.googleFail(res, 'google_off');

    let claims: oidc.IDToken | undefined;
    try {
      const tokens = await oidc.authorizationCodeGrant(await this.google.config(), new URL(publicPath(this.config, req.originalUrl), this.config.API_PUBLIC_URL), {
        pkceCodeVerifier: pending.verifier,
        expectedState: pending.state,
        expectedNonce: pending.nonce,
        idTokenExpected: true,
      });
      claims = tokens.claims();
    } catch {
      return this.googleFail(res, 'sso_failed');
    }
    if (!claims || typeof claims.sub !== 'string') return this.googleFail(res, 'sso_failed');
    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
    if (!email || claims.email_verified !== true) return this.googleFail(res, 'email_unverified');

    let userId: string;
    try {
      const name = typeof claims.name === 'string' ? claims.name : null;
      ({ userId } = await this.db.provisionGoogleUser(claims.sub, email, name, googleAuthoritative(email, claims.hd)));
    } catch (e) {
      const code = (e as { meta?: { code?: string }; code?: string }).meta?.code ?? '';
      return this.googleFail(res, code === '42501' || /authoritative/.test(String(e)) ? 'use_university' : 'account_conflict');
    }
    await this.sessions.start(res, req, userId, false);
    res.redirect(302, this.web(pending.returnTo));
  }

  /** The web app calls this on load and before the access token runs out. */
  @Post('refresh')
  @RateLimit('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.checkOrigin(req);
    const refresh = readCookie(req, REFRESH_COOKIE);
    const issued = refresh ? await this.sessions.rotate(res, req, refresh) : null;
    if (!issued) throw new UnauthorizedException('Signed out');
    return issued;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.checkOrigin(req);
    await this.sessions.end(res, readCookie(req, REFRESH_COOKIE));
  }

  /** Local development only (AUTH_DEV_LOGIN=true, never in production). */
  @Post('dev/login')
  @RateLimit('signInJson')
  @HttpCode(200)
  async devLogin(@Body(new ZodPipe(DevLogin)) body: DevLogin, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!this.config.AUTH_DEV_LOGIN) throw new NotFoundException();
    const userId = await this.db.provisionUser(`dev|${body.email}`, body.email, body.name ?? null);
    return this.sessions.start(res, req, userId, body.mfa);
  }

  /** Public key for anything else that needs to check this API's access tokens. */
  @Get('jwks')
  jwks() {
    return { keys: [this.tokens.publicJwk] };
  }

  /** Cookie-authenticated routes accept only the web app's own origin (CSRF protection). */
  private checkOrigin(req: Request) {
    const origin = req.get('origin');
    if (!origin || !webOrigins(this.config).includes(origin)) throw new ForbiddenException('Unknown origin');
  }
}

import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { PUBLIC } from './decorators.js';
import { TokensService } from './tokens.service.js';

/** Checks this API's own access token (from /auth/refresh) on every request that is not @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly db: DbService, private readonly tokens: TokensService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, [context.getHandler(), context.getClass()])) return true;

    const header = context.switchToHttp().getRequest<Request>().get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new UnauthorizedException('Sign in required');

    let claims;
    try {
      claims = await this.tokens.verify(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    const c = ctx();
    c.userId = claims.sub;
    c.email = claims.email;
    c.mfa = claims.mfa;
    c.sessionId = claims.sid;
    const me = await this.db.tx((tx) => tx.user.findUnique({ where: { id: claims.sub }, select: { isPlatformOwner: true } }));
    if (!me) throw new UnauthorizedException('Unknown user');
    c.platformOwner = me.isPlatformOwner;
    return true;
  }
}

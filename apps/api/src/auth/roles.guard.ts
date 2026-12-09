import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ADMIN_ROLES, type Role } from '@sc/schemas';
import { ctx } from '../common/request-context.js';
import { NOT_PERSONAL, PLATFORM_OWNER, ROLES } from './decorators.js';

const mfaRequired = () =>
  new ForbiddenException({ code: 'mfa_required', message: 'Enter a code from your authenticator app to do this' });

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const c = ctx();

    if (this.reflector.getAllAndOverride<boolean>(PLATFORM_OWNER, targets)) {
      if (!c.platformOwner) throw new ForbiddenException('Platform Owners only');
      if (!c.mfa) throw mfaRequired();
    }

    if (c.personal && this.reflector.getAllAndOverride<boolean>(NOT_PERSONAL, targets)) {
      throw new ForbiddenException('A personal study space is private: this is not available in it');
    }

    const needed = this.reflector.getAllAndOverride<Role[]>(ROLES, targets);
    if (needed?.length) {
      const granted = (c.roles ?? []).filter((m) => needed.includes(m.role)).map((m) => m.role);
      if (granted.length === 0) throw new ForbiddenException('Your role cannot do this');
      // Admin powers need a two-factor sign-in. A route also open to non-admin roles
      // stays open to an admin who holds one of those roles too.
      // The owner of a personal space is its admin and needs no second factor: it holds only their own data.
      if (!c.mfa && !c.personal && granted.every((r) => ADMIN_ROLES.includes(r))) throw mfaRequired();
    }
    return true;
  }
}

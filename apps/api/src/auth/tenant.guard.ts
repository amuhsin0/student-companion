import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { NO_TENANT, PUBLIC } from './decorators.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every university route names its university in X-University-Id; the user must be a member of it. */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly db: DbService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true;
    if (this.reflector.getAllAndOverride<boolean>(NO_TENANT, targets)) return true;

    const id = context.switchToHttp().getRequest<Request>().get('x-university-id') ?? '';
    if (!UUID.test(id)) throw new BadRequestException('X-University-Id header is required');

    const c = ctx();
    c.universityId = id.toLowerCase();
    const { university, memberships } = await this.db.tx(async (tx) => ({
      university: await tx.university.findUnique({ where: { id: c.universityId }, select: { status: true, kind: true } }),
      memberships: await tx.membership.findMany({
        where: { userId: c.userId, universityId: c.universityId },
        select: { role: true, departmentId: true },
      }),
    }));
    // The same answer for "no such university" and "not a member", so ids cannot be probed.
    if (!university || memberships.length === 0) {
      c.universityId = undefined;
      throw new ForbiddenException('You are not a member of this university');
    }
    if (university.status !== 'ACTIVE') throw new ForbiddenException('This university is suspended');
    c.roles = memberships;
    c.personal = university.kind === 'personal';
    return true;
  }
}

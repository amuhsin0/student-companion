import { Body, ConflictException, Controller, Get, HttpCode, Logger, NotFoundException, Post } from '@nestjs/common';
import { CreateUniversity, ResetTwoStep } from '@sc/schemas';
import { RateLimit } from '../common/rate-limit.js';
import { NoTenant, PlatformOwnerOnly } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';

/** Platform Owner routes. They see universities' names and status, never their students' content. */
@NoTenant()
@PlatformOwnerOnly()
@Controller('platform/universities')
export class PlatformController {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  @Get()
  list() {
    return this.db.tx((tx) =>
      // Personal study spaces are their owners' private data, not institutions to manage.
      tx.university.findMany({ where: { kind: 'university' }, select: { id: true, name: true, slug: true, region: true, status: true, createdAt: true }, orderBy: { name: 'asc' } }),
    );
  }

  @Post()
  create(@Body(new ZodPipe(CreateUniversity)) body: CreateUniversity) {
    return this.db.tx(async (tx) => {
      if (await tx.university.findUnique({ where: { slug: body.slug }, select: { id: true } })) {
        throw new ConflictException(`The address ${body.slug} is taken`);
      }
      const uni = await tx.university.create({
        data: { name: body.name, slug: body.slug, region: body.region },
        select: { id: true, name: true, slug: true, region: true, status: true },
      });
      // Act inside the new university for the rest of this transaction.
      ctx().universityId = uni.id;
      await tx.$executeRaw`SELECT set_config('app.university_id', ${uni.id}, true)`;
      const [{ id: adminId }] = await tx.$queryRaw<{ id: string }[]>`SELECT app_user_id_for_email(${body.firstAdminEmail}) AS id`;
      await tx.membership.create({ data: { universityId: uni.id, userId: adminId, role: 'UNIVERSITY_ADMIN' } });
      await this.audit.record(tx, {
        action: 'university.create',
        targetType: 'university',
        targetId: uni.id,
        after: { ...uni, firstAdminEmail: body.firstAdminEmail },
      });
      return uni;
    });
  }
}

/** Platform Owner help for people, by email address only. */
@NoTenant()
@PlatformOwnerOnly()
@Controller('platform/users')
export class PlatformUsersController {
  private readonly log = new Logger('Platform');

  constructor(private readonly db: DbService) {}

  /** Turns off someone's two-step sign-in, for a person who lost their phone and recovery codes. Check who they are first. */
  @Post('two-step/reset')
  @RateLimit('mfa')
  @HttpCode(200)
  async resetTwoStep(@Body(new ZodPipe(ResetTwoStep)) body: ResetTwoStep) {
    const [{ done }] = await this.db.tx((tx) => tx.$queryRaw<{ done: boolean }[]>`SELECT app_reset_totp(${body.email}) AS done`);
    if (!done) throw new NotFoundException('Nobody with that email address has two-step sign-in on.');
    // Not tied to one university, so it goes to the server log rather than a university's audit log.
    this.log.warn(`Two-step sign-in reset for ${body.email} by platform owner ${ctx().userId}`);
    return { reset: true };
  }
}

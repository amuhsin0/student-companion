import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Patch, Post, Res, StreamableFile } from '@nestjs/common';
import { DeleteAccount, ProfilePatch } from '@sc/schemas';
import type { Response } from 'express';
import { NoTenant } from '../auth/decorators.js';
import { SessionsService } from '../auth/sessions.service.js';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { RateLimit } from '../common/rate-limit.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { EmailService } from '../email/email.service.js';

/** Everything a person keeps in a university, for "Download my data". Each table is read as them (row-level security) and filtered to their own rows. */
const EXPORT = [
  'plannerSettings', 'studyCourse', 'studyTopic', 'assessment', 'fixedEvent', 'plannerItem',
  'studyNote', 'flashcard', 'quiz', 'quizQuestion', 'quizAttempt', 'mistake',
  'enrollment', 'courseTopicProgress', 'notification', 'notificationPreference', 'tutorThread', 'tutorMessage',
] as const;

@Controller('me')
export class MeController {
  constructor(
    private readonly db: DbService,
    private readonly sessions: SessionsService,
    private readonly email: EmailService,
  ) {}

  /** The signed-in user, how they can sign in, and every university or personal space they belong to. */
  @NoTenant()
  @Get()
  me() {
    return this.db.tx(async (tx) => {
      const row = await tx.user.findUniqueOrThrow({
        where: { id: ctx().userId },
        select: { id: true, email: true, displayName: true, locale: true, emailDigest: true, isPlatformOwner: true, authSubject: true, googleSubject: true, createdAt: true },
      });
      const { authSubject, googleSubject, ...user } = row;
      const memberships = await tx.membership.findMany({
        where: { userId: user.id },
        select: { role: true, departmentId: true, university: { select: { id: true, name: true, slug: true, status: true, kind: true } } },
        orderBy: { createdAt: 'asc' },
      });
      // Subjects are identifiers at the provider; only whether each is linked is shown.
      const signIn = { google: !!googleSubject, dev: !!authSubject?.startsWith('dev|') };
      // emailAvailable: whether this server can send the daily email at all (Settings offers it only then).
      return { user, signIn, memberships, emailAvailable: this.email.enabled };
    });
  }

  /** Their name, the app language their plans, reminders and AI Tutor answers are written in, and whether they get the daily email. */
  @NoTenant()
  @Patch()
  update(@Body(new ZodPipe(ProfilePatch)) body: ProfilePatch) {
    return this.db.tx((tx) =>
      tx.user.update({
        where: { id: ctx().userId },
        data: {
          ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
          ...(body.locale !== undefined ? { locale: body.locale } : {}),
          ...(body.emailDigest !== undefined ? { emailDigest: body.emailDigest } : {}),
        },
        select: { id: true, email: true, displayName: true, locale: true, emailDigest: true },
      }),
    );
  }

  /** Ends every session on every device, this one included. Nothing they saved is touched. */
  @NoTenant()
  @Post('sign-out-everywhere')
  @HttpCode(200)
  async signOutEverywhere(@Res({ passthrough: true }) res: Response) {
    const rows = await this.db.tx((tx) => tx.$queryRaw<{ n: number }[]>`SELECT app_session_revoke_mine() AS n`);
    this.sessions.clear(res);
    return { ended: rows[0]?.n ?? 0 };
  }

  /**
   * Deletes the account for good: personal spaces with everything in them, and the person's own data everywhere.
   * Confirmed by typing their email address; with two-step sign-in on, this session must have passed it.
   */
  @NoTenant()
  @Delete()
  @HttpCode(204)
  async remove(@Body(new ZodPipe(DeleteAccount)) body: DeleteAccount, @Res({ passthrough: true }) res: Response) {
    const c = ctx();
    if (body.confirm !== c.email?.toLowerCase()) throw new BadRequestException({ code: 'confirm_mismatch', message: 'Type your email address exactly to confirm.' });
    const totp = await this.db.tx((tx) => tx.userTotp.findUnique({ where: { userId: c.userId! }, select: { confirmedAt: true } }));
    if (totp?.confirmedAt && !c.mfa) throw new ForbiddenException({ code: 'mfa_required', message: 'Enter a code from your authenticator app to do this' });
    try {
      await this.db.tx((tx) => tx.$executeRaw`SELECT app_delete_me()`);
    } catch (e) {
      if (/last university admin/.test(String(e))) {
        throw new ConflictException({ code: 'last_admin', message: 'You are the only admin of a university. Make someone else its admin first.' });
      }
      throw e;
    }
    this.sessions.clear(res);
  }

  /** Download my data: a JSON file of everything they keep in this university or space. */
  @Get('export')
  @RateLimit('export')
  async export() {
    const userId = ctx().userId!;
    const data = await this.db.tx(async (tx) => {
      const out: Record<string, unknown> = {};
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, displayName: true, createdAt: true } });
      const university = await tx.university.findUnique({ where: { id: ctx().universityId }, select: { name: true, kind: true } });
      for (const name of EXPORT) {
        const delegate = (tx as unknown as Record<string, { findMany(a: object): Promise<unknown[]> }>)[name]!;
        out[name] = await delegate.findMany({ where: { userId } });
      }
      return { exportedAt: new Date().toISOString(), user, university, ...out };
    });
    const day = new Date().toISOString().slice(0, 10);
    return new StreamableFile(Buffer.from(JSON.stringify(data, null, 2)), {
      type: 'application/json',
      disposition: `attachment; filename="my-study-data-${day}.json"`,
    });
  }
}

import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Patch, PayloadTooLargeException, Post, Put, Res, StreamableFile, UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DeleteAccount, PHOTO_MAX_BYTES, ProfilePatch } from '@sc/schemas';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { NoTenant } from '../auth/decorators.js';
import { SessionsService } from '../auth/sessions.service.js';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { EmailService } from '../email/email.service.js';
import { shownPhoto } from '../files/sniff.js';

/** What Settings › Profile shows and changes. */
const PROFILE = { id: true, email: true, displayName: true, school: true, college: true, studyYear: true, goal: true, photoAt: true, locale: true, emailDigest: true } as const;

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
        select: { ...PROFILE, isPlatformOwner: true, authSubject: true, googleSubject: true, createdAt: true },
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

  /** Their name, where and what they study, the app language their plans, reminders and AI Tutor answers are written in, and whether they get the daily email. */
  @NoTenant()
  @Patch()
  update(@Body(new ZodPipe(ProfilePatch)) body: ProfilePatch) {
    return this.db.tx((tx) =>
      tx.user.update({
        where: { id: ctx().userId },
        data: {
          ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
          ...(body.school !== undefined ? { school: body.school } : {}),
          ...(body.college !== undefined ? { college: body.college } : {}),
          ...(body.studyYear !== undefined ? { studyYear: body.studyYear } : {}),
          ...(body.goal !== undefined ? { goal: body.goal } : {}),
          ...(body.locale !== undefined ? { locale: body.locale } : {}),
          ...(body.emailDigest !== undefined ? { emailDigest: body.emailDigest } : {}),
        },
        select: PROFILE,
      }),
    );
  }

  /** Their profile photo: multipart/form-data with a "file" field. */
  @NoTenant()
  @Put('photo')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: PHOTO_MAX_BYTES + 1, files: 1, fields: 0 } }))
  setPhoto(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Choose a file to upload');
    if (file.buffer.length > PHOTO_MAX_BYTES) throw new PayloadTooLargeException('Profile photos can be up to 1 MB');
    const photo = shownPhoto(file.buffer);
    const userId = ctx().userId!;
    return this.db.tx(async (tx) => {
      await tx.userPhoto.upsert({ where: { userId }, create: { userId, ...photo }, update: photo });
      return tx.user.update({ where: { id: userId }, data: { photoAt: new Date() }, select: PROFILE });
    });
  }

  @NoTenant()
  @Delete('photo')
  removePhoto() {
    const userId = ctx().userId!;
    return this.db.tx(async (tx) => {
      await tx.userPhoto.deleteMany({ where: { userId } });
      return tx.user.update({ where: { id: userId }, data: { photoAt: null }, select: PROFILE });
    });
  }

  /** Seen by nobody but them. */
  @NoTenant()
  @Get('photo')
  photo() {
    return this.db.tx(async (tx) => {
      const p = await tx.userPhoto.findUnique({ where: { userId: ctx().userId! } });
      if (!p) throw new NotFoundException('No profile photo');
      const bytes = Buffer.from(p.bytes);
      return new StreamableFile(bytes, { type: p.mime, length: bytes.length });
    });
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
}

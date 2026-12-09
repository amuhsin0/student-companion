import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Post, UnauthorizedException } from '@nestjs/common';
import { MfaCode } from '@sc/schemas';
import QRCode from 'qrcode';
import { DbService } from '../common/db.service.js';
import { RateLimit } from '../common/rate-limit.js';
import { ctx } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CONFIG, type Config } from '../config.js';
import { seal, sha256, unseal } from './crypto.js';
import { NoTenant } from './decorators.js';
import { SessionsService } from './sessions.service.js';
import { matchStep, newRecoveryCodes, newSecret, normalizeRecovery, otpauthUrl } from './totp.js';

const wrongCode = () => new BadRequestException({ code: 'wrong_code', message: 'That code isn’t right. Check the time on your phone and try the newest code.' });

/**
 * Two-step sign-in with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and the like).
 * Anyone may turn it on; admin routes need a session that passed it, because Google does not say whether a second factor was used.
 */
@NoTenant()
@Controller('me/mfa')
export class MfaController {
  private readonly key: Buffer;

  constructor(
    @Inject(CONFIG) config: Config,
    private readonly db: DbService,
    private readonly sessions: SessionsService,
  ) {
    this.key = Buffer.from(config.SSO_SECRET_KEY, 'base64');
  }

  private row() {
    return this.db.tx((tx) => tx.userTotp.findUnique({ where: { userId: ctx().userId! } }));
  }

  private secretOf(row: { secretEnc: string }) {
    const secret = unseal(this.key, row.secretEnc);
    if (!secret) throw new Error('Authenticator secret could not be opened: was SSO_SECRET_KEY changed?');
    return secret;
  }

  /** Accepts a code once: the step must be later than the last one used, checked again as the row is updated. */
  private async useCode(row: { secretEnc: string; lastStep: bigint }, code: string) {
    const step = matchStep(this.secretOf(row), code, Number(row.lastStep));
    if (step === null) return false;
    const done = await this.db.tx((tx) => tx.userTotp.updateMany({ where: { userId: ctx().userId!, lastStep: { lt: step } }, data: { lastStep: step } }));
    return done.count === 1;
  }

  /** Marks this session as having passed the second step and returns the new access token. */
  private async stepUp() {
    const c = ctx();
    const issued = c.sessionId ? await this.sessions.stepUp(c.userId!, c.sessionId) : null;
    if (!issued) throw new UnauthorizedException('This session has ended. Sign in again.');
    return issued;
  }

  @Get()
  async status() {
    const row = await this.row();
    return { enabled: !!row?.confirmedAt, recoveryCodesLeft: row?.confirmedAt ? row.recoveryHashes.length : 0, thisSession: !!ctx().mfa };
  }

  /** Step 1: a new secret, as a QR code and as text to type in. Replaces an unfinished setup. */
  @Post('setup')
  @HttpCode(200)
  async setup() {
    const existing = await this.row();
    if (existing?.confirmedAt) throw new ConflictException('Two-step sign-in is already on. Turn it off first to move it to a new phone.');
    const secret = newSecret();
    const userId = ctx().userId!;
    await this.db.tx((tx) =>
      tx.userTotp.upsert({
        where: { userId },
        create: { userId, secretEnc: seal(this.key, secret) },
        update: { secretEnc: seal(this.key, secret), lastStep: 0, recoveryHashes: [] },
      }),
    );
    const url = otpauthUrl(secret, ctx().email ?? 'account');
    const qrSvg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return { secret: secret.match(/.{1,4}/g)!.join(' '), otpauthUrl: url, qrSvg };
  }

  /** Step 2: the first code proves the app is set up. Returns recovery codes, shown this once. */
  @Post('confirm')
  @RateLimit('mfa')
  @HttpCode(200)
  async confirm(@Body(new ZodPipe(MfaCode)) body: MfaCode) {
    const row = await this.row();
    if (!row) throw new NotFoundException('Start the setup first.');
    if (row.confirmedAt) throw new ConflictException('Two-step sign-in is already on.');
    if (!(await this.useCode(row, body.code))) throw wrongCode();
    const recoveryCodes = newRecoveryCodes();
    await this.db.tx((tx) =>
      tx.userTotp.update({ where: { userId: row.userId }, data: { confirmedAt: new Date(), recoveryHashes: recoveryCodes.map((c) => sha256(normalizeRecovery(c))) } }),
    );
    return { recoveryCodes, ...(await this.stepUp()) };
  }

  /** When an admin route asks for it: a code from the app, or one recovery code, which is then used up. */
  @Post('verify')
  @RateLimit('mfa')
  @HttpCode(200)
  async verify(@Body(new ZodPipe(MfaCode)) body: MfaCode) {
    const row = await this.row();
    if (!row?.confirmedAt) throw new NotFoundException({ code: 'mfa_not_set_up', message: 'Set up two-step sign-in in Settings first.' });
    let usedRecovery = false;
    if (!(await this.useCode(row, body.code.replace(/\s/g, '')))) {
      const hash = sha256(normalizeRecovery(body.code));
      if (!row.recoveryHashes.includes(hash)) throw wrongCode();
      // The row lock makes a second, simultaneous use of the same code find it gone.
      const done = await this.db.tx((tx) =>
        tx.userTotp.updateMany({
          where: { userId: row.userId, recoveryHashes: { has: hash } },
          data: { recoveryHashes: row.recoveryHashes.filter((h) => h !== hash) },
        }),
      );
      if (done.count !== 1) throw wrongCode();
      usedRecovery = true;
    }
    const left = usedRecovery ? row.recoveryHashes.length - 1 : row.recoveryHashes.length;
    return { recoveryCodesLeft: left, usedRecovery, ...(await this.stepUp()) };
  }

  /** New recovery codes (the old ones stop working). Needs a code from the app. */
  @Post('recovery-codes')
  @RateLimit('mfa')
  @HttpCode(200)
  async newCodes(@Body(new ZodPipe(MfaCode)) body: MfaCode) {
    const row = await this.row();
    if (!row?.confirmedAt) throw new NotFoundException('Two-step sign-in is off.');
    if (!(await this.useCode(row, body.code))) throw wrongCode();
    const recoveryCodes = newRecoveryCodes();
    await this.db.tx((tx) => tx.userTotp.update({ where: { userId: row.userId }, data: { recoveryHashes: recoveryCodes.map((c) => sha256(normalizeRecovery(c))) } }));
    return { recoveryCodes };
  }

  /** Turns it off. Needs a code from the app or a recovery code, so a borrowed laptop cannot do it. */
  @Post('disable')
  @RateLimit('mfa')
  @HttpCode(200)
  async disable(@Body(new ZodPipe(MfaCode)) body: MfaCode) {
    const row = await this.row();
    if (!row?.confirmedAt) return { enabled: false };
    const ok = (await this.useCode(row, body.code.replace(/\s/g, ''))) || row.recoveryHashes.includes(sha256(normalizeRecovery(body.code)));
    if (!ok) throw wrongCode();
    await this.db.tx((tx) => tx.userTotp.delete({ where: { userId: row.userId } }));
    return { enabled: false };
  }
}

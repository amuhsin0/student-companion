import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { withContext } from '@sc/db';
import { z } from 'zod';
import { NoTenant, Public } from '../auth/decorators.js';
import { DbService } from '../common/db.service.js';
import { RateLimit } from '../common/rate-limit.js';
import { ctx } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CONFIG, type Config } from '../config.js';
import { isPushEndpoint, PushService } from './push.service.js';
import { makeTicket, readTicket } from './ticket.js';

const Endpoint = z.string().max(1000).refine(isPushEndpoint, 'not a browser push service address');
const Keys = z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) });
/** The name the Android app gave itself on a phone. */
const Device = z.string().regex(/^[\w-]{16,64}$/);
const Subscribe = z.object({ endpoint: Endpoint, keys: Keys, device: Device.optional() });
type Subscribe = z.infer<typeof Subscribe>;
const Unsubscribe = z.union([z.object({ device: Device }), z.object({ endpoint: z.string().max(1000) })]);
type Unsubscribe = z.infer<typeof Unsubscribe>;
const ForDevice = z.object({ device: Device });
type ForDevice = z.infer<typeof ForDevice>;
const AppSubscribe = z.object({ ticket: z.string().max(300), endpoint: Endpoint, keys: Keys });
type AppSubscribe = z.infer<typeof AppSubscribe>;

/** Push notifications: the signed-in person's own devices, in every university they belong to. */
@Controller('push')
export class PushController {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: DbService,
    private readonly push: PushService,
  ) {}

  /** The public key browsers need to turn push on, or null when push is not set up. */
  @NoTenant()
  @Get('key')
  key() {
    return { publicKey: this.push.publicKey };
  }

  /** Saves this browser for the signed-in person, or the app on this phone when Google gave it a new address. */
  @NoTenant()
  @Post('subscriptions')
  @HttpCode(204)
  async subscribe(@Body(new ZodPipe(Subscribe)) body: Subscribe) {
    if (!this.push.enabled) throw new BadRequestException('Push notifications are not set up');
    await this.db.tx((tx) =>
      body.device
        ? tx.$executeRaw`SELECT app_push_subscribe_app(${body.device}, ${body.endpoint}, ${body.keys.p256dh}, ${body.keys.auth})`
        : tx.$executeRaw`SELECT app_push_subscribe(${body.endpoint}, ${body.keys.p256dh}, ${body.keys.auth})`,
    );
  }

  /** What the page hands to the Android app, so that it can save its phone for the signed-in person (see app()). */
  @NoTenant()
  @Post('app/ticket')
  @HttpCode(200)
  ticket(@Body(new ZodPipe(ForDevice)) body: ForDevice) {
    if (!this.push.enabled) throw new BadRequestException('Push notifications are not set up');
    return { ticket: makeTicket(this.config.SSO_SECRET_KEY, ctx().userId!, body.device) };
  }

  /** The Android app saves its phone, once Android lets it show notifications. The ticket says whose phone it is. */
  @Public()
  @NoTenant()
  @RateLimit('appPush')
  @Post('app')
  @HttpCode(204)
  async app(@Body(new ZodPipe(AppSubscribe)) body: AppSubscribe) {
    const who = readTicket(this.config.SSO_SECRET_KEY, body.ticket);
    if (!who) throw new ForbiddenException('This ticket is not valid any more');
    await withContext(this.db.client, { userId: who.userId }, (tx) => tx.$executeRaw`SELECT app_push_subscribe_app(${who.device}, ${body.endpoint}, ${body.keys.p256dh}, ${body.keys.auth})`);
  }

  /** Whether the app on this phone is saved for the signed-in person, with which address, and since when. */
  @NoTenant()
  @Get('app/:device')
  async appState(@Param('device', new ZodPipe(Device)) device: string) {
    const row = await this.db.tx((tx) => tx.pushSubscription.findUnique({ where: { device }, select: { endpoint: true, createdAt: true } }));
    return { on: !!row, endpoint: row?.endpoint ?? null, at: row?.createdAt.toISOString() ?? null };
  }

  /** Stops pushes to this browser or app (turning them off, or signing out). */
  @NoTenant()
  @Delete('subscriptions')
  @HttpCode(204)
  async unsubscribe(@Body(new ZodPipe(Unsubscribe)) body: Unsubscribe) {
    await this.db.tx((tx) => tx.pushSubscription.deleteMany({ where: 'device' in body ? { device: body.device } : { endpoint: body.endpoint } }));
  }
}

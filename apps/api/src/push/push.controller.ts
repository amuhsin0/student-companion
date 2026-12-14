import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import { NoTenant } from '../auth/decorators.js';
import { DbService } from '../common/db.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { isPushEndpoint, PushService } from './push.service.js';

const Endpoint = z.string().max(1000).refine(isPushEndpoint, 'not a browser push service address');
const Subscribe = z.object({
  endpoint: Endpoint,
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
type Subscribe = z.infer<typeof Subscribe>;
const Unsubscribe = z.object({ endpoint: z.string().max(1000) });
type Unsubscribe = z.infer<typeof Unsubscribe>;

/** Push notifications: the signed-in person's own devices, in every university they belong to. */
@Controller('push')
export class PushController {
  constructor(
    private readonly db: DbService,
    private readonly push: PushService,
  ) {}

  /** The public key browsers need to turn push on, or null when push is not set up. */
  @NoTenant()
  @Get('key')
  key() {
    return { publicKey: this.push.publicKey };
  }

  /** Saves this browser or app for the signed-in person. */
  @NoTenant()
  @Post('subscriptions')
  @HttpCode(204)
  async subscribe(@Body(new ZodPipe(Subscribe)) body: Subscribe) {
    if (!this.push.enabled) throw new BadRequestException('Push notifications are not set up');
    await this.db.tx((tx) => tx.$executeRaw`SELECT app_push_subscribe(${body.endpoint}, ${body.keys.p256dh}, ${body.keys.auth})`);
  }

  /** Stops pushes to this browser or app (turning them off, or signing out). */
  @NoTenant()
  @Delete('subscriptions')
  @HttpCode(204)
  async unsubscribe(@Body(new ZodPipe(Unsubscribe)) body: Unsubscribe) {
    await this.db.tx((tx) => tx.pushSubscription.deleteMany({ where: { endpoint: body.endpoint } }));
  }
}

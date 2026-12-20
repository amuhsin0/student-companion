import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { createClient, PrismaClient, provisionGoogleUser, provisionUser, Tx, withContext } from '@sc/db';
import { CONFIG, type Config } from '../config.js';
import { ctx } from './request-context.js';

@Injectable()
export class DbService implements OnModuleDestroy {
  readonly client: PrismaClient;

  constructor(@Inject(CONFIG) config: Config) {
    this.client = createClient(config.DATABASE_URL);
  }

  /** Runs fn as the current request's user and university, under row-level security. */
  tx<T>(fn: (tx: Tx) => Promise<T>, timeoutMs?: number): Promise<T> {
    const c = ctx();
    return withContext(this.client, { userId: c.userId, universityId: c.universityId, platformOwner: c.platformOwner }, fn, timeoutMs);
  }

  provisionUser(subject: string, email: string, name: string | null) {
    return provisionUser(this.client, subject, email, name);
  }

  provisionGoogleUser(subject: string, email: string, name: string | null, authoritative: boolean) {
    return provisionGoogleUser(this.client, subject, email, name, authoritative);
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}

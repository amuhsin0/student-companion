import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { PrismaClient } from './generated/prisma/client';

export * from './generated/prisma/client';

export type Tx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'
>;

/** Who is asking. Empty strings mean "not set"; the database then returns no tenant rows. */
export interface DbContext {
  userId?: string;
  universityId?: string;
  platformOwner?: boolean;
}

/**
 * A pg connection that runs one query at a time. Inside a transaction every query goes to the
 * same connection, and Prisma sends the queries for an include's relations all at once. pg queues
 * them today but has deprecated that queue (it goes in pg 9), so they wait their turn here instead.
 */
class OneQueryAtATime extends pg.Client {
  #last: Promise<unknown> = Promise.resolve();

  override query(config: any, values?: any, callback?: any): any {
    // Callbacks and streams keep pg's own handling: Prisma uses neither on a shared connection.
    if (typeof values === 'function' || typeof callback === 'function' || typeof config?.submit === 'function') {
      return super.query(config, values, callback);
    }
    const result = this.#last.then(() => super.query(config, values));
    this.#last = result.catch(() => {});
    return result;
  }
}

/**
 * pg 8 treats sslmode=prefer, require and verify-ca as verify-full: it checks the server's certificate and its name.
 * pg 9 will give them libpq's weaker meaning (require then encrypts without checking who answers), so they are
 * named verify-full here to keep today's check. Hosted addresses, Neon's included, say require. Only the API's
 * connection changes: migrations go through Prisma's own engine and keep the address as given.
 */
export function strictSsl(connectionString: string): string {
  if (/[?&]uselibpqcompat=true(&|$)/.test(connectionString)) return connectionString;
  return connectionString.replace(/([?&]sslmode=)(prefer|require|verify-ca)(?=&|#|$)/, '$1verify-full');
}

export function createClient(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: strictSsl(connectionString), Client: OneQueryAtATime }) });
}

/**
 * Runs fn in one transaction with the request's identity set for row-level security.
 * set_config(..., true) lasts only until the transaction ends, so a pooled connection
 * never carries one request's university into the next.
 */
export async function withContext<T>(
  client: PrismaClient,
  ctx: DbContext,
  fn: (tx: Tx) => Promise<T>,
  /** How long it may take, for the few that do a lot at once (Prisma's own limit is 5 seconds). */
  timeoutMs?: number,
): Promise<T> {
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT
      set_config('app.user_id', ${ctx.userId ?? ''}, true),
      set_config('app.university_id', ${ctx.universityId ?? ''}, true),
      set_config('app.platform_owner', ${ctx.platformOwner ? 'on' : ''}, true)`;
    return fn(tx);
  }, timeoutMs ? { timeout: timeoutMs } : undefined);
}

/**
 * Finds or creates the user for a sign-in. Runs through a narrow SECURITY DEFINER
 * function because, before this, the API does not yet know who the user is.
 */
export async function provisionUser(
  client: PrismaClient,
  subject: string,
  email: string,
  displayName: string | null,
): Promise<string> {
  const rows = await client.$queryRaw<{ id: string }[]>`
    SELECT app_provision_user(${subject}, ${email.toLowerCase()}, ${displayName}) AS id`;
  return rows[0].id;
}

/**
 * Sign-in with Google: finds the user by their Google account, links it to an existing user
 * with the same email when Google is authoritative for the address, or creates the user with a
 * personal space. Throws a database error with code 42501 (not authoritative) or 23505 (the
 * email is linked to another Google account).
 */
export async function provisionGoogleUser(
  client: PrismaClient,
  subject: string,
  email: string,
  displayName: string | null,
  authoritative: boolean,
): Promise<{ userId: string; created: boolean }> {
  const rows = await client.$queryRaw<{ user_id: string; created: boolean }[]>`
    SELECT * FROM app_provision_google_user(${subject}, ${email.toLowerCase()}, ${displayName}, ${authoritative})`;
  return { userId: rows[0]!.user_id, created: rows[0]!.created };
}

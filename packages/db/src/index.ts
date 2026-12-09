import { PrismaPg } from '@prisma/adapter-pg';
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

export function createClient(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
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
): Promise<T> {
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT
      set_config('app.user_id', ${ctx.userId ?? ''}, true),
      set_config('app.university_id', ${ctx.universityId ?? ''}, true),
      set_config('app.platform_owner', ${ctx.platformOwner ? 'on' : ''}, true)`;
    return fn(tx);
  });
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

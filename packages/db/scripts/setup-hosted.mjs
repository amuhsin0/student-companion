// One-time setup of a hosted PostgreSQL (Neon, or any host that gives you a user with CREATEROLE and CREATEDB).
//
//   ADMIN_DATABASE_URL='postgresql://neondb_owner:...@ep-....neon.tech/neondb?sslmode=require' npm run setup:hosted -w @sc/db
//
// It makes, as the app expects (see infra/docker/postgres-init.sql and test/global-setup.ts):
//   companion_owner  owns the tables and runs migrations. No BYPASSRLS, so row-level security binds even it.
//   companion        the database, owned by companion_owner.
//   companion_api    what the API signs in as: only a member of app_rls, so every query it makes is filtered by RLS.
// Then it runs the migrations and prints MIGRATE_DATABASE_URL and DATABASE_URL for the API's host.
// Running it again keeps the data and gives both users new passwords (update the API's settings afterwards).
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const admin = process.env.ADMIN_DATABASE_URL;
if (!admin) {
  console.error('Set ADMIN_DATABASE_URL to the connection string your database host gave you.');
  process.exit(1);
}

const password = () => randomBytes(24).toString('base64url');
const ident = (s) => '"' + s.replace(/"/g, '""') + '"';
const literal = (s) => "'" + s.replace(/'/g, "''") + "'";

/** The admin URL with another user, password and database. Migrations use the direct (non-pooled) host. */
function urlFor(user, pass, { direct = false } = {}) {
  const u = new URL(admin);
  u.username = user;
  u.password = pass;
  u.pathname = '/companion';
  u.searchParams.delete('channel_binding');
  if (!u.searchParams.has('sslmode') && !/localhost|127\.0\.0\.1/.test(u.hostname)) u.searchParams.set('sslmode', 'require');
  if (direct) u.hostname = u.hostname.replace('-pooler.', '.');
  return u.toString();
}

async function connect(url) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

const ownerPass = password();
const apiPass = password();

const a = await connect(admin);
const me = (await a.query('SELECT current_user AS u')).rows[0].u;
const hasOwner = (await a.query("SELECT 1 FROM pg_roles WHERE rolname = 'companion_owner'")).rowCount > 0;
if (hasOwner) {
  await a.query(`ALTER ROLE companion_owner WITH LOGIN PASSWORD ${literal(ownerPass)}`);
} else {
  await a.query(`CREATE ROLE companion_owner LOGIN CREATEROLE PASSWORD ${literal(ownerPass)}`);
  await a.query(`GRANT companion_owner TO ${ident(me)}`);
}
const bypass = (await a.query("SELECT rolbypassrls FROM pg_roles WHERE rolname = 'companion_owner'")).rows[0].rolbypassrls;
if (bypass) {
  console.error('companion_owner can bypass row-level security. Remove that (ALTER ROLE companion_owner NOBYPASSRLS) and run again.');
  process.exit(1);
}
if ((await a.query("SELECT 1 FROM pg_database WHERE datname = 'companion'")).rowCount === 0) {
  await a.query('CREATE DATABASE companion OWNER companion_owner');
}
await a.end();

const migrateUrl = urlFor('companion_owner', ownerPass, { direct: true });

// The migrations use uuidv7(), built into PostgreSQL 18. On older servers, add the same function.
{
  const c = await connect(migrateUrl);
  const version = Number((await c.query('SHOW server_version_num')).rows[0].server_version_num);
  const has = (await c.query("SELECT 1 FROM pg_proc WHERE proname = 'uuidv7' AND pronargs = 0")).rowCount > 0;
  if (version < 170000) {
    console.error(`This database runs PostgreSQL ${Math.floor(version / 10000)}. The app needs 17 or newer (18 is best).`);
    process.exit(1);
  }
  if (!has) {
    await c.query(`CREATE FUNCTION public.uuidv7() RETURNS uuid LANGUAGE sql VOLATILE AS $$
      SELECT encode(set_bit(set_bit(overlay(uuid_send(gen_random_uuid())
        PLACING substring(int8send((extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3) FROM 1 FOR 6),
        52, 1), 53, 1), 'hex')::uuid $$`);
    await c.query('GRANT EXECUTE ON FUNCTION public.uuidv7() TO PUBLIC');
    console.log(`PostgreSQL ${Math.floor(version / 10000)}: added uuidv7().`);
  }
  await c.end();
}

const here = dirname(fileURLToPath(import.meta.url));
const migrate = spawnSync('npx prisma migrate deploy', {
  cwd: resolve(here, '..'),
  env: { ...process.env, MIGRATE_DATABASE_URL: migrateUrl },
  stdio: 'inherit',
  shell: true,
});
if (migrate.status !== 0) process.exit(migrate.status ?? 1);

const o = await connect(migrateUrl);
const hasApi = (await o.query("SELECT 1 FROM pg_roles WHERE rolname = 'companion_api'")).rowCount > 0;
await o.query(hasApi
  ? `ALTER ROLE companion_api WITH LOGIN PASSWORD ${literal(apiPass)}`
  : `CREATE ROLE companion_api LOGIN PASSWORD ${literal(apiPass)} IN ROLE app_rls`);
await o.end();

console.log(`
Done. Put these two in the API's environment settings (they are secrets: don't share or commit them):

MIGRATE_DATABASE_URL=${migrateUrl}
DATABASE_URL=${urlFor('companion_api', apiPass)}
`);

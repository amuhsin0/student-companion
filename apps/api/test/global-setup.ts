// Starts a throwaway PostgreSQL 18, applies the real migrations as a non-superuser owner,
// creates the API's login role (a member of app_rls only) and seeds two universities.
import EmbeddedPostgres from 'embedded-postgres';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { SEED } from './seed.js';

declare module 'vitest' {
  export interface ProvidedContext {
    apiUrl: string;
    superUrl: string;
  }
}

const dir = path.join(os.tmpdir(), `sc-pg-test-${process.pid}`);
const platformDir = `@embedded-postgres/${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`;
const pgCtl = path.resolve(import.meta.dirname, '../../../node_modules', platformDir, 'native/bin', process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl');

/** A port nothing is using right now, so a leftover server from an earlier run can never get in the way. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer().once('error', reject);
    srv.listen(0, () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

export default async function setup(project: TestProject) {
  const PORT = await freePort();
  rmSync(dir, { recursive: true, force: true });
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    user: 'postgres',
    password: 'postgres',
    port: PORT,
    persistent: true, // we remove the folder ourselves, tolerating Windows file locks
    // UTF-8 whatever the machine's locale: on Windows initdb would otherwise pick a code page
    // such as WIN1252, which rejects text like π or Arabic.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
  });
  await server.initialise();
  await server.start();

  const superUrl = `postgresql://postgres:postgres@localhost:${PORT}/companion_test`;
  const admin = new pg.Client({ connectionString: `postgresql://postgres:postgres@localhost:${PORT}/postgres` });
  await admin.connect();
  await admin.query(`CREATE ROLE companion_owner LOGIN PASSWORD 'owner' CREATEROLE`);
  await admin.query(`CREATE DATABASE companion_test OWNER companion_owner`);
  // As it is online. Otherwise it takes this machine's zone, and Prisma reads and writes times without theirs.
  await admin.query(`ALTER DATABASE companion_test SET timezone TO 'UTC'`);
  await admin.end();

  const migrate = spawnSync('npx prisma migrate deploy', {
    cwd: path.resolve(import.meta.dirname, '../../../packages/db'),
    env: { ...process.env, MIGRATE_DATABASE_URL: `postgresql://companion_owner:owner@localhost:${PORT}/companion_test` },
    shell: true,
    encoding: 'utf8',
  });
  if (migrate.status !== 0) {
    await server.stop();
    throw new Error('Migrations failed:\n' + migrate.stdout + migrate.stderr);
  }

  const su = new pg.Client({ connectionString: superUrl });
  await su.connect();
  await su.query(`CREATE ROLE companion_api LOGIN PASSWORD 'api' IN ROLE app_rls`);
  await su.query(SEED.sql);
  await su.end();

  project.provide('apiUrl', `postgresql://companion_api:api@localhost:${PORT}/companion_test`);
  project.provide('superUrl', superUrl);

  return async () => {
    // pg_ctl's fast shutdown also ends Postgres 18's I/O workers, which a plain signal can orphan on Windows.
    const stop = spawnSync(pgCtl, ['stop', '-D', dir, '-m', 'fast', '-w'], { encoding: 'utf8' });
    if (stop.status !== 0) await server.stop().catch(() => {});
    // Postgres can hold its files for a moment after stopping; a leftover temp folder is harmless.
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  };
}

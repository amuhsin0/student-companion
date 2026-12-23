import { ForbiddenException, HttpException, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import type { Tx } from '@sc/db';
import { randomUUID } from 'node:crypto';
import { DbService } from '../common/db.service.js';
import { CONFIG, type Config } from '../config.js';
import { Bucket, sha256 } from './bucket.js';

const MB = 1024 * 1024;
const EVERY_MS = 10 * 60_000;
/** Moving and cleaning up stop after this long and go on at the next tick: the service that calls /cron/tick waits 30 seconds at most. */
const TICK_MS = 12_000;

/** Where a file's bytes are: in the row itself, or in file storage under objectKey. */
export interface Kept {
  bytes: Uint8Array<ArrayBuffer> | null;
  objectKey: string | null;
}

/**
 * Where the bytes of photos, recordings and course materials are kept: file storage (a private bucket) when it is set up,
 * otherwise the database. The database always holds the list, so who may open a file is decided there (row-level security)
 * before anything is read here. If file storage does not answer, new files go into the database and are moved over later.
 */
@Injectable()
export class FileStore implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Files');
  private readonly bucket: Bucket | null;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: DbService,
  ) {
    this.bucket = Bucket.from(config);
  }

  get on() {
    return !!this.bucket;
  }

  onModuleInit() {
    const { AWS_ENDPOINT_URL_S3: url, AWS_ACCESS_KEY_ID: id, AWS_SECRET_ACCESS_KEY: secret } = this.config;
    if (!this.bucket) {
      this.log.warn(url ? `File storage is not complete (missing: ${[!id && 'AWS_ACCESS_KEY_ID', !secret && 'AWS_SECRET_ACCESS_KEY'].filter(Boolean).join(', ')}): files are kept in the database` : 'File storage is not set up: files are kept in the database');
    }
    if (!this.bucket || this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick().catch((e) => this.log.warn(String(e))), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Puts bytes away and says what to write in the row. Call saved() in the transaction that writes it. */
  async keep(bytes: Uint8Array): Promise<Kept> {
    const here: Kept = { bytes: new Uint8Array(bytes), objectKey: null };
    if (!this.bucket) return here;
    const key = `files/${randomUUID()}`;
    try {
      // Noted first: if anything after this fails, the object is found again and deleted.
      await this.db.client.$queryRaw`SELECT app_object_reserve(${key}, ${bytes.length}::int)::text`;
      await this.bucket.put(key, bytes);
      return { bytes: null, objectKey: key };
    } catch (e) {
      this.log.warn(`File storage did not take a file, so it stays in the database for now: ${message(e)}`);
      return here;
    }
  }

  async saved(tx: Tx, kept: Kept) {
    if (!kept.objectKey) return;
    const [r] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT app_object_keep(${kept.objectKey}) AS ok`;
    if (!r?.ok) throw new Error('The stored file is gone');
  }

  /** The bytes of a row the caller may see (or length of them from start). */
  async read(kept: Kept, range?: { start: number; length: number }): Promise<Buffer> {
    if (kept.bytes) {
      const all = Buffer.from(kept.bytes);
      return range ? all.subarray(range.start, range.start + range.length) : all;
    }
    try {
      if (!this.bucket) throw new Error('file storage is not set up');
      return await this.bucket.get(kept.objectKey!, range);
    } catch (e) {
      this.log.error(`A file could not be read: ${message(e)}`);
      throw new ServiceUnavailableException('This file cannot be opened right now. Try again in a few minutes.');
    }
  }

  /**
   * Counts a download against the month, and refuses it once the month's limit is reached. The database host stops the
   * whole app when its own monthly limit is used up, so files stop a little before that and everything else goes on.
   */
  async countDownload(tx: Tx, size: number) {
    const [r] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT app_download_count(${size}::bigint, ${this.config.STORAGE_DOWNLOADS_MB * MB}::bigint) AS ok`;
    if (!r?.ok) {
      throw new ForbiddenException({ code: 'downloads_paused', message: 'Opening files is paused until next month, because this month’s download limit is used up. Everything is safe, and the rest of the app works.' });
    }
  }

  /** Whether a file of this size still fits, for everyone together. */
  async hasRoom(tx: Tx, size: number) {
    const [db] = await tx.$queryRaw<{ size: bigint }[]>`SELECT pg_database_size(current_database()) AS size`;
    // With file storage too: the database takes files while the storage does not answer, so it must not be full already.
    if (Number(db!.size) + (this.bucket ? 0 : size) > this.config.STORAGE_TOTAL_MB * MB) return false;
    if (!this.bucket) return true;
    const [bucket] = await tx.$queryRaw<{ size: bigint }[]>`SELECT app_object_total() AS size`;
    return Number(bucket!.size) + size <= this.config.STORAGE_FILES_TOTAL_MB * MB;
  }

  /**
   * Keeps one piece of a nightly copy of the database (POST /cron/backup), to be deleted after BACKUP_KEEP_DAYS by sweep().
   * dumped is how many bytes the copy read from the database: that counts against the month's downloads too, since the host's
   * monthly limit covers everything read from it.
   */
  async keepBackup(name: string, n: number, parts: number, bytes: Uint8Array, dumped?: number) {
    if (!this.bucket) throw new ServiceUnavailableException('File storage is not set up');
    const key = `backups/${name}/${String(n).padStart(2, '0')}-of-${String(parts).padStart(2, '0')}`;
    const [total] = await this.db.client.$queryRaw<{ size: bigint }[]>`SELECT app_object_total() AS size`;
    if (Number(total!.size) + bytes.length > this.config.STORAGE_FILES_TOTAL_MB * MB) {
      throw new HttpException('File storage is full, so the backup was not kept', 507);
    }
    await this.db.client.$queryRaw`SELECT app_backup_keep(${key}, ${bytes.length}::int, ${this.config.BACKUP_KEEP_DAYS}::int)::text`;
    await this.bucket.put(key, bytes);
    if (dumped) await this.db.client.$queryRaw`SELECT app_download_count(${dumped}::bigint, ${Number.MAX_SAFE_INTEGER}::bigint)::text`;
    return { key };
  }

  /** Deletes the objects of files that are gone, and moves files still in the database over. Called by the timer or /cron/tick. */
  async tick(): Promise<{ filesMoved: number; filesCleared: number }> {
    const done = { filesMoved: 0, filesCleared: 0 };
    if (!this.bucket || this.running) return done;
    this.running = true;
    try {
      const until = Date.now() + TICK_MS;
      done.filesCleared = await this.sweep(until);
      while (Date.now() < until && (await this.moveOne())) done.filesMoved++;
    } catch (e) {
      // Tried again next time. The reminders and emails that share this tick are not held up by it.
      this.log.warn(`File storage: ${message(e)}`);
    } finally {
      this.running = false;
    }
    return done;
  }

  /** Deletes objects nothing uses any more. */
  async sweep(until = Date.now() + TICK_MS): Promise<number> {
    const bucket = this.bucket;
    if (!bucket) return 0;
    let cleared = 0;
    while (Date.now() < until) {
      const rows = await this.db.client.$queryRaw<{ key: string }[]>`SELECT key FROM app_object_claim(50::int)`;
      const results = await Promise.allSettled(rows.map((r) => bucket.remove(r.key)));
      const gone = rows.filter((_, i) => results[i]!.status === 'fulfilled').map((r) => r.key);
      if (gone.length) await this.db.client.$queryRaw`SELECT app_object_gone(${gone}::text[])::text`;
      cleared += gone.length;
      const failed = results.find((r) => r.status === 'rejected');
      if (failed) this.log.warn(`An object could not be deleted, and will be tried again: ${message(failed.reason)}`);
      if (rows.length < 50) break;
    }
    return cleared;
  }

  /** Moves one file from the database into file storage. The database's copy goes only once the object has been read back and is the same. */
  private async moveOne(): Promise<boolean> {
    const [f] = await this.db.client.$queryRaw<{ place: string; id: string; n: number; bytes: Uint8Array }[]>`SELECT place, id, n, bytes FROM app_move_next()`;
    if (!f) return false;
    const kept = await this.keep(f.bytes);
    if (!kept.objectKey) return false;
    const back = sha256(await this.bucket!.get(kept.objectKey));
    const [r] = await this.db.client.$queryRaw<{ ok: boolean }[]>`SELECT app_move_done(${f.place}, ${f.id}::uuid, ${f.n}::int, ${kept.objectKey}, ${back}) AS ok`;
    if (!r?.ok) this.log.warn('A file changed or was deleted while it was being moved');
    return !!r?.ok;
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message.split('\n').at(-1) : String(e));

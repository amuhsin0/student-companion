import { AwsClient } from 'aws4fetch';
import { createHash } from 'node:crypto';
import type { Config } from '../config.js';

const TIMEOUT_MS = 30_000;

/** File storage said no. Its status, for the log; never the key or what was sent. */
export class BucketError extends Error {
  constructor(what: string, readonly status: number, code: string) {
    super(`${what}: ${status}${code ? ` ${code}` : ''}`);
  }
}

/** A private S3 bucket (Neon Object Storage): put, get and delete, nothing else. */
export class Bucket {
  private constructor(
    private readonly aws: AwsClient,
    private readonly base: string,
  ) {}

  /** Null unless the endpoint and both keys are set. */
  static from(c: Config): Bucket | null {
    if (!c.AWS_ENDPOINT_URL_S3 || !c.AWS_ACCESS_KEY_ID || !c.AWS_SECRET_ACCESS_KEY) return null;
    const url = new URL(c.AWS_ENDPOINT_URL_S3);
    // Neon's addresses say where they are (…storage.c-9.eu-central-1.aws.neon.tech). AWS_REGION is not trusted: hosts set it to their own.
    const region = /\b([a-z]{2}(?:-[a-z]+)+-\d)\b/.exec(url.hostname.replace(/^br-[^.]+\./, ''))?.[1] ?? 'us-east-1';
    const aws = new AwsClient({ accessKeyId: c.AWS_ACCESS_KEY_ID, secretAccessKey: c.AWS_SECRET_ACCESS_KEY, service: 's3', region, retries: 3 });
    return new Bucket(aws, `${url.origin}/${c.FILES_BUCKET}`);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    // With its checksum in the signature, the storage refuses bytes that were damaged on the way.
    const r = await this.send('put', key, { method: 'PUT', body: bytes as Uint8Array<ArrayBuffer>, headers: { 'x-amz-content-sha256': sha256(bytes), 'content-type': 'application/octet-stream' } });
    await r.arrayBuffer();
  }

  /** The whole object, or length bytes of it from start. */
  async get(key: string, range?: { start: number; length: number }): Promise<Buffer> {
    const r = await this.send('get', key, range ? { headers: { range: `bytes=${range.start}-${range.start + range.length - 1}` } } : {});
    return Buffer.from(await r.arrayBuffer());
  }

  /** Deleting what is not there is fine. */
  async remove(key: string): Promise<void> {
    const r = await this.send('delete', key, { method: 'DELETE' }, [404]);
    await r.arrayBuffer();
  }

  private async send(what: string, key: string, init: RequestInit, fine: number[] = []) {
    const r = await this.aws.fetch(`${this.base}/${key}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (r.ok || fine.includes(r.status)) return r;
    const body = await r.text().catch(() => '');
    throw new BucketError(what, r.status, /<Code>([A-Za-z]+)<\/Code>/.exec(body)?.[1] ?? '');
  }
}

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

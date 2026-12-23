import { createHash, createHmac } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const hmac = (key: Buffer | string, s: string) => createHmac('sha256', key).update(s).digest();

/**
 * A private S3 bucket in memory. It checks signatures (SigV4) the way the real one does, so a request that is signed wrongly
 * fails here too. "down" makes it refuse everything; "damage" makes it give back something other than what was put in.
 */
export async function fakeBucket() {
  const KEY = { id: 'nak_test_1', secret: 'nsk_test_secret' };
  const objects = new Map<string, Buffer>();
  const state = { down: false, damage: false, ranges: [] as string[] };

  const signed = (req: http.IncomingMessage, body: Buffer) => {
    const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, ?SignedHeaders=([^,]+), ?Signature=([0-9a-f]+)$/.exec(req.headers.authorization ?? '');
    if (!m || m[1] !== KEY.id) return false;
    const [, , day, region, names, signature] = m as unknown as string[];
    const payload = String(req.headers['x-amz-content-sha256']);
    if (body.length && payload !== 'UNSIGNED-PAYLOAD' && payload !== sha(body)) return false;
    const canonical = [req.method, req.url!.split('?')[0], '', ...names!.split(';').map((n) => `${n}:${String(req.headers[n]).trim()}`), '', names, payload].join('\n');
    const toSign = ['AWS4-HMAC-SHA256', req.headers['x-amz-date'], `${day}/${region}/s3/aws4_request`, sha(canonical)].join('\n');
    const key = ['s3', 'aws4_request'].reduce((k, s) => hmac(k, s), hmac(hmac(`AWS4${KEY.secret}`, day!), region!));
    return hmac(key, toSign).toString('hex') === signature;
  };

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (d: Buffer) => chunks.push(d));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const no = (status: number, code: string) => res.writeHead(status, { 'content-type': 'application/xml' }).end(`<Error><Code>${code}</Code></Error>`);
      if (state.down) return no(402, 'QuotaExceeded');
      if (!signed(req, body)) return no(403, 'SignatureDoesNotMatch');
      const key = /^\/test-files\/(files\/[0-9a-f-]{36}|backups\/[0-9-]{15}\/[0-9]{2}-of-[0-9]{2})$/.exec(req.url!)?.[1];
      if (!key) return no(404, 'NoSuchBucket');
      if (req.method === 'PUT') {
        objects.set(key, body);
        return res.writeHead(200).end();
      }
      if (req.method === 'DELETE') {
        objects.delete(key);
        return res.writeHead(204).end();
      }
      const all = objects.get(key);
      if (!all) return no(404, 'NoSuchKey');
      const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
      if (range) state.ranges.push(req.headers.range!);
      const out = Buffer.from(range ? all.subarray(Number(range[1]), Number(range[2]) + 1) : all);
      if (state.damage) out[0] = out[0]! ^ 1;
      return res.writeHead(range ? 206 : 200, { 'content-length': out.length }).end(out);
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    objects,
    state,
    env: { AWS_ENDPOINT_URL_S3: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, AWS_ACCESS_KEY_ID: KEY.id, AWS_SECRET_ACCESS_KEY: KEY.secret, FILES_BUCKET: 'test-files' },
    close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }),
  };
}

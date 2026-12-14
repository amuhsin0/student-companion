// The API as one Vercel Function (see apps/api/vercel.json and apps/api/api/index.mjs), instead of a long-running server.
// The Nest app is made once per function instance and reused for every request it serves.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { waitUntil } from '@vercel/functions';
import { loadConfig } from './config.js';
import { createApp } from './create-app.js';
import { PushService } from './push/push.service.js';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let ready: Promise<{ handle: Handler; push: PushService }> | null = null;
let lastPush = 0;

function start() {
  ready ??= (async () => {
    const app = await createApp(loadConfig());
    await app.init();
    return { handle: app.getHttpAdapter().getInstance() as Handler, push: app.get(PushService) };
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  let app: Awaited<ReturnType<typeof start>>;
  try {
    app = await start();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ statusCode: 500, message: 'The API could not start. See the function logs.' }));
    return;
  }
  // Without a server that runs all the time, new notifications are pushed right after the request that wrote them
  // (at most every few seconds per instance), and by the scheduled /cron/tick.
  res.once('finish', () => {
    if (Date.now() - lastPush < 3_000) return;
    lastPush = Date.now();
    waitUntil(app.push.tick().catch(() => 0));
  });
  app.handle(req, res);
}

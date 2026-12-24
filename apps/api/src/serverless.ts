// The API as one Vercel Function (see apps/api/vercel.json and apps/api/api/index.mjs), instead of a long-running server.
// The Nest app is made once per function instance and reused for every request it serves.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { waitUntil } from '@vercel/functions';
import { loadConfig } from './config.js';
import { createApp } from './create-app.js';
import { BackgroundService } from './notifications/background.service.js';
import { WakeService } from './notifications/wake.service.js';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let ready: Promise<{ handle: Handler; background: BackgroundService; wake: WakeService }> | null = null;
/** Times between runs of the background work, which one instance does no more often than this. */
const EVERY_MS = 3_000;
let last = 0;
let waiting = false;

function start() {
  ready ??= (async () => {
    const app = await createApp(loadConfig());
    await app.init();
    return { handle: app.getHttpAdapter().getInstance() as Handler, background: app.get(BackgroundService), wake: app.get(WakeService) };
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
  // Without a server that runs all the time, reminders are worked out again and notifications pushed right after the request
  // that changed something, and when the API wakes itself for the next one (wake() below). A request soon after another
  // waits its turn, so the last change is never left out.
  res.once('finish', () => {
    if (waiting) return;
    waiting = true;
    const wait = Math.max(0, last + EVERY_MS - Date.now());
    waitUntil(
      new Promise((go) => setTimeout(go, wait)).then(() => {
        waiting = false;
        last = Date.now();
        return app.background.tick();
      }),
    );
  });
  app.handle(req, res);
}

/** The API's call to itself, booked for this time (see WakeService). It throws when something failed, so that the queue calls again. */
export async function wake(at?: string) {
  const { background, wake } = await start();
  if (!(await wake.isCurrent())) return;
  // Not before the time it was booked for, should this machine's clock be a little behind: the next call would not be booked then.
  const ran = await background.tick(new Date(Math.max(Date.now(), Date.parse(at ?? '') || 0)));
  if (ran.failed) throw new Error('Some of the background work failed');
}

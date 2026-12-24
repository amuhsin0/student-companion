// Vercel Function: the calls the API books with itself for when the next reminder is due (see ../src/notifications/wake.service.ts).
// Only the queue can reach it (see experimentalTriggers in ../vercel.json). If it fails, the queue calls again half a minute later.
import { Queue } from '@vercel/queue';
import { wake } from '../dist/serverless.js';

export const POST = new Queue().handleCallback((message) => wake(message?.at), { retry: () => ({ afterSeconds: 30 }) });

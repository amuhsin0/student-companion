// Vercel Function: the calls the API books with itself for when the next reminder is due (see ../src/notifications/wake.service.ts).
// Only the queue can reach it (see experimentalTriggers in ../vercel.json). If it fails, the queue calls again.
import { handleCallback } from '@vercel/queue';
import { wake } from '../dist/serverless.js';

export const POST = handleCallback((message) => wake(message?.at));

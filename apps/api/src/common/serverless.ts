// True on Vercel (and other request-driven hosts), where the process is paused between requests. A setInterval there can
// fire, take work (say, mark today's email as sent) and then freeze before finishing it. The daily email therefore runs
// only inside POST /cron/tick on those hosts, which waits for it to finish before answering.
export const SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

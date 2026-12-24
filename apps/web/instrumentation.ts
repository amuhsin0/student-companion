import type { Instrumentation } from 'next';

/**
 * Next.js calls this when a page fails on the website's own server, where the browser is told only a number. It goes to the
 * API with the crash reports from people's screens (lib/report.ts). On the live site only: API_ORIGIN is unset locally.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  const api = process.env.API_ORIGIN?.replace(/\/+$/, '');
  if (!api) return;
  const e = error as Error;
  await fetch(`${api}/problems`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-proxy-secret': process.env.PROXY_SECRET ?? '' },
    body: JSON.stringify({ name: `Page ${String(e?.name ?? 'Error')}`.slice(0, 200), message: String(e?.message ?? e).slice(0, 4000), stack: e?.stack?.slice(0, 20_000), path: context.routePath.slice(0, 500) }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});
};

import { NextResponse, type NextRequest } from 'next/server';

/**
 * Online, /api/* is passed through to the API (rewrites in next.config.ts). This adds a shared secret to those requests,
 * so the API can refuse anyone who calls its own address directly and fakes their IP address to get round rate limits.
 * PROXY_SECRET is set on both Vercel and Render, never in the browser. Anything a browser sends in that header is replaced.
 */
export function proxy(request: NextRequest) {
  const secret = process.env.PROXY_SECRET;
  if (!secret) return NextResponse.next();
  const headers = new Headers(request.headers);
  headers.set('x-proxy-secret', secret);
  // The visitor's address as Vercel saw it (Vercel sets these itself and ignores what a browser sends), for the API's rate limits.
  const visitor = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (visitor) headers.set('x-client-ip', visitor);
  else headers.delete('x-client-ip');
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: '/api/:path*' };

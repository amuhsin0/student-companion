import type { NextConfig } from 'next';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
/**
 * Online, the browser talks only to this site: NEXT_PUBLIC_API_URL is "/api" and API_ORIGIN is where the API runs
 * (for example https://student-companion-api.onrender.com). Requests to /api/* are passed through to it, so the
 * sign-in cookie belongs to this site.
 */
const apiOrigin = process.env.API_ORIGIN?.replace(/\/+$/, '');

const config: NextConfig = {
  poweredByHeader: false,
  // proxy.ts runs on /api/*, and Next.js buffers those request bodies; uploads can be 15 MB.
  experimental: {
    proxyClientMaxBodySize: '16mb',
    // The screens hold no data of their own (the browser asks the API for it), so one that was fetched stays good for as long as
    // the app is open: changing screens then never waits for the internet. Changing the language loads everything again.
    staleTimes: { dynamic: 86_400, static: 86_400 },
  },
  async rewrites() {
    return apiOrigin ? [{ source: '/api/:path*', destination: `${apiOrigin}/:path*` }] : [];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              api.startsWith('http') ? `connect-src 'self' ${api}` : "connect-src 'self'",
              "img-src 'self' data: blob:",
              // Recordings are played from blobs, and iPhone photos (HEIC) are opened in a worker made from one.
              "media-src 'self' blob:",
              "worker-src 'self' blob:",
              "style-src 'self' 'unsafe-inline'",
              "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''),
              "font-src 'self'",
              "frame-ancestors 'none'",
            ].join('; '),
          },
        ],
      },
    ];
  },
};

export default config;

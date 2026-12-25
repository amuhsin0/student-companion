import { z } from 'zod';

const flag = z
  .enum(['true', 'false', ''])
  .optional()
  .transform((v) => v === 'true');

const Env = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().min(1),
    API_PORT: z.coerce.number().int().default(4000),
    /**
     * Where browsers reach this API; Google sends people back to API_PUBLIC_URL/auth/google/callback.
     * It may have a path, such as https://app.example.com/api when the web app passes /api/* through to this API;
     * cookie paths and the Google return address then include it.
     */
    API_PUBLIC_URL: z.url().default('http://localhost:4000'),
    /** In production, how many proxies stand in front of the API (each adds itself to X-Forwarded-For). 2 behind Vercel + Render. */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
    /**
     * Online, a long random secret shared with the website (set on Vercel and Render). The website adds it to every request it
     * passes through; the API then refuses requests without it, except /health. Unset locally.
     */
    PROXY_SECRET: z.string().min(32).optional(),
    /** The web app's origin(s), comma separated. Sign-in returns there; refresh and logout only accept requests from there. */
    WEB_ORIGIN: z.string().default('http://localhost:3000'),
    AUTH_ISSUER: z.string().min(1),
    AUTH_AUDIENCE: z.string().min(1),
    /** Private ES256 key (a JWK as JSON) that signs access tokens. Make one with npm run gen:keys. */
    AUTH_SIGNING_KEY: z.string().min(1),
    /** 32 random bytes, base64. Seals the short-lived sign-in cookie. (The name is kept from the old university sign-in so existing .env files keep working.) */
    SSO_SECRET_KEY: z.string().min(1),
    /** Development only: POST /auth/dev/login signs anyone in by email. */
    AUTH_DEV_LOGIN: flag,
    /** Development and tests only: allow a sign-in provider on plain http (the mock Google in tests). */
    SSO_ALLOW_HTTP: flag,
    /** Redis for background jobs (BullMQ). Without it the hourly planner roll-forward is off; plans still roll forward when opened. */
    REDIS_URL: z.string().optional(),
    /** Request limits (see src/common/rate-limit.ts). Counted in Redis when REDIS_URL is set, otherwise in this process. "off" only for tests. */
    RATE_LIMIT: z.enum(['on', 'off']).default('on'),
    /** Sign-in with Google: an OAuth client (type "Web application") from Google Cloud. Without both, the button is hidden. */
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    /** Only changed by the tests, which use a mock provider. */
    GOOGLE_ISSUER: z.url().default('https://accounts.google.com'),
    /** The AI Tutor. Off hides it: its routes answer 404 and Gemini is never called. Conversations people had are kept. */
    TUTOR: flag,
    /**
     * File storage for photos, recordings and course materials: an S3 bucket, such as Neon Object Storage (the names are the
     * ones its console gives). Without all three, files are kept in the database.
     */
    AWS_ENDPOINT_URL_S3: z.preprocess((v) => (typeof v === 'string' && URL.canParse(v.trim()) ? v.trim() : undefined), z.string().optional()),
    AWS_ACCESS_KEY_ID: z.string().trim().optional(),
    AWS_SECRET_ACCESS_KEY: z.string().trim().optional(),
    FILES_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/).default('zanora-files'),
    /** Photos, recordings and (in a personal space) course materials one person can keep, in megabytes: one storage
     * for all of it, in all their spaces. 5120 with file storage, otherwise 150. */
    STORAGE_PER_PERSON_MB: z.coerce.number().int().min(1).optional(),
    /** New files are refused once the whole database is this big, in megabytes. Neon's free plan stops at 1024. */
    STORAGE_TOTAL_MB: z.coerce.number().int().min(1).default(850),
    /** New files are refused once file storage holds this much, in megabytes. Neon's free plan includes 5 GB. */
    STORAGE_FILES_TOTAL_MB: z.coerce.number().int().min(1).default(4700),
    /** Files stop opening once this much was downloaded in a month, in megabytes. Neon's free plan stops the whole database at 5 GB. */
    STORAGE_DOWNLOADS_MB: z.coerce.number().int().min(1).default(4000),
    /** How many days the nightly copies of the database (.github/workflows/backup.yml) are kept in file storage. */
    BACKUP_KEEP_DAYS: z.coerce.number().int().min(1).max(90).default(14),
    /** Google Gemini API key for the AI Tutor. Without it the tutor says it is not set up. Never sent to browsers. */
    GEMINI_API_KEY: z.string().optional(),
    /** The Gemini model for tutoring. Pinned rather than an alias such as gemini-flash-latest, whose newest model can be slow under load. */
    GEMINI_MODEL: z.string().default('gemini-3.5-flash'),
    /** Tried once when the main model is busy or slow. Empty turns the retry off. */
    GEMINI_FALLBACK_MODEL: z.string().default('gemini-3.5-flash-lite'),
    /** Push notifications to phones and browsers (Web Push). Make the pair with npm run gen:keys. Without both, push is off. */
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    /** Who push services may contact about this app: a mailto: or https: address. Defaults to the first WEB_ORIGIN. */
    PUSH_CONTACT: z.string().optional(),
    /**
     * The daily email (a summary of unread notifications), sent through an SMTP server. For Gmail: SMTP_USER is the Gmail
     * address and SMTP_PASS an app password from that Google account (Security › 2-Step Verification › App passwords).
     * Without both, no emails are sent and Settings does not offer them.
     */
    SMTP_HOST: z.string().default('smtp.gmail.com'),
    SMTP_PORT: z.coerce.number().int().default(465),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    /** Who the emails are from. Defaults to "ZANORA" <SMTP_USER>; Gmail only allows its own address or one of its verified aliases. */
    EMAIL_FROM: z.string().optional(),
    /** Who gets an email when something breaks (see src/alerts). Defaults to SMTP_USER. */
    ALERT_EMAIL: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined), z.email().optional()),
    /** On Vercel: the secret .github/workflows/tick.yml sends to POST /cron/tick every 15 minutes. Unset turns the route off. */
    CRON_SECRET: z.string().min(32).optional(),
  })
  .superRefine((env, ctx) => {
    const prod = env.NODE_ENV === 'production';
    if (prod && env.AUTH_DEV_LOGIN) ctx.addIssue({ code: 'custom', path: ['AUTH_DEV_LOGIN'], message: 'must be off in production' });
    if (prod && env.SSO_ALLOW_HTTP) ctx.addIssue({ code: 'custom', path: ['SSO_ALLOW_HTTP'], message: 'must be off in production' });
    if (!!env.VAPID_PUBLIC_KEY !== !!env.VAPID_PRIVATE_KEY) {
      ctx.addIssue({ code: 'custom', path: ['VAPID_PRIVATE_KEY'], message: 'set both VAPID keys, or neither' });
    }
    if (!!env.SMTP_USER !== !!env.SMTP_PASS) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_PASS'], message: 'set both SMTP_USER and SMTP_PASS, or neither' });
    }
    if (Buffer.from(env.SSO_SECRET_KEY, 'base64').length !== 32) {
      ctx.addIssue({ code: 'custom', path: ['SSO_SECRET_KEY'], message: 'must be 32 bytes, base64 encoded' });
    }
    try {
      const jwk = JSON.parse(env.AUTH_SIGNING_KEY);
      if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.d) throw new Error();
    } catch {
      ctx.addIssue({ code: 'custom', path: ['AUTH_SIGNING_KEY'], message: 'must be a private P-256 JWK (npm run gen:keys)' });
    }
  });

export type Config = z.infer<typeof Env>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(source);
  if (!parsed.success) {
    throw new Error('Invalid configuration:\n' + parsed.error.issues.map((i) => ` - ${i.path.join('.') || 'env'}: ${i.message}`).join('\n'));
  }
  return parsed.data;
}

/** A path as browsers see it: API_PUBLIC_URL's own path, if any, in front of the API's route. */
export const publicPath = (c: Config, path: string) => new URL(c.API_PUBLIC_URL).pathname.replace(/\/+$/, '') + path;
/** A full address as browsers see it. */
export const publicUrl = (c: Config, path: string) => new URL(publicPath(c, path), c.API_PUBLIC_URL).toString();

export const webOrigins = (c: Config) => c.WEB_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);

export const CONFIG = Symbol('CONFIG');

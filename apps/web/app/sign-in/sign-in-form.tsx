'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API_URL } from '@/lib/auth';

const ERRORS: Record<string, string> = {
  email_unverified: 'That Google account has no verified email address. Verify it with Google first.',
  sso_failed: 'Sign-in didn’t complete. Please try again.',
  sso_expired: 'Sign-in took too long. Please try again.',
  account_conflict: 'This email address is already linked to a different account. Sign in the way you did before.',
  use_university: 'This email address already belongs to an account that Google can’t confirm. Sign in with the Google account for that address.',
  rate_limited: 'Too many sign-in attempts from this network. Wait a few minutes, then try again.',
  google_off: 'Sign-in with Google isn’t set up on this server yet.',
  google_unreachable: 'Google couldn’t be reached. Please try again in a moment.',
};

const DEV_LOGIN = process.env.NEXT_PUBLIC_DEV_LOGIN === 'true';

export function SignInForm() {
  const params = useSearchParams();
  const error = params.get('error');
  const asked = params.get('returnTo') ?? '';
  // Only pages on this site, never "//other.site".
  const returnTo = asked.startsWith('/') && !asked.startsWith('//') && !asked.startsWith('/\\') ? asked : '/dashboard';
  const [devEmail, setDevEmail] = useState('');
  // Unknown until the API answers; the button shows meanwhile.
  const [google, setGoogle] = useState<boolean | null>(null);
  useEffect(() => {
    fetch(`${API_URL}/auth/providers`).then((r) => r.json()).then((p: { google?: boolean }) => setGoogle(!!p.google)).catch(() => {});
  }, []);

  return (
    <>
      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-error/30 bg-error/5 px-3 py-2 text-sm text-error">
          {ERRORS[error] ?? ERRORS.sso_failed}
        </p>
      )}
      {google === false ? (
        <p className="mt-6 rounded-lg border border-line bg-bg-subtle px-3 py-2 text-sm text-muted">{ERRORS.google_off}</p>
      ) : (
        <a
          href={`${API_URL}/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`}
          className="mt-6 flex w-full items-center justify-center gap-3 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-bg-subtle"
        >
          <GoogleMark />
          Continue with Google
        </a>
      )}

      {DEV_LOGIN && (
        <form
          className="mt-6 border-t border-dashed border-line pt-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await fetch(`${API_URL}/auth/dev/login`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ email: devEmail, mfa: true }),
            });
            if (r.ok) window.location.assign(returnTo);
          }}
        >
          <label htmlFor="dev" className="block text-xs font-medium text-warning">Development sign-in (never in production)</label>
          <input
            id="dev"
            type="email"
            value={devEmail}
            onChange={(e) => setDevEmail(e.target.value)}
            placeholder="you@example.edu"
            className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
          />
        </form>
      )}
    </>
  );
}

/** Google's four-colour G, as its sign-in branding asks. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

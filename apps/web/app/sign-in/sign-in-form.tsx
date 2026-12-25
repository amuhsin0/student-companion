'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { API_URL, knownSignedOut, refreshSession } from '@/lib/auth';
import { isOfflineError } from '@/lib/network';
import { savedUser } from '@/lib/offline-store';

/** How long to wait for the server's word before the app opens with what this device saved: it waits for the rest itself. */
const PATIENCE_MS = 6000;

/**
 * The way in with Google. Someone still signed in on this device does not sign in again, whatever link brought them here: they
 * go straight to where they were going, unless the server says they are signed out.
 */
export function SignInForm() {
  const { t } = useI18n();
  const router = useRouter();
  const ERRORS: Record<string, string> = t.signIn.errors;
  const params = useSearchParams();
  const error = params.get('error');
  const asked = params.get('returnTo') ?? '';
  // Only pages on this site, never "//other.site".
  const returnTo = asked.startsWith('/') && !asked.startsWith('//') && !asked.startsWith('/\\') ? asked : '/dashboard';
  // Unknown until the API answers; the button shows meanwhile.
  const [google, setGoogle] = useState<boolean | null>(null);
  const [out, setOut] = useState(!!error);
  useEffect(() => {
    if (error || knownSignedOut() || !savedUser()) return setOut(true);
    let live = true;
    const open = () => { if (live) router.replace(returnTo); };
    const slow = window.setTimeout(open, PATIENCE_MS);
    refreshSession().then((u) => {
      window.clearTimeout(slow);
      if (u) open();
      else if (live) setOut(true);
    }, (e) => {
      window.clearTimeout(slow);
      if (isOfflineError(e)) open();
      else if (live) setOut(true);
    });
    return () => {
      live = false;
      window.clearTimeout(slow);
    };
    // Once, as the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
      {!out && (
        <p role="status" className="if-in mt-8 rounded-xl border border-line bg-bg-subtle px-4 py-3.5 text-center text-md font-semibold text-ink">
          {t.account.opening}
          <span aria-hidden className="mt-3 block h-1.5 overflow-hidden rounded-full bg-line"><span className="splash-bar block h-full w-1/3 rounded-full bg-gradient-to-r from-blue-fill via-fill-2 to-gold" /></span>
        </p>
      )}
      <div className={out ? undefined : 'if-out'}>
      {google === false ? (
        <p className="mt-6 rounded-lg border border-line bg-bg-subtle px-3 py-2 text-sm text-muted">{ERRORS.google_off}</p>
      ) : (
        <a
          href={`${API_URL}/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`}
          className="welcome-shine mt-8 flex w-full items-center justify-center gap-3 rounded-xl border border-line bg-surface px-4 py-3.5 text-md font-semibold text-ink shadow-sm transition hover:-translate-y-px hover:border-blue/40 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
        >
          <GoogleMark />
          {t.signIn.google}
        </a>
      )}
      </div>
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

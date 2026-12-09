import Link from 'next/link';
import { Suspense } from 'react';
import { MIN_AGE } from '@/components/legal-page';
import { SignInForm } from './sign-in-form';

export const metadata = { title: 'Sign in' };

export default function SignIn() {
  return (
    <main className="grid min-h-dvh place-items-center bg-bg-subtle px-4">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-ink">Sign in</h1>
        <p className="mt-1 text-sm text-muted">With your Google (Gmail) account. Everything you save stays in your account for next time.</p>
        <Suspense>
          <SignInForm />
        </Suspense>
        <p className="mt-6 text-xs leading-relaxed text-muted">
          By continuing, you agree to the <Link href="/terms" className="underline hover:text-ink">terms of use</Link> and the{' '}
          <Link href="/privacy" className="underline hover:text-ink">privacy policy</Link>, and confirm you are {MIN_AGE} or older (or have a parent or guardian’s agreement where your country requires it).
        </p>
      </div>
    </main>
  );
}

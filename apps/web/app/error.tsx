'use client';

import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';
import { EmptyArt } from '@/components/ui';

/** If a screen breaks while drawing, this shows instead of a blank page, with a way to try again. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="grid min-h-[70dvh] place-items-center px-6 py-16 text-center">
      <div className="max-w-md">
        <EmptyArt className="mb-6" />
        <h1 className="text-2xl font-bold text-ink">Something went wrong on this screen</h1>
        <p className="mt-2 text-sm text-muted">Your work is saved. Try again, and if it keeps happening, reload the page.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={reset} className="btn-primary px-5 py-2.5"><RefreshCw size={16} aria-hidden /> Try again</button>
          <Link href="/dashboard" className="btn-ghost px-5 py-2.5 text-sm font-medium">Go to my dashboard</Link>
        </div>
      </div>
    </main>
  );
}

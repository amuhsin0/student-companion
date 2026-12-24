'use client';

import { RefreshCw } from '@/components/icons';
import Link from 'next/link';
import { useEffect } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { EmptyArt } from '@/components/ui';
import { reportProblem } from '@/lib/report';

/** If a screen breaks while drawing, this shows instead of a blank page, with a way to try again. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    console.error(error);
    if (process.env.NODE_ENV === 'production') reportProblem(error);
  }, [error]);
  return (
    <main className="grid min-h-[70dvh] place-items-center px-6 py-16 text-center">
      <div className="max-w-md">
        <EmptyArt className="mb-6" />
        <h1 className="text-2xl font-bold text-ink">{t.errorPage.title}</h1>
        <p className="mt-2 text-sm text-muted">{t.errorPage.body}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={reset} className="btn-primary px-5 py-2.5"><RefreshCw size={19} aria-hidden /> {t.common.tryAgain}</button>
          <Link href="/dashboard" className="btn-ghost px-5 py-2.5 text-sm font-medium">{t.common.goToDashboard}</Link>
        </div>
      </div>
    </main>
  );
}

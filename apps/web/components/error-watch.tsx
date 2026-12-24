'use client';

import { useEffect } from 'react';
import { reportProblem } from '@/lib/report';

/** Reports errors that nothing on the page dealt with. On the live site only, never during development. */
export function ErrorWatch() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    const onError = (e: ErrorEvent) => reportProblem(e.error ?? e.message);
    const onRejection = (e: PromiseRejectionEvent) => reportProblem(e.reason);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}

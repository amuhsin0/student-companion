'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { takePlace } from '@/lib/signed-in';

/** The way back into the app from a public page, for someone signed in here: to the screen they came from, or else the dashboard. */
export function OpenApp({ className, children }: { className?: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <Link
      href="/dashboard"
      className={`if-in ${className ?? ''}`}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        const at = takePlace();
        if (!at) return;
        e.preventDefault();
        // In place of this page: the phone's back button then does not come here again.
        router.replace(at);
      }}
    >
      {children}
    </Link>
  );
}

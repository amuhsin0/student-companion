import type { Metadata } from 'next';
import { titleFor } from '@/lib/i18n/server';
import { StopEmails } from './stop-emails';

export async function generateMetadata(): Promise<Metadata> {
  return { ...(await titleFor((t) => t.meta.unsubscribe)), robots: { index: false, follow: false } };
}

/** Opened from "Stop these emails" in the daily email. Works without signing in; nothing changes until they press the button. */
export default async function Unsubscribe({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
  return <StopEmails u={one(q.u)} t={one(q.t)} />;
}

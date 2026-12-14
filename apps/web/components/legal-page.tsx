import Link from 'next/link';

/** Who to write to about privacy and the terms. Set NEXT_PUBLIC_CONTACT_EMAIL where the website is built (Vercel). */
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null;
export const UPDATED = '9 December 2026';
export const MIN_AGE = 13;

export function Contact() {
  return CONTACT_EMAIL ? <a href={`mailto:${CONTACT_EMAIL}`} className="text-blue underline">{CONTACT_EMAIL}</a> : <strong>[contact email not set: NEXT_PUBLIC_CONTACT_EMAIL]</strong>;
}

/** The shared frame of the public pages: the home page, the privacy policy and the terms. */
export function PublicFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg-subtle">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2 font-semibold text-ink">
            <img src="/emblem.png" alt="" width={32} height={32} className="h-8 w-8 rounded-lg ring-1 ring-line" />
            ZANORA
          </Link>
          <Link href="/sign-in" className="text-sm font-medium text-blue hover:underline">Sign in</Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10">{children}</main>
      <footer className="mx-auto flex max-w-3xl flex-wrap gap-4 px-4 pb-10 text-sm text-muted">
        <Link href="/privacy" className="hover:text-ink hover:underline">Privacy policy</Link>
        <Link href="/terms" className="hover:text-ink hover:underline">Terms of use</Link>
      </footer>
    </div>
  );
}

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <PublicFrame>
      <article className="rounded-2xl border border-line bg-surface p-6 sm:p-10">
        <h1 className="text-2xl font-semibold text-ink">{title}</h1>
        <p className="mt-1 text-sm text-muted">Last updated {UPDATED}</p>
        <div className="legal mt-6 space-y-4 text-sm leading-relaxed text-ink [&_h2]:mt-8 [&_h2]:text-base [&_h2]:font-semibold [&_li]:mt-1 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">{children}</div>
      </article>
    </PublicFrame>
  );
}

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';

/** Who to write to about privacy and the terms. Set NEXT_PUBLIC_CONTACT_EMAIL where the website is built (Vercel). */
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null;
export const UPDATED = '9 December 2026';
export const MIN_AGE = 13;

export function Contact() {
  return CONTACT_EMAIL ? <a href={`mailto:${CONTACT_EMAIL}`} className="text-blue underline">{CONTACT_EMAIL}</a> : <strong>[contact email not set: NEXT_PUBLIC_CONTACT_EMAIL]</strong>;
}

/** The ZANORA mark and name. On dark backgrounds (the home page's hero) the name is white. */
export function SiteBrand({ dark = false }: { dark?: boolean }) {
  return (
    <Link href="/" className="group inline-flex items-center gap-2.5">
      <img src="/emblem.png" alt="" width={36} height={36} className={`size-9 rounded-xl shadow-sm transition-transform duration-300 group-hover:rotate-[-6deg] group-hover:scale-105 ${dark ? 'ring-1 ring-white/25' : 'ring-1 ring-line'}`} />
      <span className={`text-base font-extrabold tracking-[0.14em] ${dark ? 'text-white' : 'text-ink'}`}>ZANORA</span>
    </Link>
  );
}

/** The top bar of the public pages. */
export function SiteHeader({ dark = false }: { dark?: boolean }) {
  return (
    <header className={dark ? 'relative z-10' : 'sticky top-0 z-20 border-b border-line bg-surface/85 backdrop-blur-xl'}>
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
        <SiteBrand dark={dark} />
        <nav aria-label="Site" className="flex items-center gap-1 text-sm font-medium sm:gap-2">
          <Link href="/#features" className={`hidden rounded-lg px-3 py-2 transition-colors sm:inline-block ${dark ? 'text-white/75 hover:text-white' : 'text-muted hover:text-ink'}`}>Features</Link>
          <Link href="/#how" className={`hidden rounded-lg px-3 py-2 transition-colors sm:inline-block ${dark ? 'text-white/75 hover:text-white' : 'text-muted hover:text-ink'}`}>How it works</Link>
          <Link
            href="/sign-in"
            className={`group inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold transition-colors ${dark ? 'bg-white/10 text-white ring-1 ring-white/25 hover:bg-white/20' : 'btn-primary'}`}
          >
            Sign in <ArrowRight size={15} aria-hidden className="arrow-nudge" />
          </Link>
        </nav>
      </div>
    </header>
  );
}

/** The foot of the public pages: the brand, the legal pages and the year. */
export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <SiteBrand />
          <p className="mt-2 max-w-xs text-sm text-muted">Plan your week, keep your course work together, and get help when you’re stuck.</p>
        </div>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
          <Link href="/sign-in" className="hover:text-ink">Sign in</Link>
          <Link href="/privacy" className="hover:text-ink">Privacy policy</Link>
          <Link href="/terms" className="hover:text-ink">Terms of use</Link>
          <span>© {new Date().getFullYear()} ZANORA</span>
        </nav>
      </div>
    </footer>
  );
}

/** The shared frame of the privacy policy and the terms. */
export function PublicFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-shell flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">{children}</main>
      <SiteFooter />
    </div>
  );
}

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <PublicFrame>
      <article className="card welcome-rise p-6 sm:p-10">
        <p className="chip bg-blue-pale text-blue">Last updated {UPDATED}</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink">{title}</h1>
        <div className="legal mt-6 space-y-4 text-sm leading-relaxed text-ink [&_a]:text-blue [&_h2]:mt-8 [&_h2]:text-base [&_h2]:font-semibold [&_li]:mt-1 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">{children}</div>
      </article>
    </PublicFrame>
  );
}

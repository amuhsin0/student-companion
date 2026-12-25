import { ArrowRight, Languages } from '@/components/icons';
import Link from 'next/link';
import { getI18n } from '@/lib/i18n/server';
import { LanguageMenu } from './language-switcher';
import { Logo } from '@/components/logo';
import { OpenApp } from './open-app';

/** Who to write to about privacy and the terms. Set NEXT_PUBLIC_CONTACT_EMAIL where the website is built (Vercel). */
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null;
/** When the privacy policy and terms last changed. */
export const UPDATED = '2026-12-25';
export const MIN_AGE = 13;

export function Contact() {
  return CONTACT_EMAIL ? <a href={`mailto:${CONTACT_EMAIL}`} className="text-blue underline">{CONTACT_EMAIL}</a> : <strong>[contact email not set: NEXT_PUBLIC_CONTACT_EMAIL]</strong>;
}

/** The ZANORA mark and name. On dark backgrounds (the home page's hero) the name is white. */
export function SiteBrand({ dark = false }: { dark?: boolean }) {
  return (
    <Link href="/" className="group inline-flex items-center gap-2.5">
      <Logo className="size-10 transition-transform duration-300 group-hover:rotate-[-6deg] group-hover:scale-105" />
      <span className={`text-base font-extrabold tracking-[0.14em] ${dark ? 'text-white' : 'text-ink'}`}>ZANORA</span>
    </Link>
  );
}

/** The top bar of the public pages: the way in, which for someone signed in here is straight back into the app. */
export async function SiteHeader({ dark = false }: { dark?: boolean }) {
  const { t } = await getI18n();
  const button = `group inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 font-semibold sm:px-4 transition-colors ${dark ? 'glass-btn text-white' : 'btn-primary'}`;
  const arrow = <ArrowRight size={18} aria-hidden className="arrow-nudge max-[399px]:hidden rtl:-scale-x-100" />;
  return (
    <header className={dark ? 'relative z-10' : 'sticky top-0 z-20 px-3 pt-3'}>
      <div className={`mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-5 ${dark ? 'py-4' : 'glass-panel relative rounded-[22px] py-3'}`}>
        <SiteBrand dark={dark} />
        <nav aria-label={t.site.nav} className="flex items-center gap-1 text-sm font-medium sm:gap-2">
          <Link href="/#features" className={`hidden rounded-lg px-3 py-2 transition-colors md:inline-block ${dark ? 'text-white/75 hover:text-white' : 'text-muted hover:text-ink'}`}>{t.site.features}</Link>
          <Link href="/#how" className={`hidden rounded-lg px-3 py-2 transition-colors md:inline-block ${dark ? 'text-white/75 hover:text-white' : 'text-muted hover:text-ink'}`}>{t.site.how}</Link>
          <LanguageMenu onDark={dark} className="hidden sm:flex" />
          <LanguageMenu onDark={dark} iconOnly className="sm:hidden" />
          <Link href="/sign-in" className={`if-out ${button}`}>{t.site.signIn} {arrow}</Link>
          <OpenApp className={button}>{t.landing.open} {arrow}</OpenApp>
        </nav>
      </div>
    </header>
  );
}

/** The foot of the public pages: the brand, the legal pages, the language and the year. */
export async function SiteFooter() {
  const { t } = await getI18n();
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <SiteBrand />
          <p className="mt-2 max-w-xs text-sm text-muted">{t.site.tagline}</p>
        </div>
        <div className="flex flex-col gap-4 sm:items-end">
          <LanguageMenu className="w-fit" />
          <nav aria-label={t.site.legal} className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
            <Link href="/sign-in" className="if-out hover:text-ink">{t.site.signIn}</Link>
            <OpenApp className="hover:text-ink">{t.landing.open}</OpenApp>
            <Link href="/privacy" className="hover:text-ink">{t.site.privacy}</Link>
            <Link href="/terms" className="hover:text-ink">{t.site.terms}</Link>
            <span dir="ltr">© {new Date().getFullYear()} ZANORA</span>
          </nav>
        </div>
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

/** A legal page. Its text is in English, the language it is written and kept up to date in; other languages say so. */
export async function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  const { t, lang, fill, date } = await getI18n();
  return (
    <PublicFrame>
      <article className="card welcome-rise p-6 sm:p-10">
        <p className="chip bg-blue-pale text-blue">{fill(t.site.updated, { date: date(`${UPDATED}T12:00:00Z`, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) })}</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink">{title}</h1>
        {lang !== 'en' && (
          <p className="mt-4 flex items-start gap-2 rounded-xl border border-line bg-bg-subtle px-3 py-2 text-sm text-muted">
            <Languages size={19} aria-hidden className="mt-0.5 shrink-0" />
            {t.site.englishOnly}
          </p>
        )}
        <div lang="en" dir="ltr" className="legal mt-6 space-y-4 text-start text-sm leading-relaxed text-ink [&_a]:text-blue [&_h2]:mt-8 [&_h2]:text-base [&_h2]:font-semibold [&_li]:mt-1 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:ps-5">{children}</div>
      </article>
    </PublicFrame>
  );
}

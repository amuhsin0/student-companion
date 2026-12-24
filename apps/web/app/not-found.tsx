import { ArrowLeft, Compass } from '@/components/icons';
import Link from 'next/link';
import { Star } from '@/components/ui';
import { getI18n, titleFor } from '@/lib/i18n/server';

export const generateMetadata = () => titleFor((t) => t.meta.notFound);

/** Shown for any address the site does not have. */
export default async function NotFound() {
  const { t } = await getI18n();
  return (
    <main className="brand-panel relative grid min-h-dvh place-items-center overflow-hidden px-6 py-16 text-center">
      <div aria-hidden className="welcome-drift pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.14] [background-image:radial-gradient(rgb(255_255_255)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(circle_at_center,black,transparent_75%)]" />
      <Star className="sparkle absolute left-[18%] top-[22%] size-6 text-gold" />
      <Star className="sparkle absolute right-[20%] top-[30%] size-4 text-[#fde68a]" style={{ animationDelay: '-1.2s' }} />
      <Star className="sparkle absolute bottom-[24%] left-[28%] size-3 text-[#93c5fd]" style={{ animationDelay: '-2s' }} />
      <div className="welcome-rise relative max-w-md">
        <span className="welcome-bob mx-auto grid size-20 place-items-center rounded-3xl bg-white/10 ring-1 ring-white/20 backdrop-blur">
          <Compass size={38} aria-hidden className="text-[#fde68a]" />
        </span>
        <p className="mt-8 text-7xl font-extrabold tracking-tight text-white/90">404</p>
        <h1 className="mt-3 text-2xl font-bold">{t.notFound.title}</h1>
        <p className="mt-2 text-white/95">{t.notFound.body}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-navy shadow-lg transition-transform hover:-translate-y-0.5">
            {t.common.goToDashboard}
          </Link>
          <Link href="/" className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white ring-1 ring-white/30 transition-colors hover:bg-white/10">
            <ArrowLeft size={19} aria-hidden className="rtl:-scale-x-100" /> {t.notFound.home}
          </Link>
        </div>
      </div>
    </main>
  );
}

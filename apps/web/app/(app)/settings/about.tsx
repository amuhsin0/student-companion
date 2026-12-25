'use client';

import Link from 'next/link';
import { ChevronRight, FileText, Lock, type IconType } from '@/components/icons';
import { useI18n } from '@/components/i18n-provider';
import { Logo } from '@/components/logo';
import { rememberPlace } from '@/lib/signed-in';

/** Settings › About ZANORA: what it is, and what it promises. */
export function About() {
  const { t } = useI18n();
  return (
    <section data-thing="set-about" className="card overflow-hidden">
      <div className="brand-panel relative grid justify-items-center px-6 py-9 text-center">
        <Logo className="app-float size-20 drop-shadow-lg" />
        <p className="mt-4 text-3xl font-extrabold tracking-[0.12em] text-white">ZANORA</p>
        <p className="mt-2 max-w-sm text-sm font-medium leading-relaxed text-white">{t.settings.aboutBody}</p>
      </div>
      <ul className="divide-y divide-line px-5">
        <Row icon={Lock} tone="emerald" label={t.site.privacy} href="/privacy" />
        <Row icon={FileText} tone="blue" label={t.site.terms} href="/terms" />
      </ul>
    </section>
  );
}

function Row({ icon: Icon, tone, label, href }: { icon: IconType; tone: string; label: string; href: string }) {
  return (
    <li>
      <Link href={href} onClick={rememberPlace} className="group flex items-center gap-3 py-3.5 text-sm font-bold text-ink">
        <span aria-hidden className={`tone-${tone} on-tone grid size-10 place-items-center rounded-xl text-white`}><Icon size={22} /></span>
        <span className="flex-1">{label}</span>
        <ChevronRight size={18} aria-hidden className="text-muted transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100" />
      </Link>
    </li>
  );
}

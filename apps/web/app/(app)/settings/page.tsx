'use client';

import { Check, GraduationCap, Languages, LogOut, MonitorSmartphone, Settings, Sparkles, SunMoon, User, type IconType } from '@/components/icons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { useI18n } from '@/components/i18n-provider';
import { LanguageCards } from '@/components/language-switcher';
import { AccentPicker, TextSizePicker, ThemeToggle } from '@/components/theme-toggle';
import { EmptyState, IconTile, LoadingBlock, PageHeader, PanelHead, Skeleton, type Tone } from '@/components/ui';
import { api } from '@/lib/auth';
import { NotificationSettings } from '@/components/notification-settings';
import { WidgetCard } from '@/components/widget-card';
import { TUTOR_ON } from '@/lib/features';
import { rich } from '@/lib/i18n/rich';
import { getMe } from '@/lib/me';
import { AiBudgetCard } from './ai-budget';
import { BackupCard } from './backup';
import { DeleteAccount, ResetTwoStep } from './danger';
import { EmailCard } from './email';
import { KeepAllCard } from './keep-all';
import { Studies } from './studies';
import { TwoStep } from './two-step';

interface Me {
  user: { id: string; email: string; displayName: string | null; school: string | null; emailDigest: boolean; isPlatformOwner: boolean; createdAt: string };
  signIn: { google: boolean; dev: boolean };
  /** Whether this server can send the daily email at all. */
  emailAvailable?: boolean;
  memberships: { role: string; university: { id: string; name: string; kind: 'university' | 'personal' } }[];
}

export default function SettingsPage() {
  const { t } = useI18n();
  const ts = t.settings;
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [restored, setRestored] = useState(0);
  const load = useCallback((fresh = false) => getMe<Me>(fresh).then(setMe).catch(() => setMe(null)), []);
  useEffect(() => { load(); }, [load]);

  return (
    <>
      <PageHeader icon={Settings} tone="slate" title={t.nav.items.settings.label} subtitle={ts.subtitle} />
      {me === undefined && <LoadingBlock label={ts.loading} rows={4} />}
      {me === null && (
        <EmptyState
          title={ts.loadFailedTitle}
          body={ts.loadFailedBody}
          action={<button onClick={() => { setMe(undefined); void load(true); }} className="btn-primary">{t.common.tryAgain}</button>}
        />
      )}
      {me && <Hero me={me} />}
      {me && (
        <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-2">
          <div className="grid content-start gap-6 [&>*]:min-w-0">
            <Language />
            <Studies school={me.user.school} space={me.memberships.find((m) => m.university.kind === 'personal')?.university.id ?? null} version={restored} onSaved={() => load(true)} />
          </div>
          <Appearance />
          <Profile me={me} onSaved={() => load(true)} />
          <SignIn me={me} />
          <TwoStep isAdmin={me.memberships.some((m) => m.university.kind === 'university' && m.role.endsWith('ADMIN'))} />
          {me.memberships.some((m) => m.university.kind === 'university') && <Spaces me={me} />}
          {me.memberships[0] && <NotificationSettings uni={me.memberships[0].university.id} />}
          <WidgetCard />
          {me.emailAvailable && <EmailCard email={me.user.email} on={me.user.emailDigest} />}
          {TUTOR_ON && me.memberships.filter((m) => m.university.kind === 'university' && m.role === 'UNIVERSITY_ADMIN').map((m) => <AiBudgetCard key={m.university.id} uni={m.university.id} name={m.university.name} />)}
          {me.memberships[0] && <KeepAllCard uni={me.memberships[0].university.id} />}
          {me.memberships[0] && <BackupCard uni={me.memberships[0].university.id} email={me.user.email} onRestored={() => { setRestored((n) => n + 1); void load(true); }} />}
          {me.user.isPlatformOwner && <ResetTwoStep />}
          <DeleteAccount email={me.user.email} hasPersonalSpace={me.memberships.some((m) => m.university.kind === 'personal')} />
        </div>
      )}
      <p className="mt-8 flex flex-wrap gap-4 text-xs text-muted">
        <a href="/privacy" className="hover:text-ink hover:underline">{t.site.privacy}</a>
        <a href="/terms" className="hover:text-ink hover:underline">{t.site.terms}</a>
        <span className="ms-auto">{t.meta.title}</span>
      </p>
    </>
  );
}

/** Who is signed in: a banner like the dashboard's, with the account's initial, name, email and spaces. */
function Hero({ me }: { me: Me }) {
  const { t, fill, date, list } = useI18n();
  const ts = t.settings;
  const places = [...(me.user.school ? [me.user.school] : []), ...me.memberships.filter((m) => m.university.kind === 'university').map((m) => m.university.name)];
  return (
    <section className="brand-panel brand-card relative mb-6 flex flex-wrap items-center gap-5 overflow-hidden rounded-[28px] p-6 sm:p-7">
      <span aria-hidden className="pointer-events-none absolute -end-10 -top-16 size-56 rounded-full bg-white/5 blur-2xl" />
      <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-3xl glass-btn text-2xl font-extrabold text-white">
        {(me.user.displayName || me.user.email).slice(0, 1).toUpperCase()}
      </span>
      <div className="relative min-w-0 flex-1">
        <p dir="auto" className="truncate text-2xl font-extrabold text-white">{me.user.displayName || ts.noName}</p>
        <p className="truncate text-sm text-white"><bdi>{me.user.email}</bdi></p>
        <p className="mt-2 flex flex-wrap gap-2 text-xs font-semibold text-white">
          <span className="glass-btn rounded-xl px-2.5 py-1">{fill(ts.memberSince, { date: date(me.user.createdAt, { day: 'numeric', month: 'long', year: 'numeric' }) })}</span>
          {places.length > 0 && <span className="glass-btn rounded-xl px-2.5 py-1"><bdi>{list([...new Set(places)])}</bdi></span>}
        </p>
      </div>
    </section>
  );
}

function Card({ thing, icon, tone, title, hint, children }: { thing: string; icon: IconType; tone?: Tone; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <PanelHead thing={thing} icon={icon} tone={tone} title={title} hint={hint} className="px-5 pt-5" />
      <div className="px-5 pb-5 pt-4">{children}</div>
    </section>
  );
}

function Profile({ me, onSaved }: { me: Me; onSaved: () => void }) {
  const { t, fill, date, err } = useI18n();
  const ts = t.settings;
  const [name, setName] = useState(me.user.displayName ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | string>('idle');
  const changed = name.trim() !== (me.user.displayName ?? '') && name.trim().length > 0;
  return (
    <Card thing="set-profile" icon={User} tone="navy" title={ts.profile}>
      <div className="mb-4 flex items-center gap-3">
        <span aria-hidden className="tone-navy grid size-12 shrink-0 place-items-center rounded-2xl text-lg font-bold text-white shadow-md">
          {(me.user.displayName || me.user.email).slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p dir="auto" className="truncate font-semibold text-ink">{me.user.displayName || ts.noName}</p>
          <p className="truncate text-xs text-muted">{fill(ts.memberSince, { date: date(me.user.createdAt, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>
        </div>
      </div>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setState('saving');
          try {
            await api('/me', { method: 'PATCH', body: JSON.stringify({ displayName: name.trim() }) });
            setState('saved');
            onSaved();
          } catch (e) {
            setState(err(e));
          }
        }}
      >
        <div>
          <label htmlFor="name" className="block text-sm font-medium text-ink">{ts.name}</label>
          <div className="mt-1 flex gap-2">
            <input id="name" dir="auto" value={name} maxLength={120} onChange={(e) => { setName(e.target.value); setState('idle'); }} className="input min-w-0 flex-1" />
            <button disabled={!changed || state === 'saving'} className="btn-primary">{state === 'saving' ? t.common.saving : t.common.save}</button>
          </div>
          {state === 'saved' && <p className="fade-in mt-1 inline-flex items-center gap-1 text-xs font-medium text-success" role="status"><Check size={16} aria-hidden />{t.common.saved}</p>}
          {state !== 'idle' && state !== 'saved' && state !== 'saving' && <p className="mt-1 text-xs text-error" role="alert">{state}</p>}
        </div>
        <div>
          <p className="text-sm font-medium text-ink">{ts.email}</p>
          <p className="text-sm text-muted"><bdi>{me.user.email}</bdi></p>
        </div>
      </form>
    </Card>
  );
}

function Language() {
  const { t } = useI18n();
  return (
    <Card thing="set-language" icon={Languages} tone="indigo" title={t.language.label} hint={t.language.hint}>
      <LanguageCards />
    </Card>
  );
}

function Appearance() {
  const { t } = useI18n();
  return (
    <Card thing="set-theme" icon={SunMoon} tone="sun" title={t.theme.label} hint={t.settings.appearanceHint}>
      <ThemeToggle wide />
      <h3 className="mt-5 text-sm font-semibold text-ink">{t.theme.textSize}</h3>
      <p className="mb-2.5 mt-0.5 text-xs text-muted">{t.theme.textSizeHint}</p>
      <TextSizePicker />
      <h3 className="mt-5 text-sm font-semibold text-ink">{t.theme.accent}</h3>
      <p className="mb-2.5 mt-0.5 text-xs text-muted">{t.theme.accentHint}</p>
      <AccentPicker />
      <p className="mt-4 text-xs text-muted">{t.settings.motionNote}</p>
    </Card>
  );
}

function SignIn({ me }: { me: Me }) {
  const { t } = useI18n();
  const ts = t.settings;
  const { signOut } = useAuth();
  const [ending, setEnding] = useState(false);
  const methods: { on: boolean; label: string; about: React.ReactNode }[] = [
    { on: me.signIn.google, label: ts.google, about: me.signIn.google ? rich(ts.signsInAs, { email: <bdi>{me.user.email}</bdi> }) : ts.notLinked },
    ...(me.signIn.dev ? [{ on: true, label: ts.devSignIn, about: ts.devOnly }] : []),
  ];
  return (
    <Card thing="set-signIn" icon={MonitorSmartphone} tone="blue" title={ts.signIn} hint={ts.signInHint}>
      <ul className="mb-4 space-y-2">
        {methods.map((m) => (
          <li key={m.label} className="flex items-start gap-3 text-sm">
            <span className={`grid size-6 shrink-0 place-items-center rounded-full ${m.on ? 'bg-success-fill text-white' : 'bg-bg-subtle text-muted'}`} aria-hidden>{m.on ? <Check size={16} /> : null}</span>
            <span className="min-w-0 pt-0.5">
              <span className="block font-semibold text-ink">{m.label}</span>
              <span className="block text-muted wrap-anywhere">{m.about}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void signOut()} className="btn-ghost"><LogOut size={18} aria-hidden className="rtl:-scale-x-100" />{t.account.signOut}</button>
        <button
          disabled={ending}
          onClick={async () => {
            if (!confirm(ts.signOutEverywhereConfirm)) return;
            setEnding(true);
            await api('/me/sign-out-everywhere', { method: 'POST' }).catch(() => {});
            await signOut();
            // Still here: offline, or kept to upload waiting files.
            setEnding(false);
          }}
          className="btn-ghost"
        >
          {ts.signOutEverywhere}
        </button>
      </div>
    </Card>
  );
}

function Spaces({ me }: { me: Me }) {
  const { t, fill } = useI18n();
  const ts = t.settings;
  return (
    <Card thing="set-spaces" icon={GraduationCap} tone="emerald" title={ts.spaces} hint={ts.spacesHint}>
      <ul className="space-y-3">
        {me.memberships.map((m) => (
          <li key={m.university.id + m.role} className="flex items-start gap-3 text-sm">
            <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-xl ${m.university.kind === 'personal' ? 'bg-ai/10 text-ai' : 'bg-success/10 text-success'}`}>{m.university.kind === 'personal' ? <Sparkles size={18} /> : <GraduationCap size={18} />}</span>
            <div>
              <p dir="auto" className="font-medium text-ink">{m.university.kind === 'personal' ? ts.personalName : m.university.name}</p>
              <p className="text-xs text-muted">
                {m.university.kind === 'personal'
                  ? ts.personalAbout
                  : fill(ts.universityRole, { role: ts.roles[m.role] ?? m.role })}
              </p>
            </div>
          </li>
        ))}
        {!me.memberships.length && <li className="text-sm text-muted">{ts.noSpaces}</li>}
      </ul>
    </Card>
  );
}

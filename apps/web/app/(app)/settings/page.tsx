'use client';

import { BellOff, Check, GraduationCap, Languages, LogOut, MonitorSmartphone, Settings, Sparkles, SunMoon, User, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { useI18n } from '@/components/i18n-provider';
import { LanguageCards } from '@/components/language-switcher';
import { AccentPicker, TextSizePicker, ThemeToggle } from '@/components/theme-toggle';
import { EmptyState, IconTile, LoadingBlock, PageHeader, PanelHead, Skeleton, type Tone } from '@/components/ui';
import { api } from '@/lib/auth';
import { TUTOR_ON } from '@/lib/features';
import { rich } from '@/lib/i18n/rich';
import { getMe } from '@/lib/me';
import { notificationsApi, type NotificationKind, type NotificationPrefs } from '@/lib/notifications';
import { AiBudgetCard } from './ai-budget';
import { BackupCard } from './backup';
import { DeleteAccount, ResetTwoStep } from './danger';
import { EmailCard } from './email';
import { PushCard } from './push';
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
          {me.memberships[0] && <Notifications uni={me.memberships[0].university.id} isAdmin={me.memberships[0].university.kind === 'university' && me.memberships[0].role === 'UNIVERSITY_ADMIN'} />}
          <PushCard />
          {me.emailAvailable && <EmailCard email={me.user.email} on={me.user.emailDigest} />}
          {TUTOR_ON && me.memberships.filter((m) => m.university.kind === 'university' && m.role === 'UNIVERSITY_ADMIN').map((m) => <AiBudgetCard key={m.university.id} uni={m.university.id} name={m.university.name} />)}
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
      <span aria-hidden className="pointer-events-none absolute -end-10 -top-16 size-56 rounded-full bg-white/10 blur-2xl" />
      <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-3xl bg-white/15 text-2xl font-extrabold text-white ring-1 ring-white/30">
        {(me.user.displayName || me.user.email).slice(0, 1).toUpperCase()}
      </span>
      <div className="relative min-w-0 flex-1">
        <p dir="auto" className="truncate text-2xl font-extrabold text-white">{me.user.displayName || ts.noName}</p>
        <p className="truncate text-sm text-white/80"><bdi>{me.user.email}</bdi></p>
        <p className="mt-2 flex flex-wrap gap-2 text-xs font-semibold text-white">
          <span className="rounded-full bg-white/15 px-2.5 py-1 ring-1 ring-white/25">{fill(ts.memberSince, { date: date(me.user.createdAt, { day: 'numeric', month: 'long', year: 'numeric' }) })}</span>
          {places.length > 0 && <span className="rounded-full bg-white/15 px-2.5 py-1 ring-1 ring-white/25"><bdi>{list([...new Set(places)])}</bdi></span>}
        </p>
      </div>
    </section>
  );
}

function Card({ icon, title, hint, children }: { icon: LucideIcon; tone?: Tone; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <PanelHead icon={icon} title={title} hint={hint} className="px-5 pt-5" />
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
    <Card icon={User} tone="navy" title={ts.profile}>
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
          {state === 'saved' && <p className="fade-in mt-1 inline-flex items-center gap-1 text-xs font-medium text-success" role="status"><Check size={13} aria-hidden />{t.common.saved}</p>}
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
    <Card icon={Languages} tone="indigo" title={t.language.label} hint={t.language.hint}>
      <LanguageCards />
    </Card>
  );
}

function Appearance() {
  const { t } = useI18n();
  return (
    <Card icon={SunMoon} tone="amber" title={t.theme.label} hint={t.settings.appearanceHint}>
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
    <Card icon={MonitorSmartphone} tone="blue" title={ts.signIn} hint={ts.signInHint}>
      <ul className="mb-4 space-y-2">
        {methods.map((m) => (
          <li key={m.label} className="flex items-center gap-3 text-sm">
            <span className={`grid size-6 place-items-center rounded-full ${m.on ? 'bg-success-fill text-white' : 'bg-bg-subtle text-muted'}`} aria-hidden>{m.on ? <Check size={13} /> : null}</span>
            <span className="text-ink">{m.label}</span>
            <span className="text-muted">· {m.about}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void signOut()} className="btn-ghost"><LogOut size={15} aria-hidden className="rtl:-scale-x-100" />{t.account.signOut}</button>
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
    <Card icon={GraduationCap} tone="emerald" title={ts.spaces} hint={ts.spacesHint}>
      <ul className="space-y-3">
        {me.memberships.map((m) => (
          <li key={m.university.id + m.role} className="flex items-start gap-3 text-sm">
            <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-xl ${m.university.kind === 'personal' ? 'bg-ai/10 text-ai' : 'bg-success/10 text-success'}`}>{m.university.kind === 'personal' ? <Sparkles size={15} /> : <GraduationCap size={15} />}</span>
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

/** The times a study reminder can be set to: on the half hour, 08:00 to 21:00. */
const STUDY_TIMES = Array.from({ length: 27 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

function Notifications({ uni, isAdmin }: { uni: string; isAdmin: boolean }) {
  const { t } = useI18n();
  const tn = t.notifications;
  const client = useMemo(() => notificationsApi(uni), [uni]);
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  useEffect(() => { client.prefs().then(setPrefs).catch(() => {}); }, [client]);
  const toggle = async (k: NotificationKind) => {
    if (!prefs) return;
    const muted = prefs.muted.includes(k) ? prefs.muted.filter((x) => x !== k) : [...prefs.muted, k];
    setPrefs({ ...prefs, muted });
    setPrefs(await client.setPrefs(muted).catch(() => prefs));
  };
  const setTime = async (studyTime: string | null) => {
    if (!prefs) return;
    setPrefs({ ...prefs, studyTime });
    setPrefs(await client.setPrefs(prefs.muted, studyTime).catch(() => prefs));
  };
  return (
    <Card icon={BellOff} tone="rose" title={t.nav.items.notifications.label} hint={t.settings.notificationsHint}>
      {!prefs ? (
        <div role="status" className="space-y-2"><span className="sr-only">{t.common.loading}</span><Skeleton className="h-9" /><Skeleton className="h-9" /><Skeleton className="h-9" /></div>
      ) : (
        <ul className="divide-y divide-line">
          {prefs.kinds.filter((k) => k !== 'ai_budget' || (TUTOR_ON && isAdmin)).map((k) => {
            const on = !prefs.muted.includes(k);
            return (
              <li key={k} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">{tn.kinds[k].label}</p>
                  <p className="text-xs text-muted">{tn.kinds[k].about}</p>
                  {k === 'study' && on && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <label className="text-xs font-medium text-ink" htmlFor="study-time">{t.study.reminderTime}</label>
                      <select id="study-time" value={prefs.studyTime ?? ''} onChange={(e) => void setTime(e.target.value || null)} className="input w-auto py-1 text-xs">
                        <option value="">{t.study.reminderAuto}</option>
                        {STUDY_TIMES.map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                      <p className="basis-full text-2xs text-muted">{t.study.reminderAutoHint}</p>
                    </div>
                  )}
                </div>
                <button role="switch" aria-checked={on} aria-label={tn.kinds[k].label} onClick={() => toggle(k)} className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300 ${on ? 'bg-blue-fill' : 'bg-line'}`}>
                  <span className={`absolute start-0.5 top-0.5 size-5 rounded-full bg-white shadow-md transition-transform duration-300 [transition-timing-function:cubic-bezier(0.34,1.4,0.64,1)] ${on ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'}`} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

'use client';

import { BellOff, Check, Download, GraduationCap, LogOut, MonitorSmartphone, Settings, Sparkles, SunMoon, User, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { ThemeToggle } from '@/components/theme-toggle';
import { EmptyState, IconTile, LoadingBlock, PageHeader, Skeleton, type Tone } from '@/components/ui';
import { api, apiResponse } from '@/lib/auth';
import { getMe } from '@/lib/me';
import { KIND_INFO, notificationsApi, type NotificationKind, type NotificationPrefs } from '@/lib/notifications';
import { messageOf } from '@/lib/planner';
import { AiBudgetCard } from './ai-budget';
import { DeleteAccount, ResetTwoStep } from './danger';
import { PushCard } from './push';
import { TwoStep } from './two-step';

interface Me {
  user: { id: string; email: string; displayName: string | null; isPlatformOwner: boolean; createdAt: string };
  signIn: { google: boolean; dev: boolean };
  memberships: { role: string; university: { id: string; name: string; kind: 'university' | 'personal' } }[];
}

const ROLE: Record<string, string> = { UNIVERSITY_ADMIN: 'Admin', DEPARTMENT_ADMIN: 'Department admin', LECTURER: 'Lecturer', STUDENT: 'Student' };

export default function SettingsPage() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const load = useCallback((fresh = false) => getMe<Me>(fresh).then(setMe).catch(() => setMe(null)), []);
  useEffect(() => { load(); }, [load]);

  return (
    <>
      <PageHeader icon={Settings} tone="slate" title="Settings" subtitle="Your account, how you sign in, how the app looks, notifications and your data." />
      {me === undefined && <LoadingBlock label="Loading your settings…" rows={4} />}
      {me === null && (
        <EmptyState
          title="Your settings could not be loaded"
          body="Check your connection and try again in a moment."
          action={<button onClick={() => { setMe(undefined); void load(true); }} className="btn-primary">Try again</button>}
        />
      )}
      {me && (
        <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-2">
          <Profile me={me} onSaved={() => load(true)} />
          <Appearance />
          <SignIn me={me} />
          <TwoStep isAdmin={me.memberships.some((m) => m.university.kind === 'university' && m.role.endsWith('ADMIN'))} />
          <Spaces me={me} />
          {me.memberships[0] && <Notifications uni={me.memberships[0].university.id} isAdmin={me.memberships[0].university.kind === 'university' && me.memberships[0].role === 'UNIVERSITY_ADMIN'} />}
          <PushCard />
          {me.memberships.filter((m) => m.university.kind === 'university' && m.role === 'UNIVERSITY_ADMIN').map((m) => <AiBudgetCard key={m.university.id} uni={m.university.id} name={m.university.name} />)}
          <Data me={me} />
          {me.user.isPlatformOwner && <ResetTwoStep />}
          <DeleteAccount email={me.user.email} hasPersonalSpace={me.memberships.some((m) => m.university.kind === 'personal')} />
        </div>
      )}
      <p className="mt-8 flex flex-wrap gap-4 text-xs text-muted">
        <a href="/privacy" className="hover:text-ink hover:underline">Privacy policy</a>
        <a href="/terms" className="hover:text-ink hover:underline">Terms of use</a>
        <span className="ml-auto">ZANORA · Study smarter, one week at a time</span>
      </p>
    </>
  );
}

function Card({ icon, tone = 'blue', title, hint, children }: { icon: LucideIcon; tone?: Tone; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <IconTile icon={icon} tone={tone} size="sm" />
        <div className="min-w-0">
          <h2 className="font-semibold text-ink">{title}</h2>
          {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
        </div>
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Profile({ me, onSaved }: { me: Me; onSaved: () => void }) {
  const [name, setName] = useState(me.user.displayName ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | string>('idle');
  const changed = name.trim() !== (me.user.displayName ?? '') && name.trim().length > 0;
  return (
    <Card icon={User} tone="navy" title="Profile">
      <div className="mb-4 flex items-center gap-3">
        <span aria-hidden className="tone-navy grid size-12 shrink-0 place-items-center rounded-2xl text-lg font-bold text-white shadow-md">
          {(me.user.displayName || me.user.email).slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{me.user.displayName || 'No name yet'}</p>
          <p className="truncate text-xs text-muted">Member since {new Date(me.user.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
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
          } catch (err) {
            setState(messageOf(err));
          }
        }}
      >
        <div>
          <label htmlFor="name" className="block text-sm font-medium text-ink">Name</label>
          <div className="mt-1 flex gap-2">
            <input id="name" value={name} maxLength={120} onChange={(e) => { setName(e.target.value); setState('idle'); }} className="input min-w-0 flex-1" />
            <button disabled={!changed || state === 'saving'} className="btn-primary">{state === 'saving' ? 'Saving…' : 'Save'}</button>
          </div>
          {state === 'saved' && <p className="fade-in mt-1 inline-flex items-center gap-1 text-xs font-medium text-success" role="status"><Check size={13} aria-hidden />Saved.</p>}
          {state !== 'idle' && state !== 'saved' && state !== 'saving' && <p className="mt-1 text-xs text-error" role="alert">{state}</p>}
        </div>
        <div>
          <p className="text-sm font-medium text-ink">Email</p>
          <p className="text-sm text-muted">{me.user.email}</p>
        </div>
      </form>
    </Card>
  );
}

function Appearance() {
  return (
    <Card icon={SunMoon} tone="amber" title="Appearance" hint="Light, dark, or the same as your device. Saved on this device.">
      <ThemeToggle wide />
      <p className="mt-3 text-xs text-muted">Animations follow your device too: if you ask it for less motion, the app keeps still.</p>
    </Card>
  );
}

function SignIn({ me }: { me: Me }) {
  const { signOut } = useAuth();
  const [ending, setEnding] = useState(false);
  const methods = [
    { on: me.signIn.google, label: 'Google', about: me.signIn.google ? `Signs in as ${me.user.email}` : 'Not linked' },
    ...(me.signIn.dev ? [{ on: true, label: 'Development sign-in', about: 'Only on this test server' }] : []),
  ];
  return (
    <Card icon={MonitorSmartphone} tone="blue" title="Sign-in" hint="Your work is saved to your account, not to this device. Sign out whenever you like: sign in the same way and everything is back.">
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
        <button onClick={() => void signOut()} className="btn-ghost"><LogOut size={15} aria-hidden />Sign out</button>
        <button
          disabled={ending}
          onClick={async () => {
            if (!confirm('Sign out on every device, this one too? Nothing you saved is deleted.')) return;
            setEnding(true);
            await api('/me/sign-out-everywhere', { method: 'POST' }).catch(() => {});
            await signOut();
          }}
          className="btn-ghost"
        >
          Sign out everywhere
        </button>
      </div>
    </Card>
  );
}

function Spaces({ me }: { me: Me }) {
  return (
    <Card icon={GraduationCap} tone="emerald" title="Where you study" hint="Each one keeps its own courses, plan and library.">
      <ul className="space-y-3">
        {me.memberships.map((m) => (
          <li key={m.university.id + m.role} className="flex items-start gap-3 text-sm">
            <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-xl ${m.university.kind === 'personal' ? 'bg-ai/10 text-ai' : 'bg-success/10 text-success'}`}>{m.university.kind === 'personal' ? <Sparkles size={15} /> : <GraduationCap size={15} />}</span>
            <div>
              <p className="font-medium text-ink">{m.university.name}</p>
              <p className="text-xs text-muted">
                {m.university.kind === 'personal'
                  ? 'Your own private space. Add your own courses and materials; nobody else can see it.'
                  : `University · ${ROLE[m.role] ?? m.role}`}
              </p>
            </div>
          </li>
        ))}
        {!me.memberships.length && <li className="text-sm text-muted">You are not part of a university or space yet.</li>}
      </ul>
    </Card>
  );
}

function Notifications({ uni, isAdmin }: { uni: string; isAdmin: boolean }) {
  const client = useMemo(() => notificationsApi(uni), [uni]);
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  useEffect(() => { client.prefs().then(setPrefs).catch(() => {}); }, [client]);
  const toggle = async (k: NotificationKind) => {
    if (!prefs) return;
    const muted = prefs.muted.includes(k) ? prefs.muted.filter((x) => x !== k) : [...prefs.muted, k];
    setPrefs({ ...prefs, muted });
    setPrefs(await client.setPrefs(muted).catch(() => prefs));
  };
  return (
    <Card icon={BellOff} tone="rose" title="Notifications" hint="Turn off the kinds you don't want. Messages from your lecturers are kept, so turning a kind back on shows them again.">
      {!prefs ? (
        <div role="status" className="space-y-2"><span className="sr-only">Loading…</span><Skeleton className="h-9" /><Skeleton className="h-9" /><Skeleton className="h-9" /></div>
      ) : (
        <ul className="divide-y divide-line">
          {prefs.kinds.filter((k) => k !== 'ai_budget' || isAdmin).map((k) => {
            const on = !prefs.muted.includes(k);
            return (
              <li key={k} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">{KIND_INFO[k].label}</p>
                  <p className="text-xs text-muted">{KIND_INFO[k].about}</p>
                </div>
                <button role="switch" aria-checked={on} aria-label={KIND_INFO[k].label} onClick={() => toggle(k)} className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300 ${on ? 'bg-blue-fill' : 'bg-line'}`}>
                  <span className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow-md transition-transform duration-300 [transition-timing-function:cubic-bezier(0.34,1.4,0.64,1)] ${on ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Data({ me }: { me: Me }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const download = async (uni: string, name: string) => {
    setBusy(uni);
    setError(null);
    try {
      const r = await apiResponse('/me/export', { universityId: uni });
      const url = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: `my-study-data-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.json` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card icon={Download} tone="slate" title="Your data" hint="A copy of everything you keep: plan, notes, flashcards, quizzes, mistakes, progress, notifications and AI Tutor conversations, as a JSON file.">
      <div className="flex flex-wrap gap-2">
        {me.memberships.map((m) => (
          <button key={m.university.id} disabled={!!busy} onClick={() => download(m.university.id, m.university.name)} className="btn-ghost">
            <Download size={15} aria-hidden />{busy === m.university.id ? 'Preparing…' : me.memberships.length > 1 ? `Download from ${m.university.name}` : 'Download my data'}
          </button>
        ))}
      </div>
      {error && <p className="mt-2 text-xs text-error" role="alert">{error}</p>}
    </Card>
  );
}

'use client';

import { BellOff, Check, Download, GraduationCap, LogOut, MonitorSmartphone, Sparkles, User } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { api, apiResponse } from '@/lib/auth';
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
  const load = useCallback(() => api<Me>('/me').then(setMe).catch(() => setMe(null)), []);
  useEffect(() => { load(); }, [load]);

  return (
    <>
      <h1 className="text-2xl font-semibold text-ink">Settings</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Your account, how you sign in, notifications and your data.</p>
      {me === undefined && <p className="text-sm text-muted" role="status">Loading…</p>}
      {me === null && <p className="text-sm text-muted">Your settings could not be loaded. Try again in a moment.</p>}
      {me && (
        <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-2">
          <Profile me={me} onSaved={load} />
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
      <p className="mt-8 flex gap-4 text-xs text-muted">
        <a href="/privacy" className="hover:text-ink hover:underline">Privacy policy</a>
        <a href="/terms" className="hover:text-ink hover:underline">Terms of use</a>
      </p>
    </>
  );
}

function Card({ icon: Icon, title, hint, children }: { icon: typeof User; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <Icon size={17} className="mt-0.5 text-blue" aria-hidden />
        <div>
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
    <Card icon={User} title="Profile">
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
            <button disabled={!changed || state === 'saving'} className="btn-primary">Save</button>
          </div>
          {state === 'saved' && <p className="mt-1 text-xs text-success" role="status">Saved.</p>}
          {state !== 'idle' && state !== 'saved' && state !== 'saving' && <p className="mt-1 text-xs text-error" role="alert">{state}</p>}
        </div>
        <div>
          <p className="text-sm font-medium text-ink">Email</p>
          <p className="text-sm text-muted">{me.user.email}</p>
        </div>
        <p className="text-xs text-muted">Member since {new Date(me.user.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      </form>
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
    <Card icon={MonitorSmartphone} title="Sign-in" hint="Your work is saved to your account, not to this device. Sign out whenever you like: sign in the same way and everything is back.">
      <ul className="mb-4 space-y-2">
        {methods.map((m) => (
          <li key={m.label} className="flex items-center gap-3 text-sm">
            <span className={`grid h-5 w-5 place-items-center rounded-full ${m.on ? 'bg-success/15 text-success' : 'bg-bg-subtle text-muted'}`} aria-hidden>{m.on ? <Check size={12} /> : null}</span>
            <span className="text-ink">{m.label}</span>
            <span className="text-muted">· {m.about}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void signOut()} className="btn-ghost px-3 py-1.5 text-sm"><LogOut size={15} aria-hidden />Sign out</button>
        <button
          disabled={ending}
          onClick={async () => {
            if (!confirm('Sign out on every device, this one too? Nothing you saved is deleted.')) return;
            setEnding(true);
            await api('/me/sign-out-everywhere', { method: 'POST' }).catch(() => {});
            await signOut();
          }}
          className="btn-ghost px-3 py-1.5 text-sm"
        >
          Sign out everywhere
        </button>
      </div>
    </Card>
  );
}

function Spaces({ me }: { me: Me }) {
  return (
    <Card icon={GraduationCap} title="Where you study" hint="Each one keeps its own courses, plan and library.">
      <ul className="space-y-3">
        {me.memberships.map((m) => (
          <li key={m.university.id + m.role} className="flex items-start gap-3 text-sm">
            {m.university.kind === 'personal' ? <Sparkles size={16} className="mt-0.5 text-blue" aria-hidden /> : <GraduationCap size={16} className="mt-0.5 text-muted" aria-hidden />}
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
    <Card icon={BellOff} title="Notifications" hint="Turn off the kinds you don't want. Messages from your lecturers are kept, so turning a kind back on shows them again.">
      {!prefs ? (
        <p className="text-sm text-muted" role="status">Loading…</p>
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
                <button role="switch" aria-checked={on} aria-label={KIND_INFO[k].label} onClick={() => toggle(k)} className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? 'bg-blue' : 'bg-line'}`}>
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[1.125rem]' : 'left-0.5'}`} />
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
    <Card icon={Download} title="Your data" hint="A copy of everything you keep: plan, notes, flashcards, quizzes, mistakes, progress, notifications and AI Tutor conversations, as a JSON file.">
      <div className="flex flex-wrap gap-2">
        {me.memberships.map((m) => (
          <button key={m.university.id} disabled={!!busy} onClick={() => download(m.university.id, m.university.name)} className="btn-ghost px-3 py-1.5 text-sm">
            <Download size={15} aria-hidden />{busy === m.university.id ? 'Preparing…' : me.memberships.length > 1 ? `Download from ${m.university.name}` : 'Download my data'}
          </button>
        ))}
      </div>
      {error && <p className="mt-2 text-xs text-error" role="alert">{error}</p>}
    </Card>
  );
}

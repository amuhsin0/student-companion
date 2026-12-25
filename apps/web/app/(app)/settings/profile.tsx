'use client';

import { Camera, Check, Lock, Trash2, User } from '@/components/icons';
import { useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { MyFace, saveFace } from '@/components/my-face';
import { PanelHead } from '@/components/ui';
import { api } from '@/lib/auth';
import type { Messages } from '@/lib/i18n/messages/en';

export interface Me {
  user: {
    id: string; email: string; displayName: string | null; school: string | null; emailDigest: boolean; isPlatformOwner: boolean; createdAt: string;
    /** Newer than what a device may have kept: not there yet on its first opening after the update. */
    college?: string | null; studyYear?: number | null; goal?: string | null; photoAt?: string | null;
  };
  signIn: { google: boolean; dev: boolean };
  /** Whether this server can send the daily email at all. */
  emailAvailable?: boolean;
  memberships: { role: string; university: { id: string; name: string; kind: 'university' | 'personal' } }[];
}

/** The year they study in, in words: 8 is a postgraduate. */
export function yearLine(ts: Messages['settings'], year: number | null | undefined): string | null {
  if (!year) return null;
  return year > 7 ? ts.yearLine.postgraduate : ts.yearLine.one.replace('{year}', ts.years[year - 1] ?? String(year));
}

type Saving = 'idle' | 'saving' | 'saved' | { error: string };

/** Saves a part of the profile, and says how that went. */
export function useSaving(onSaved: () => void) {
  const { err } = useI18n();
  const [state, setState] = useState<Saving>('idle');
  const save = async (change: object) => {
    setState('saving');
    try {
      await api('/me', { method: 'PATCH', body: JSON.stringify(change) });
      setState('saved');
      onSaved();
    } catch (e) {
      setState({ error: err(e) });
    }
  };
  return { state, save, touch: () => setState((s) => (s === 'saving' ? s : 'idle')) };
}

/** The button at the foot of a form, and what became of it. */
export function SaveRow({ state, changed }: { state: Saving; changed: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button disabled={!changed || state === 'saving'} className="btn-primary min-w-28">{state === 'saving' ? t.common.saving : t.common.save}</button>
      {state === 'saved' && !changed && <p className="fade-in inline-flex items-center gap-1 text-sm font-semibold text-success" role="status"><Check size={18} aria-hidden />{t.common.saved}</p>}
      {typeof state === 'object' && <p className="text-sm text-error" role="alert">{state.error}</p>}
    </div>
  );
}

export function Field({ id, label, about, children }: { id: string; label: string; about?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-ink">{label}</label>
      <div className="mt-1.5">{children}</div>
      {about && <p className="mt-1 text-xs text-muted">{about}</p>}
    </div>
  );
}

/** Settings › Profile: their photo, name, email and a goal of their own. */
export function Profile({ me, onSaved }: { me: Me; onSaved: () => void }) {
  const { t, fill, date } = useI18n();
  const ts = t.settings;
  const { user } = me;
  const [name, setName] = useState(user.displayName ?? '');
  const [goal, setGoal] = useState(user.goal ?? '');
  const { state, save, touch } = useSaving(onSaved);
  const changed = (name.trim() !== (user.displayName ?? '') && name.trim().length > 0) || goal.trim() !== (user.goal ?? '');
  return (
    <section className="card overflow-hidden">
      <PanelHead thing="set-profile" icon={User} title={ts.profile} hint={fill(ts.memberSince, { date: date(user.createdAt, { day: 'numeric', month: 'long', year: 'numeric' }) })} className="px-5 pt-5" />
      <div className="space-y-5 px-5 pb-5 pt-5">
        <Photo me={me} onSaved={onSaved} />
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ ...(name.trim() ? { displayName: name.trim() } : {}), goal: goal.trim() || null });
          }}
        >
          <Field id="name" label={ts.name}>
            <input id="name" dir="auto" autoComplete="name" value={name} maxLength={120} onChange={(e) => { setName(e.target.value); touch(); }} className="input w-full" />
          </Field>
          <Field id="my-email" label={ts.email} about={ts.emailAbout}>
            <div dir="ltr" className="relative">
              <input id="my-email" readOnly value={user.email} className="input w-full cursor-default bg-bg-subtle !pe-10 text-muted" />
              <Lock size={18} aria-hidden className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-muted" />
            </div>
          </Field>
          <Field id="goal" label={ts.goal} about={ts.goalAbout}>
            <input id="goal" dir="auto" value={goal} maxLength={160} placeholder={ts.goalPlaceholder} onChange={(e) => { setGoal(e.target.value); touch(); }} className="input w-full" />
          </Field>
          <SaveRow state={state} changed={changed} />
        </form>
      </div>
    </section>
  );
}

function Photo({ me, onSaved }: { me: Me; onSaved: () => void }) {
  const { t, err } = useI18n();
  const ts = t.settings;
  const { user } = me;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = async (file: File | null) => {
    setBusy(true);
    setError(null);
    try {
      await saveFace(file, user);
      onSaved();
    } catch (e) {
      setError(err(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <div className="flex items-center gap-4">
        <button type="button" disabled={busy} onClick={() => input.current?.click()} aria-label={user.photoAt ? ts.changePhoto : ts.addPhoto} className="group relative shrink-0 rounded-[28px] active:scale-95">
          <MyFace name={user.displayName || user.email} className={`tone-navy tone-shadow size-24 rounded-[28px] text-4xl font-extrabold transition-opacity ${busy ? 'opacity-50' : ''}`} />
          <span aria-hidden className="tone-sun on-tone absolute -bottom-1.5 -end-1.5 grid size-10 place-items-center rounded-2xl ring-4 ring-surface-solid transition-transform group-hover:scale-110"><Camera size={21} /></span>
          {busy && <span role="status" aria-label={t.common.saving} className="absolute inset-0 m-auto size-8 animate-spin rounded-full border-4 border-white/40 border-t-white" />}
        </button>
        <div className="min-w-0 space-y-2">
          <button type="button" disabled={busy} onClick={() => input.current?.click()} className="btn-ghost">{user.photoAt ? ts.changePhoto : ts.addPhoto}</button>
          {user.photoAt && (
            <button type="button" disabled={busy} onClick={() => void set(null)} className="flex items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-muted hover:text-error"><Trash2 size={17} aria-hidden />{ts.removePhoto}</button>
          )}
          <p className="text-xs text-muted">{ts.photoAbout}</p>
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void set(f); }} />
      {error && <p className="mt-2 text-sm text-error" role="alert">{error}</p>}
    </div>
  );
}

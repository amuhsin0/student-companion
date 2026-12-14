'use client';

import { KeyRound, Trash2 } from 'lucide-react';
import { IconTile } from '@/components/ui';
import { useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { api, apiResponse } from '@/lib/auth';
import { messageOf } from '@/lib/planner';

/** Settings › Delete my account. The person types their email address to confirm. */
export function DeleteAccount({ email, hasPersonalSpace }: { email: string; hasPersonalSpace: boolean }) {
  const { signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  return (
    <section className="overflow-hidden rounded-2xl border border-error/30 bg-surface shadow-[var(--shadow-sm)] lg:col-span-2">
      <div className="flex items-start gap-3 border-b border-error/20 px-4 py-3">
        <IconTile icon={Trash2} tone="rose" size="sm" />
        <div>
          <h2 className="font-semibold text-ink">Delete my account</h2>
          <p className="mt-0.5 text-xs text-muted">Deletes your account and your data for good. It can’t be undone, so download your data first if you want a copy.</p>
        </div>
      </div>
      <div className="p-4">
        {!open ? (
          <button onClick={() => setOpen(true)} className="rounded-lg border border-error/40 px-3 py-1.5 text-sm font-medium text-error hover:bg-error/5">Delete my account…</button>
        ) : (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                await apiResponse('/me', { method: 'DELETE', body: JSON.stringify({ confirm: typed.trim() }) });
                await signOut();
              } catch (err) {
                setError(messageOf(err));
                setBusy(false);
              }
            }}
          >
            <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
              {hasPersonalSpace && <li>Your personal study space, with its courses, materials and files.</li>}
              <li>Your plan, notes, flashcards, quizzes, mistakes, progress, notifications and AI Tutor conversations.</li>
              <li>Your place in any university. Courses and materials you made for a university stay with it.</li>
              <li>Your sign-in on every device.</li>
            </ul>
            <div>
              <label htmlFor="confirm-email" className="block text-sm text-ink">Type <span className="font-medium">{email}</span> to confirm</label>
              <input id="confirm-email" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className="input mt-1 w-full max-w-sm" />
            </div>
            {error && <p className="text-sm text-error" role="alert">{error}</p>}
            <div className="flex gap-2">
              <button disabled={!matches || busy} className="rounded-xl bg-error-fill px-3 py-1.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40">
                {busy ? 'Deleting…' : 'Delete my account for good'}
              </button>
              <button type="button" onClick={() => { setOpen(false); setTyped(''); setError(null); }} className="btn-ghost px-3 py-1.5 text-sm">Cancel</button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

/** Platform Owners only: turn off someone's two-step sign-in when they lost their phone and recovery codes. */
export function ResetTwoStep() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <section className="overflow-hidden card">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <IconTile icon={KeyRound} tone="amber" size="sm" />
        <div>
          <h2 className="font-semibold text-ink">Reset someone’s two-step sign-in</h2>
          <p className="mt-0.5 text-xs text-muted">Platform Owners only. For a person who lost their phone and their recovery codes. Make sure it really is them first.</p>
        </div>
      </div>
      <form
        className="space-y-3 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setResult(null);
          try {
            await api('/platform/users/two-step/reset', { method: 'POST', body: JSON.stringify({ email: email.trim() }) });
            setResult({ ok: true, text: `Two-step sign-in is off for ${email.trim()}. They can set it up again in Settings.` });
            setEmail('');
          } catch (err) {
            setResult({ ok: false, text: messageOf(err) });
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <label htmlFor="reset-email" className="block text-sm text-ink">Their email address</label>
          <input id="reset-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input mt-1 w-full max-w-sm" />
        </div>
        <button disabled={busy || !email.includes('@')} className="btn-primary">{busy ? 'Resetting…' : 'Reset'}</button>
        {result && <p className={`text-sm ${result.ok ? 'text-success' : 'text-error'}`} role={result.ok ? 'status' : 'alert'}>{result.text}</p>}
      </form>
    </section>
  );
}

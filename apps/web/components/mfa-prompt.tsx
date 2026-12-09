'use client';

import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { onMfaRequired } from '@/lib/auth';
import { mfaApi } from '@/lib/mfa';
import { messageOf } from '@/lib/planner';

/** Asks for an authenticator code when an admin action needs one, then lets the action go ahead. */
export function MfaPrompt() {
  const dialog = useRef<HTMLDialogElement>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      onMfaRequired(
        () =>
          new Promise<boolean>((resolve) => {
            resolver.current = resolve;
            setCode('');
            setError(null);
            setRecovery(false);
            setEnabled(null);
            dialog.current?.showModal();
            mfaApi.status().then((s) => setEnabled(s.enabled)).catch(() => setEnabled(false));
          }),
      ),
    [],
  );

  const finish = (ok: boolean) => {
    const r = resolver.current;
    resolver.current = null;
    dialog.current?.close();
    r?.(ok);
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="mfa-title"
      onCancel={(e) => {
        e.preventDefault();
        finish(false);
      }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-6 text-ink shadow-xl backdrop:bg-black/40"
    >
      <div className="mb-3 flex items-center gap-2">
        <ShieldCheck size={20} className="text-blue" aria-hidden />
        <h2 id="mfa-title" className="font-semibold">Confirm it’s you</h2>
      </div>
      {enabled === null && <p className="text-sm text-muted" role="status">Loading…</p>}
      {enabled === false && (
        <>
          <p className="text-sm text-muted">Admin actions need two-step sign-in: a 6-digit code from an authenticator app on your phone. Set it up once in Settings; it takes a minute.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => finish(false)} className="btn-ghost px-3 py-1.5 text-sm">Not now</button>
            <Link href="/settings#two-step" onClick={() => finish(false)} className="btn-primary">Set it up</Link>
          </div>
        </>
      )}
      {enabled && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await mfaApi.verify(code);
              finish(true);
            } catch (err) {
              setError(messageOf(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label htmlFor="mfa-code" className="block text-sm text-muted">
            {recovery ? 'Enter one of your recovery codes. Each works once.' : 'Enter the 6-digit code from your authenticator app. You’ll stay confirmed until you sign out.'}
          </label>
          <input
            id="mfa-code"
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode={recovery ? 'text' : 'numeric'}
            autoComplete="one-time-code"
            maxLength={recovery ? 20 : 6}
            placeholder={recovery ? 'xxxxx-xxxxx' : '123456'}
            className="input mt-2 w-full text-center font-mono text-lg tracking-widest"
          />
          {error && <p className="mt-2 text-sm text-error" role="alert">{error}</p>}
          <button type="button" onClick={() => { setRecovery(!recovery); setCode(''); setError(null); }} className="mt-3 text-xs text-blue hover:underline">
            {recovery ? 'Use a code from the app instead' : 'Lost your phone? Use a recovery code'}
          </button>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => finish(false)} className="btn-ghost px-3 py-1.5 text-sm">Cancel</button>
            <button disabled={busy || code.trim().length < 6} className="btn-primary">{busy ? 'Checking…' : 'Confirm'}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}

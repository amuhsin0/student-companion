'use client';

import { ShieldCheck } from '@/components/icons';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { onMfaRequired } from '@/lib/auth';
import { mfaApi } from '@/lib/mfa';
import { useI18n } from './i18n-provider';
import { latinDigits } from '@/lib/i18n/format';

/** Asks for an authenticator code when an admin action needs one, then lets the action go ahead. */
export function MfaPrompt() {
  const { t, err } = useI18n();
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
      className="glass-float sheet-up m-auto w-[min(26rem,calc(100vw-2rem))] rounded-3xl p-6 text-ink"
    >
      <div className="mb-3 flex items-center gap-2">
        <ShieldCheck size={23} className="text-blue" aria-hidden />
        <h2 id="mfa-title" className="font-semibold">{t.mfa.title}</h2>
      </div>
      {enabled === null && <p className="text-sm text-muted" role="status">{t.common.loading}</p>}
      {enabled === false && (
        <>
          <p className="text-sm text-muted">{t.mfa.needSetup}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={() => finish(false)} className="btn-ghost px-3 py-1.5 text-sm">{t.common.notNow}</button>
            <Link href="/settings?box=security" onClick={() => finish(false)} className="btn-primary">{t.mfa.setUp}</Link>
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
            } catch (e2) {
              setError(err(e2));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label htmlFor="mfa-code" className="block text-sm text-muted">
            {recovery ? t.mfa.enterRecovery : t.mfa.enterCode}
          </label>
          <input
            id="mfa-code"
            autoFocus
            value={code}
            onChange={(e) => setCode(latinDigits(e.target.value))}
            inputMode={recovery ? 'text' : 'numeric'}
            autoComplete="one-time-code"
            maxLength={recovery ? 20 : 6}
            placeholder={recovery ? 'xxxxx-xxxxx' : '123456'}
            dir="ltr"
            className="input mt-2 w-full text-center font-mono text-lg tracking-[0.3em]"
          />
          {error && <p className="mt-2 text-sm text-error" role="alert">{error}</p>}
          <button type="button" onClick={() => { setRecovery(!recovery); setCode(''); setError(null); }} className="tap-more mt-3 text-xs text-blue hover:underline">
            {recovery ? t.mfa.useApp : t.mfa.useRecovery}
          </button>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => finish(false)} className="btn-ghost px-3 py-1.5 text-sm">{t.common.cancel}</button>
            <button disabled={busy || code.trim().length < 6} className="btn-primary">{busy ? t.common.checking : t.common.confirm}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}

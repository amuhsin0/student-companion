'use client';

import { Copy, Download, ShieldCheck, Smartphone } from 'lucide-react';
import { IconTile } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { latinDigits } from '@/lib/i18n/format';
import { mfaApi, type MfaSetup, type MfaStatus } from '@/lib/mfa';

/** Settings › Two-step sign-in: set up an authenticator app, recovery codes, turn it off. */
export function TwoStep({ isAdmin }: { isAdmin: boolean }) {
  const { t, plural, err } = useI18n();
  const ts = t.settings;
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [action, setAction] = useState<'recovery' | 'disable' | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => mfaApi.status().then(setStatus).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
      setCode('');
    } catch (e) {
      setError(err(e));
    } finally {
      setBusy(false);
    }
  };

  const codeField = (label: string) => (
    <div>
      <label htmlFor="two-step-code" className="block text-sm text-ink">{label}</label>
      <input
        id="two-step-code"
        dir="ltr"
        value={code}
        onChange={(e) => setCode(latinDigits(e.target.value))}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={20}
        placeholder="123456"
        className="input mt-1 w-40 text-center font-mono tracking-widest"
      />
    </div>
  );

  return (
    <section id="two-step" className="scroll-mt-6 overflow-hidden card">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <IconTile icon={ShieldCheck} tone="emerald" size="sm" />
        <div>
          <h2 className="font-semibold text-ink">{ts.twoStepTitle}</h2>
          <p className="mt-0.5 text-xs text-muted">
            {ts.twoStepHint} {isAdmin ? ts.twoStepAdmin : ts.twoStepStudent}
          </p>
        </div>
      </div>
      <div className="space-y-4 p-4">
        {!status && <p className="text-sm text-muted" role="status">{t.common.loading}</p>}

        {codes && (
          <div className="rounded-xl border border-warning/40 bg-warning/5 p-3">
            <p className="text-sm font-medium text-ink">{ts.saveCodesTitle}</p>
            <p className="mt-0.5 text-xs text-muted">{ts.saveCodesBody}</p>
            <ul dir="ltr" className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-sm text-ink">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => navigator.clipboard?.writeText(codes.join('\n'))} className="btn-ghost px-3 py-1.5 text-sm"><Copy size={14} aria-hidden />{ts.copy}</button>
              <button
                onClick={() => {
                  const url = URL.createObjectURL(new Blob([`${ts.codesFile}\n\n${codes.join('\n')}\n`], { type: 'text/plain' }));
                  Object.assign(document.createElement('a'), { href: url, download: 'student-companion-recovery-codes.txt' }).click();
                  setTimeout(() => URL.revokeObjectURL(url), 10_000);
                }}
                className="btn-ghost px-3 py-1.5 text-sm"
              >
                <Download size={14} aria-hidden />{ts.download}
              </button>
              <button onClick={() => setCodes(null)} className="btn-primary">{ts.savedThem}</button>
            </div>
          </div>
        )}

        {status && !status.enabled && !setup && (
          <button disabled={busy} onClick={() => run(async () => setSetup(await mfaApi.setup()))} className="btn-primary">
            <Smartphone size={15} aria-hidden />{ts.setUp}
          </button>
        )}

        {status && !status.enabled && setup && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const r = await mfaApi.confirm(code.trim());
                setCodes(r.recoveryCodes);
                setSetup(null);
                await load();
              });
            }}
          >
            <ol className="list-decimal space-y-1 ps-5 text-sm text-ink">
              {ts.steps.map((s) => <li key={s}>{s}</li>)}
            </ol>
            <div className="flex flex-wrap items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(setup.qrSvg)}`} alt={ts.qrAlt} width={160} height={160} className="rounded-lg border border-line bg-white p-1" />
              <div className="min-w-0 text-sm">
                <p className="text-muted">{ts.key}</p>
                <p dir="ltr" className="break-all font-mono text-ink">{setup.secret}</p>
                <a href={setup.otpauthUrl} className="mt-2 inline-block text-xs text-blue hover:underline">{ts.openInApp}</a>
              </div>
            </div>
            {codeField(ts.codeFromApp)}
            <div className="flex gap-2">
              <button disabled={busy || code.trim().length < 6} className="btn-primary">{busy ? t.common.checking : ts.turnOn}</button>
              <button type="button" onClick={() => { setSetup(null); setCode(''); setError(null); }} className="btn-ghost px-3 py-1.5 text-sm">{t.common.cancel}</button>
            </div>
          </form>
        )}

        {status?.enabled && (
          <>
            <p className="text-sm text-ink">
              <span className="font-medium text-success">{ts.on}</span> {plural(ts.codesLeft, status.recoveryCodesLeft)}
              {status.thisSession ? ` ${ts.thisSession}` : ''}
            </p>
            {!action ? (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => { setAction('recovery'); setError(null); }} className="btn-ghost px-3 py-1.5 text-sm">{ts.newCodes}</button>
                <button onClick={() => { setAction('disable'); setError(null); }} className="btn-ghost px-3 py-1.5 text-sm">{ts.turnOff}</button>
              </div>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(async () => {
                    if (action === 'recovery') setCodes((await mfaApi.newRecoveryCodes(code.trim())).recoveryCodes);
                    else await mfaApi.disable(code.trim());
                    setAction(null);
                    await load();
                  });
                }}
              >
                {codeField(action === 'recovery' ? ts.codeRecovery : isAdmin ? ts.codeDisableAdmin : ts.codeDisable)}
                <div className="flex gap-2">
                  <button disabled={busy || code.trim().length < 6} className="btn-primary">{action === 'recovery' ? ts.makeCodes : ts.turnOff}</button>
                  <button type="button" onClick={() => { setAction(null); setCode(''); setError(null); }} className="btn-ghost px-3 py-1.5 text-sm">{t.common.cancel}</button>
                </div>
              </form>
            )}
          </>
        )}
        {error && <p className="text-sm text-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}

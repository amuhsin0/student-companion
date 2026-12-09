'use client';

import { Copy, Download, ShieldCheck, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { mfaApi, type MfaSetup, type MfaStatus } from '@/lib/mfa';
import { messageOf } from '@/lib/planner';

/** Settings › Two-step sign-in: set up an authenticator app, recovery codes, turn it off. */
export function TwoStep({ isAdmin }: { isAdmin: boolean }) {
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
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const codeField = (label: string) => (
    <div>
      <label htmlFor="two-step-code" className="block text-sm text-ink">{label}</label>
      <input
        id="two-step-code"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={20}
        placeholder="123456"
        className="input mt-1 w-40 text-center font-mono tracking-widest"
      />
    </div>
  );

  return (
    <section id="two-step" className="scroll-mt-6 overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <ShieldCheck size={17} className="mt-0.5 text-blue" aria-hidden />
        <div>
          <h2 className="font-semibold text-ink">Two-step sign-in</h2>
          <p className="mt-0.5 text-xs text-muted">
            A 6-digit code from an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.
            {isAdmin ? ' Admin actions need it.' : ' Optional for students; admins need it.'}
          </p>
        </div>
      </div>
      <div className="space-y-4 p-4">
        {!status && <p className="text-sm text-muted" role="status">Loading…</p>}

        {codes && (
          <div className="rounded-xl border border-warning/40 bg-warning/5 p-3">
            <p className="text-sm font-medium text-ink">Save your recovery codes</p>
            <p className="mt-0.5 text-xs text-muted">If you lose your phone, each of these lets you in once. They won’t be shown again.</p>
            <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-sm text-ink">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => navigator.clipboard?.writeText(codes.join('\n'))} className="btn-ghost px-3 py-1.5 text-sm"><Copy size={14} aria-hidden />Copy</button>
              <button
                onClick={() => {
                  const url = URL.createObjectURL(new Blob([`Student Companion recovery codes\nEach works once.\n\n${codes.join('\n')}\n`], { type: 'text/plain' }));
                  Object.assign(document.createElement('a'), { href: url, download: 'student-companion-recovery-codes.txt' }).click();
                  setTimeout(() => URL.revokeObjectURL(url), 10_000);
                }}
                className="btn-ghost px-3 py-1.5 text-sm"
              >
                <Download size={14} aria-hidden />Download
              </button>
              <button onClick={() => setCodes(null)} className="btn-primary">I’ve saved them</button>
            </div>
          </div>
        )}

        {status && !status.enabled && !setup && (
          <button disabled={busy} onClick={() => run(async () => setSetup(await mfaApi.setup()))} className="btn-primary">
            <Smartphone size={15} aria-hidden />Set up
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
            <ol className="list-decimal space-y-1 pl-5 text-sm text-ink">
              <li>Open your authenticator app and add an account.</li>
              <li>Scan this QR code, or type the key below.</li>
              <li>Enter the 6-digit code the app shows.</li>
            </ol>
            <div className="flex flex-wrap items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(setup.qrSvg)}`} alt="QR code to add Student Companion to an authenticator app" width={160} height={160} className="rounded-lg border border-line bg-white p-1" />
              <div className="min-w-0 text-sm">
                <p className="text-muted">Key</p>
                <p className="break-all font-mono text-ink">{setup.secret}</p>
                <a href={setup.otpauthUrl} className="mt-2 inline-block text-xs text-blue hover:underline">On this phone? Open in the authenticator app</a>
              </div>
            </div>
            {codeField('Code from the app')}
            <div className="flex gap-2">
              <button disabled={busy || code.trim().length < 6} className="btn-primary">{busy ? 'Checking…' : 'Turn on'}</button>
              <button type="button" onClick={() => { setSetup(null); setCode(''); setError(null); }} className="btn-ghost px-3 py-1.5 text-sm">Cancel</button>
            </div>
          </form>
        )}

        {status?.enabled && (
          <>
            <p className="text-sm text-ink">
              <span className="font-medium text-success">On.</span> {status.recoveryCodesLeft} recovery code{status.recoveryCodesLeft === 1 ? '' : 's'} left.
              {status.thisSession ? ' Confirmed on this device until you sign out.' : ''}
            </p>
            {!action ? (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => { setAction('recovery'); setError(null); }} className="btn-ghost px-3 py-1.5 text-sm">New recovery codes</button>
                <button onClick={() => { setAction('disable'); setError(null); }} className="btn-ghost px-3 py-1.5 text-sm">Turn off</button>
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
                {codeField(action === 'recovery' ? 'Code from the app (your old recovery codes will stop working)' : `Code from the app or a recovery code${isAdmin ? '. Admin actions will be locked until you set it up again.' : ''}`)}
                <div className="flex gap-2">
                  <button disabled={busy || code.trim().length < 6} className="btn-primary">{action === 'recovery' ? 'Make new codes' : 'Turn off'}</button>
                  <button type="button" onClick={() => { setAction(null); setCode(''); setError(null); }} className="btn-ghost px-3 py-1.5 text-sm">Cancel</button>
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

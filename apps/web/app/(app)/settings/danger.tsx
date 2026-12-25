'use client';

import { KeyRound, Trash2 } from '@/components/icons';
import { IconTile, PanelHead } from '@/components/ui';
import { useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { useI18n } from '@/components/i18n-provider';
import { api, apiResponse } from '@/lib/auth';
import { rich } from '@/lib/i18n/rich';

/** Settings › Delete my account. The person types their email address to confirm. */
export function DeleteAccount({ email, hasPersonalSpace }: { email: string; hasPersonalSpace: boolean }) {
  const { t, err } = useI18n();
  const ts = t.settings;
  const { signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  return (
    <section data-thing="set-delete" className="card overflow-hidden outline outline-1 -outline-offset-1 outline-error/40 lg:col-span-2">
      <div className="flex items-start gap-3 px-5 pt-5">
        <IconTile icon={Trash2} tone="rose" size="sm" />
        <div>
          <h2 className="text-md font-bold text-ink">{ts.deleteTitle}</h2>
          <p className="mt-0.5 text-xs text-muted">{ts.deleteHint}</p>
        </div>
      </div>
      <div className="px-5 pb-5 pt-4">
        {!open ? (
          <button onClick={() => setOpen(true)} className="rounded-lg border border-error/40 px-3 py-1.5 text-sm font-medium text-error hover:bg-error/5">{ts.deleteOpen}</button>
        ) : (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                await apiResponse('/me', { method: 'DELETE', body: JSON.stringify({ confirm: typed.trim() }) });
                // The account is gone: files still waiting to upload go with it, without asking.
                await signOut({ force: true });
              } catch (e) {
                setError(err(e));
                setBusy(false);
              }
            }}
          >
            <ul className="list-disc space-y-1 ps-5 text-sm text-ink">
              {hasPersonalSpace && <li>{ts.deletePersonal}</li>}
              <li>{ts.deleteStudy}</li>
              <li>{ts.deleteUniversity}</li>
              <li>{ts.deleteSessions}</li>
            </ul>
            <div>
              <label htmlFor="confirm-email" className="block text-sm text-ink">{rich(ts.typeToConfirm, { email: <bdi className="font-medium">{email}</bdi> })}</label>
              <input id="confirm-email" dir="ltr" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className="input mt-1 w-full max-w-sm" />
            </div>
            {error && <p className="text-sm text-error" role="alert">{error}</p>}
            <div className="flex gap-2">
              <button disabled={!matches || busy} className="rounded-xl bg-error-fill px-3 py-1.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40">
                {busy ? t.common.deleting : ts.deleteForGood}
              </button>
              <button type="button" onClick={() => { setOpen(false); setTyped(''); setError(null); }} className="btn-ghost px-3 py-1.5 text-sm">{t.common.cancel}</button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

/** Platform Owners only: turn off someone's two-step sign-in when they lost their phone and recovery codes. */
export function ResetTwoStep() {
  const { t, fill, err } = useI18n();
  const ts = t.settings;
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <section className="overflow-hidden card">
      <PanelHead thing="set-reset" icon={KeyRound} tone="rose" title={ts.resetTitle} hint={ts.resetHint} className="px-5 pt-5" />
      <form
        className="space-y-3 px-5 pb-5 pt-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setResult(null);
          try {
            await api('/platform/users/two-step/reset', { method: 'POST', body: JSON.stringify({ email: email.trim() }) });
            setResult({ ok: true, text: fill(ts.resetDone, { email: email.trim() }) });
            setEmail('');
          } catch (e) {
            setResult({ ok: false, text: err(e) });
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <label htmlFor="reset-email" className="block text-sm text-ink">{ts.theirEmail}</label>
          <input id="reset-email" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} className="input mt-1 w-full max-w-sm" />
        </div>
        <button disabled={busy || !email.includes('@')} className="btn-primary">{busy ? ts.resetting : ts.reset}</button>
        {result && <p className={`text-sm ${result.ok ? 'text-success' : 'text-error'}`} role={result.ok ? 'status' : 'alert'}>{result.text}</p>}
      </form>
    </section>
  );
}

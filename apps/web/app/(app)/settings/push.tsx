'use client';

import { BellRing } from 'lucide-react';
import { PanelHead } from '@/components/ui';
import { useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { pushState, turnPushOff, turnPushOn, type PushState } from '@/lib/push';

/** Settings › Phone notifications: Web Push on this device. Which kinds arrive follows the Notifications card. */
export function PushCard() {
  const { t, fill, err } = useI18n();
  const ts = t.settings;
  const [state, setState] = useState<PushState>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    pushState().then(setState).catch(() => setState('unsupported'));
  }, []);

  const run = async (f: () => Promise<PushState>) => {
    setBusy(true);
    setError(null);
    try {
      setState(await f());
    } catch (e) {
      // Errors from the browser itself (for example its push service refusing) carry their own reason.
      setError(e instanceof DOMException ? fill(ts.pushBrowserError, { reason: `${e.name}: ${e.message}` }) : err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="overflow-hidden card">
      <PanelHead icon={BellRing} title={ts.pushTitle} hint={ts.pushHint} className="px-5 pt-5" />
      <div className="space-y-3 px-5 pb-5 pt-4">
        {state === 'loading' ? (
          <p className="text-sm text-muted" role="status">{t.common.loading}</p>
        ) : (
          <p className="text-sm text-ink">{ts.pushStates[state]}</p>
        )}
        {state === 'off' && (
          <button disabled={busy} onClick={() => run(turnPushOn)} className="btn-primary">
            {busy ? ts.turningOn : ts.turnOnPush}
          </button>
        )}
        {state === 'on' && (
          <button disabled={busy} onClick={() => run(turnPushOff)} className="btn-ghost px-3 py-1.5 text-sm">
            {busy ? ts.turningOff : ts.turnOffPush}
          </button>
        )}
        {error && <p className="text-xs text-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}

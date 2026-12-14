'use client';

import { BellRing } from 'lucide-react';
import { useEffect, useState } from 'react';
import { messageOf } from '@/lib/planner';
import { pushState, turnPushOff, turnPushOn, type PushState } from '@/lib/push';

const ABOUT: Record<PushState, string> = {
  loading: '',
  unsupported: 'This browser can’t show notifications. On an iPhone or iPad, add ZANORA to your Home Screen first (Share › Add to Home Screen), then open it from there.',
  'not-set-up': 'Notifications on your phone aren’t switched on for this site yet.',
  blocked: 'Notifications are blocked for this site. Allow them in your browser’s or phone’s settings for this site, then come back here.',
  on: 'On for this device. Reminders, announcements and course changes pop up even when the app is closed.',
  off: 'Get reminders, announcements and course changes on this device, even when the app is closed.',
};

/** Settings › Phone notifications: Web Push on this device. Which kinds arrive follows the Notifications card. */
export function PushCard() {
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
      setError(e instanceof DOMException ? `Your browser could not turn on notifications (${e.name}: ${e.message}).` : messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <BellRing size={17} className="mt-0.5 text-blue" aria-hidden />
        <div>
          <h2 className="font-semibold text-ink">Phone notifications</h2>
          <p className="mt-0.5 text-xs text-muted">For this phone or computer only. Turn it on on each device you use.</p>
        </div>
      </div>
      <div className="space-y-3 p-4">
        {state === 'loading' ? (
          <p className="text-sm text-muted" role="status">Loading…</p>
        ) : (
          <p className="text-sm text-ink">{ABOUT[state]}</p>
        )}
        {state === 'off' && (
          <button disabled={busy} onClick={() => run(turnPushOn)} className="btn-primary">
            {busy ? 'Turning on…' : 'Turn on notifications'}
          </button>
        )}
        {state === 'on' && (
          <button disabled={busy} onClick={() => run(turnPushOff)} className="btn-ghost px-3 py-1.5 text-sm">
            {busy ? 'Turning off…' : 'Turn off on this device'}
          </button>
        )}
        {error && <p className="text-xs text-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}

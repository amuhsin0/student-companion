'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { appAnswer, pushState, turnPushOff, turnPushOn, type PushState } from './push';

/** Notifications on this phone or computer: whether they are on, and turning them on and off. */
export function usePush() {
  const { t, fill, err } = useI18n();
  const tp = t.notifications.prefs;
  const [state, setState] = useState<PushState>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Counts the tries: an answer to an earlier one is not waited for any more.
  const turn = useRef(0);
  const waiting = useRef(false);

  useEffect(() => {
    let last = 0;
    const look = () => {
      last = Date.now();
      pushState().then((s) => {
        if (waiting.current) return;
        setState(s);
        if (s === 'on') setError(null);
      }).catch(() => {}); // Not known without internet: nothing is said until it is back.
    };
    look();
    // Back from the phone's settings, say, where it may have been changed.
    const back = () => {
      if (document.visibilityState === 'visible' && !waiting.current && Date.now() - last > 3000) look();
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    window.addEventListener('online', look);
    return () => {
      turn.current++;
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
      window.removeEventListener('online', look);
    };
  }, []);

  const run = useCallback(async (f: () => Promise<PushState>) => {
    const mine = ++turn.current;
    const gone = () => turn.current !== mine;
    setBusy(true);
    setError(null);
    try {
      const s = await f();
      if (gone()) return;
      setState(s);
      if (s !== 'asking') return;
      // The button works again meanwhile, in case nothing opened.
      setBusy(false);
      waiting.current = true;
      const answer = await appAnswer(gone);
      if (gone()) return;
      waiting.current = false;
      setState(answer);
      if (answer !== 'on') setError(tp.appNotYet);
    } catch (e) {
      if (gone()) return;
      waiting.current = false;
      // Errors from the browser itself (its push service refusing, for example) carry their own reason.
      setError(e instanceof DOMException ? fill(tp.browserError, { reason: `${e.name}: ${e.message}` }) : err(e));
    } finally {
      if (!gone()) setBusy(false);
    }
  }, [err, fill, tp]);

  const { study, exam, assignment, course } = t.notifications.kinds;
  const turnOn = () => run(() => turnPushOn({ study, exam, assignment, course }));
  return { state, busy, error, turnOn, turnOff: () => run(turnPushOff) };
}

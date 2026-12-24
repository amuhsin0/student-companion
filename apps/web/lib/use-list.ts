'use client';

import { type DependencyList, useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';

/**
 * A list from the server. While it is null it is still loading, or `failed` says why it could not be loaded: an empty list is
 * only ever a list that is really empty. A list that is already showing stays when loading it again fails.
 */
export function useList<T>(load: () => Promise<T[]>, deps: DependencyList) {
  const { err } = useI18n();
  const [list, setList] = useState<T[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let current = true;
    load().then(
      (l) => { if (current) { setList(l); setFailed(null); } },
      (e) => { if (current) setFailed(err(e)); },
    );
    return () => { current = false; };
  }, [...deps, again]); // eslint-disable-line react-hooks/exhaustive-deps
  const retry = useCallback(() => { setFailed(null); setAgain((n) => n + 1); }, []);
  return { list, setList, failed, retry };
}

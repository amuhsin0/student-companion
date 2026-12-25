'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { find, type Target } from '@/lib/find';
import { openAlarms, openFocus } from '@/lib/focus';
import { currentUniversity } from '@/lib/me';
import { announceUnreadChange, notificationsApi } from '@/lib/notifications';
import { plannerApi } from '@/lib/planner';
import { refreshAppPush } from '@/lib/push';
import { openSearch } from '@/lib/search-state';

const ZONE_KEY = 'sc:zone-set';

const at = (target: Target) => () => find(target);
/** What the widgets on the Home screen open (android/native/Widgets.java): /dashboard?open=search, say. Only these. */
const OPENS: Record<string, () => void> = {
  search: openSearch,
  timer: () => openFocus(),
  alarm: () => openAlarms(),
  review: at({ page: 'library', tab: 'review' }),
  notes: at({ page: 'library', tab: 'notes' }),
  exams: at({ page: 'planner', setup: 'deadlines' }),
};

/** Small things done quietly when the app opens, whichever screen it opens on. */
export function AppStart() {
  const path = usePathname();

  // Reminders come at the right hour only when the server knows where the person is, so a new account takes this device's
  // time zone. Remembered here, so it is asked once.
  useEffect(() => {
    void (async () => {
      const uni = await currentUniversity();
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!uni || !zone || zone === 'UTC' || localStorage.getItem(ZONE_KEY) === uni) return;
      const { timezone } = await notificationsApi(uni).prefs();
      if (timezone === 'UTC') await plannerApi(uni).settings({ timezone: zone });
      localStorage.setItem(ZONE_KEY, uni);
    })().catch(() => {});
  }, []);

  useEffect(() => void refreshAppPush().catch(() => {}), []);

  // Opened by tapping a notification: it has been read. The address carries which (see public/sw.js).
  useEffect(() => {
    const url = new URL(window.location.href);
    const ids = url.searchParams.get('notified')?.split(',').filter((x) => /^[\da-f-]{36}$/i.test(x)).slice(0, 20);
    if (!ids) return;
    url.searchParams.delete('notified');
    window.history.replaceState(window.history.state, '', url);
    void (async () => {
      const uni = await currentUniversity();
      if (!uni) return;
      const client = notificationsApi(uni);
      await Promise.allSettled(ids.map((id) => client.read(id)));
      announceUnreadChange();
    })();
  }, [path]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const what = url.searchParams.get('open');
    if (what === null) return;
    url.searchParams.delete('open');
    window.history.replaceState(window.history.state, '', url);
    if (Object.hasOwn(OPENS, what)) OPENS[what]!();
  }, [path]);

  return null;
}

'use client';

import { Bell, BellOff, CheckCheck, Mail, MailOpen, X } from '@/components/icons';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { NotificationSettings } from '@/components/notification-settings';
import { EmptyState, ErrorNote, IconTile, LoadingBlock, PageHeader, PanelHead, Segmented, Skeleton } from '@/components/ui';
import { celebrate } from '@/lib/celebrate';
import { dirOf } from '@/lib/i18n/format';
import { useSynced } from '@/lib/changes';
import { currentUniversity } from '@/lib/me';
import { NOTIFICATION_LOOK } from '@/components/notification-look';
import { announceUnreadChange, notificationsApi, type AppNotification } from '@/lib/notifications';

const PAGE = 30;
type Group = 'today' | 'yesterday' | 'earlier';
// A YYYY-MM-DD key in the device's time zone, only for comparing days.
const dayKey = (d: Date) => d.toLocaleDateString('en-CA');
function groupOf(iso: string): Group {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (dayKey(d) === dayKey(today)) return 'today';
  if (dayKey(d) === dayKey(yesterday)) return 'yesterday';
  return 'earlier';
}

export default function NotificationsPage() {
  const { t } = useI18n();
  const tn = t.notifications;
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => { currentUniversity().then(setUni); }, []);
  return (
    <>
      <PageHeader icon={Bell} tone="rose" title={t.nav.items.notifications.label} subtitle={tn.subtitle} />
      {uni === undefined ? (
        <LoadingBlock label={tn.loading} rows={4} />
      ) : uni === null ? (
        <EmptyState title={tn.noUniTitle} body={tn.noUniBody} />
      ) : (
        <Inbox uni={uni} />
      )}
    </>
  );
}

function Inbox({ uni }: { uni: string }) {
  const { t, fill, plural, date, err } = useI18n();
  const tn = t.notifications;
  const ago = (iso: string) => {
    const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
    if (mins < 1) return tn.justNow;
    if (mins < 60) return plural(tn.minAgo, mins);
    const h = Math.round(mins / 60);
    if (h < 24) return plural(tn.hAgo, h);
    return date(iso, { day: 'numeric', month: 'short' });
  };
  const client = useMemo(() => notificationsApi(uni), [uni]);
  const router = useRouter();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState(false);
  useEffect(() => { client.prefs().then((p) => setOff(!p.enabled)).catch(() => {}); }, [client]);

  const load = useCallback(async () => {
    try {
      const rows = await client.list({ unread: unreadOnly, limit: PAGE });
      setItems(rows);
      setMore(rows.length === PAGE);
      setError(null);
    } catch (e) {
      setError(err(e));
    }
  }, [client, unreadOnly, err]);
  useEffect(() => { void load(); }, [load]);
  useSynced(() => { void load(); announceUnreadChange(); });

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      announceUnreadChange();
    } catch (e) {
      setError(err(e));
    }
  };
  const setRead = (n: AppNotification, read: boolean) =>
    act(async () => {
      const r = await client.read(n.id, read);
      setItems((xs) => (unreadOnly && read ? xs?.filter((x) => x.id !== n.id) : xs?.map((x) => (x.id === n.id ? { ...x, ...r } : x))) ?? null);
    });
  const open = async (n: AppNotification) => {
    if (!n.read) await setRead(n, true);
    if (n.link) router.push(n.link);
  };
  const remove = (n: AppNotification) => act(async () => { await client.remove(n.id); setItems((xs) => xs?.filter((x) => x.id !== n.id) ?? null); });
  const readAll = (el: HTMLElement) => act(async () => {
    await client.readAll();
    celebrate(el, { count: 14, power: 0.6 });
    await load();
  });
  const loadMore = async () => {
    const last = items?.at(-1);
    if (!last) return;
    try {
      const rows = await client.list({ unread: unreadOnly, limit: PAGE, before: last.createdAt });
      setItems((xs) => [...(xs ?? []), ...rows.filter((r) => !xs?.some((x) => x.id === r.id))]);
      setMore(rows.length === PAGE);
    } catch (e) {
      setError(err(e));
    }
  };

  const groups = useMemo(() => {
    const out: { label: Group; rows: AppNotification[] }[] = [];
    for (const n of items ?? []) {
      const label = groupOf(n.createdAt);
      const g = out.at(-1);
      if (g?.label === label) g.rows.push(n);
      else out.push({ label, rows: [n] });
    }
    return out;
  }, [items]);
  const unread = items?.filter((n) => !n.read).length ?? 0;

  return (
    <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-3">
      <section className="min-w-0 overflow-hidden card lg:col-span-2">
        <PanelHead icon={Bell} tone="rose" title={t.nav.items.notifications.label} aside={unread ? plural(tn.unreadCount, unread) : undefined} className="px-5 pt-5" />
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-1 pt-3">
          <Segmented
            size="sm"
            label={tn.show}
            value={unreadOnly ? 'unread' : 'all'}
            onChange={(v) => { setItems(null); setUnreadOnly(v === 'unread'); }}
            options={[{ id: 'all', label: tn.all }, { id: 'unread', label: tn.unread, count: unreadOnly ? undefined : unread, alert: true }]}
          />
          <button type="button" onClick={(e) => readAll(e.currentTarget)} disabled={!unread} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-blue transition-colors hover:bg-blue-pale disabled:bg-transparent disabled:text-muted">
            <CheckCheck size={17} aria-hidden />{tn.markAllRead}
          </button>
        </div>
        {off && (
          <p className="mx-4 mt-3 flex items-center gap-2 rounded-xl border border-line bg-bg-subtle px-3 py-2 text-xs text-muted">
            <BellOff size={17} aria-hidden className="shrink-0" />{tn.offNote}
          </p>
        )}
        {error && <div className="px-5 pt-3"><ErrorNote text={error} onRetry={() => void load()} /></div>}
        {items === null ? (
          <div role="status" className="space-y-3 p-5">
            <span className="sr-only">{tn.loading}</span>
            {[0, 1, 2].map((i) => <div key={i} className="flex gap-3"><Skeleton className="size-9 shrink-0 rounded-xl" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/2" /></div></div>)}
          </div>
        ) : !items.length ? (
          <EmptyState compact title={unreadOnly ? tn.noUnreadTitle : tn.caughtUpTitle} body={unreadOnly ? tn.noUnreadBody : tn.caughtUpBody} />
        ) : (
          groups.map((g) => (
            <div key={g.label}>
              <h3 className="px-5 pb-2 pt-4 text-2xs font-bold uppercase tracking-wider text-muted">{tn.groups[g.label]}</h3>
              <ul className="space-y-2 px-4 pb-2">
                {g.rows.map((n, i) => {
                  return (
                    <li key={n.id} className={`list-row msg-in relative items-start py-3 ${n.read ? '!bg-transparent' : '!border-blue/30 !bg-blue-pale/50'}`} style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}>
                      <IconTile {...NOTIFICATION_LOOK[n.kind]} size="sm" className={n.read ? 'opacity-60 saturate-50' : ''} />
                      <button type="button" onClick={() => open(n)} className="min-w-0 flex-1 text-start">
                        <p dir={dirOf(n.title)} className={`text-sm text-ink ${n.read ? '' : 'font-semibold'}`}>
                          {n.title}
                          {!n.read && <span className="sr-only">{tn.unreadSr}</span>}
                        </p>
                        {n.body && <p dir={dirOf(n.body)} className="mt-0.5 line-clamp-4 whitespace-pre-wrap text-sm text-muted">{n.body}</p>}
                        <p className="mt-1 text-xs text-muted">
                          {n.urgent && !n.read && <><span className="font-semibold text-error">{tn.important}</span>{t.common.dot}</>}
                          {tn.kinds[n.kind]}{t.common.dot}{ago(n.createdAt)}
                        </p>
                      </button>
                      <div className="-me-1 flex shrink-0 items-center max-[359px]:-me-2 max-[359px]:flex-col">
                        <button type="button" onClick={() => setRead(n, !n.read)} title={n.read ? tn.markUnread : tn.markRead} aria-label={fill(n.read ? tn.markUnreadAria : tn.markReadAria, { title: n.title })} className="rounded-lg p-2 text-muted transition-colors hover:bg-surface hover:text-ink">
                          {n.read ? <Mail size={18} aria-hidden /> : <MailOpen size={18} aria-hidden />}
                        </button>
                        <button type="button" title={t.common.remove} aria-label={fill(tn.deleteAria, { title: n.title })} onClick={() => remove(n)} className="rounded-lg p-2 text-muted transition-colors hover:bg-error/10 hover:text-error">
                          <X size={18} aria-hidden />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
        {more && (
          <div className="px-5 py-4 text-center">
            <button type="button" onClick={loadMore} className="btn-ghost">{tn.showOlder}</button>
          </div>
        )}
      </section>
      <NotificationSettings uni={uni} onSaved={(p) => { setOff(!p.enabled); void load(); }} />
    </div>
  );
}


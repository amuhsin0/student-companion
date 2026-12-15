'use client';

import { AlertTriangle, Bell, Bot, CalendarClock, CheckCheck, GraduationCap, Mail, MailOpen, Megaphone, PenLine, SlidersHorizontal, Trash2, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { EmptyState, ErrorNote, IconTile, LoadingBlock, PageHeader, Segmented, Skeleton, type Tone } from '@/components/ui';
import { celebrate } from '@/lib/celebrate';
import { currentUniversity } from '@/lib/me';
import {
  announceUnreadChange, notificationsApi,
  type AppNotification, type NotificationKind, type NotificationPrefs,
} from '@/lib/notifications';

const PAGE = 30;
const ICON: Record<NotificationKind, { icon: LucideIcon; tone: Tone }> = {
  announcement: { icon: Megaphone, tone: 'blue' },
  course_change: { icon: PenLine, tone: 'indigo' },
  enrolled: { icon: GraduationCap, tone: 'emerald' },
  deadline: { icon: CalendarClock, tone: 'amber' },
  at_risk: { icon: AlertTriangle, tone: 'rose' },
  ai_budget: { icon: Bot, tone: 'violet' },
};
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
      setItems((xs) => (unreadOnly && read ? xs?.filter((x) => x.id !== n.id) : xs?.map((x) => (x.id === n.id ? r : x))) ?? null);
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <Segmented
            size="sm"
            label={tn.show}
            value={unreadOnly ? 'unread' : 'all'}
            onChange={(v) => { setItems(null); setUnreadOnly(v === 'unread'); }}
            options={[{ id: 'all', label: tn.all }, { id: 'unread', label: tn.unread, count: unreadOnly ? undefined : unread, alert: true }]}
          />
          <button type="button" onClick={(e) => readAll(e.currentTarget)} disabled={!unread} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-blue transition-colors hover:bg-blue-pale disabled:bg-transparent disabled:text-muted">
            <CheckCheck size={14} aria-hidden />{tn.markAllRead}
          </button>
        </div>
        {error && <div className="border-b border-line p-3"><ErrorNote text={error} onRetry={() => void load()} /></div>}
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
              <h2 className="border-b border-line bg-bg-subtle/70 px-5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">{tn.groups[g.label]}</h2>
              <ul className="divide-y divide-line">
                {g.rows.map((n, i) => {
                  const { icon, tone } = ICON[n.kind];
                  return (
                    <li key={n.id} className={`msg-in group relative flex items-start gap-3 px-4 py-3.5 transition-colors sm:px-5 ${n.read ? 'hover:bg-bg-subtle/60' : 'bg-blue-pale/40 hover:bg-blue-pale/60'}`} style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}>
                      {!n.read && <span aria-hidden className="tone-navy absolute inset-y-2 start-0 w-1 rounded-e-full" />}
                      <IconTile icon={icon} tone={tone} size="sm" className={n.read ? 'opacity-70 saturate-50' : ''} />
                      <button type="button" onClick={() => open(n)} className="min-w-0 flex-1 text-start">
                        <p dir="auto" className={`text-sm text-ink ${n.read ? '' : 'font-semibold'}`}>
                          {!n.read && <span className="pulse-dot me-1.5 inline-block size-2 rounded-full bg-blue align-middle" aria-hidden />}
                          {n.title}
                          {!n.read && <span className="sr-only">{tn.unreadSr}</span>}
                        </p>
                        {n.body && <p dir="auto" className="mt-0.5 whitespace-pre-wrap text-sm text-muted">{n.body}</p>}
                        <p className="mt-1 text-xs text-muted">{tn.kinds[n.kind].label}{t.common.dot}{ago(n.createdAt)}</p>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button type="button" onClick={() => setRead(n, !n.read)} aria-label={fill(n.read ? tn.markUnreadAria : tn.markReadAria, { title: n.title })} className="inline-flex items-center gap-1 rounded-lg p-1.5 text-xs font-medium text-muted transition-colors hover:bg-surface hover:text-ink sm:px-2 sm:py-1">
                          {n.read ? <Mail size={14} aria-hidden /> : <MailOpen size={14} aria-hidden />}
                          <span className="hidden sm:inline">{n.read ? tn.markUnread : tn.markRead}</span>
                        </button>
                        <button type="button" aria-label={fill(tn.deleteAria, { title: n.title })} onClick={() => remove(n)} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error">
                          <Trash2 size={14} aria-hidden />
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
          <div className="border-t border-line px-5 py-3 text-center">
            <button type="button" onClick={loadMore} className="btn-ghost">{tn.showOlder}</button>
          </div>
        )}
      </section>
      <Preferences client={client} onChange={load} />
    </div>
  );
}

function Preferences({ client, onChange }: { client: ReturnType<typeof notificationsApi>; onChange: () => void }) {
  const { t, err } = useI18n();
  const tn = t.notifications;
  const [p, setP] = useState<NotificationPrefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { client.prefs().then(setP).catch((e) => setError(err(e))); }, [client, err]);

  const toggle = async (k: NotificationKind) => {
    if (!p) return;
    const muted = p.muted.includes(k) ? p.muted.filter((m) => m !== k) : [...p.muted, k];
    setP({ ...p, muted });
    try {
      setP(await client.setPrefs(muted));
      announceUnreadChange();
      onChange();
    } catch (e) {
      setError(err(e));
    }
  };

  return (
    <section className="h-fit min-w-0 overflow-hidden card">
      <div className="flex items-start gap-3 border-b border-line px-5 py-3">
        <IconTile icon={SlidersHorizontal} tone="slate" size="sm" />
        <div>
          <h2 className="font-semibold text-ink">{tn.prefsTitle}</h2>
          <p className="mt-0.5 text-xs text-muted">{tn.prefsSub}</p>
        </div>
      </div>
      {error && <div className="p-3"><ErrorNote text={error} /></div>}
      {!p && !error && <div role="status" className="space-y-3 p-5"><span className="sr-only">{t.common.loading}</span><Skeleton className="h-8" /><Skeleton className="h-8" /><Skeleton className="h-8" /></div>}
      <ul className="divide-y divide-line">
        {(p?.kinds ?? []).map((k) => {
          const on = !p!.muted.includes(k);
          const { icon, tone } = ICON[k];
          return (
            <li key={k} className="flex items-start gap-3 px-5 py-3">
              <IconTile icon={icon} tone={tone} size="sm" className={on ? '' : 'opacity-50 saturate-0'} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink" id={`pref-${k}`}>{tn.kinds[k].label}</p>
                <p className="text-xs text-muted">{tn.kinds[k].about}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={tn.kinds[k].label}
                onClick={() => toggle(k)}
                className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors duration-300 ${on ? 'bg-blue-fill' : 'bg-line'}`}
              >
                <span className={`absolute start-0.5 top-0.5 size-5 rounded-full bg-white shadow-md transition-transform duration-300 [transition-timing-function:cubic-bezier(0.34,1.4,0.64,1)] ${on ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'}`} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

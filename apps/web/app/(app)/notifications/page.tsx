'use client';

import { AlertTriangle, Bot, CalendarClock, CheckCheck, GraduationCap, Mail, MailOpen, Megaphone, PenLine, Trash2, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { messageOf } from '@/lib/planner';
import {
  announceUnreadChange, currentUniversity, KIND_INFO, notificationsApi,
  type AppNotification, type NotificationKind, type NotificationPrefs,
} from '@/lib/notifications';

const PAGE = 30;
const ICON: Record<NotificationKind, { icon: LucideIcon; tone: string }> = {
  announcement: { icon: Megaphone, tone: 'text-blue' },
  course_change: { icon: PenLine, tone: 'text-blue' },
  enrolled: { icon: GraduationCap, tone: 'text-success' },
  deadline: { icon: CalendarClock, tone: 'text-warning' },
  at_risk: { icon: AlertTriangle, tone: 'text-error' },
  ai_budget: { icon: Bot, tone: 'text-warning' },
};

const dayKey = (d: Date) => d.toLocaleDateString('en-CA');
function group(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (dayKey(d) === dayKey(today)) return 'Today';
  if (dayKey(d) === dayKey(yesterday)) return 'Yesterday';
  return 'Earlier';
}
function ago(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export default function NotificationsPage() {
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => { currentUniversity().then(setUni); }, []);
  return (
    <>
      <h1 className="text-2xl font-semibold text-ink">Notifications</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Announcements, course changes and reminders.</p>
      {uni === undefined ? (
        <p className="text-sm text-muted" role="status">Loading…</p>
      ) : uni === null ? (
        <p className="text-sm text-muted">You are not a member of a university yet, so there is nothing to show.</p>
      ) : (
        <Inbox uni={uni} />
      )}
    </>
  );
}

function Inbox({ uni }: { uni: string }) {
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
      setError(messageOf(e));
    }
  }, [client, unreadOnly]);
  useEffect(() => { void load(); }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      announceUnreadChange();
    } catch (e) {
      setError(messageOf(e));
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
  const readAll = () => act(async () => { await client.readAll(); await load(); });
  const loadMore = async () => {
    const last = items?.at(-1);
    if (!last) return;
    try {
      const rows = await client.list({ unread: unreadOnly, limit: PAGE, before: last.createdAt });
      setItems((xs) => [...(xs ?? []), ...rows.filter((r) => !xs?.some((x) => x.id === r.id))]);
      setMore(rows.length === PAGE);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const groups = useMemo(() => {
    const out: { label: string; rows: AppNotification[] }[] = [];
    for (const n of items ?? []) {
      const label = group(n.createdAt);
      const g = out.at(-1);
      if (g?.label === label) g.rows.push(n);
      else out.push({ label, rows: [n] });
    }
    return out;
  }, [items]);
  const unread = items?.filter((n) => !n.read).length ?? 0;

  return (
    <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-3">
      <section className="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="inline-flex rounded-lg border border-line p-0.5" role="group" aria-label="Show">
            {[false, true].map((u) => (
              <button key={String(u)} type="button" aria-pressed={unreadOnly === u} onClick={() => setUnreadOnly(u)}
                className={`rounded-md px-3 py-1 text-xs font-medium ${unreadOnly === u ? 'bg-blue text-white' : 'text-muted hover:text-ink'}`}>
                {u ? 'Unread' : 'All'}
              </button>
            ))}
          </div>
          <button type="button" onClick={readAll} disabled={!unread} className="inline-flex items-center gap-1.5 text-xs font-medium text-blue hover:underline disabled:text-muted disabled:no-underline">
            <CheckCheck size={14} aria-hidden />Mark all as read
          </button>
        </div>
        {error && <p className="border-b border-line bg-error/10 px-5 py-3 text-sm text-ink" role="alert">{error}</p>}
        {items === null ? (
          <p className="px-5 py-8 text-sm text-muted" role="status">Loading…</p>
        ) : !items.length ? (
          <p className="px-5 py-10 text-center text-sm text-muted">{unreadOnly ? 'No unread notifications.' : 'You are all caught up. New announcements, course changes and reminders will appear here.'}</p>
        ) : (
          groups.map((g) => (
            <div key={g.label}>
              <h2 className="bg-bg-subtle px-5 py-1.5 text-xs font-semibold text-muted">{g.label}</h2>
              <ul className="divide-y divide-line">
                {g.rows.map((n) => {
                  const { icon: Icon, tone } = ICON[n.kind];
                  return (
                    <li key={n.id} className={`group flex items-start gap-3 px-4 py-3 sm:px-5 ${n.read ? '' : 'bg-blue-pale/40'}`}>
                      <Icon size={18} className={`mt-0.5 shrink-0 ${tone}`} aria-hidden />
                      <button type="button" onClick={() => open(n)} className="min-w-0 flex-1 text-left">
                        <p className={`text-sm text-ink ${n.read ? '' : 'font-semibold'}`}>
                          {!n.read && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-blue align-middle" aria-hidden />}
                          {n.title}
                          {!n.read && <span className="sr-only"> (unread)</span>}
                        </p>
                        {n.body && <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted">{n.body}</p>}
                        <p className="mt-1 text-xs text-muted">{KIND_INFO[n.kind].label} · {ago(n.createdAt)}</p>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button type="button" onClick={() => setRead(n, !n.read)} aria-label={`${n.read ? 'Mark unread' : 'Mark read'}: ${n.title}`} className="inline-flex items-center gap-1 rounded-md p-1.5 text-xs text-muted hover:bg-bg-subtle hover:text-ink sm:px-2 sm:py-1">
                          {n.read ? <Mail size={14} aria-hidden /> : <MailOpen size={14} aria-hidden />}
                          <span className="hidden sm:inline">{n.read ? 'Mark unread' : 'Mark read'}</span>
                        </button>
                        <button type="button" aria-label={`Delete: ${n.title}`} onClick={() => remove(n)} className="rounded-md p-1.5 text-muted hover:bg-bg-subtle hover:text-error">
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
            <button type="button" onClick={loadMore} className="text-sm text-blue hover:underline">Show older</button>
          </div>
        )}
      </section>
      <Preferences client={client} onChange={load} />
    </div>
  );
}

function Preferences({ client, onChange }: { client: ReturnType<typeof notificationsApi>; onChange: () => void }) {
  const [p, setP] = useState<NotificationPrefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { client.prefs().then(setP).catch((e) => setError(messageOf(e))); }, [client]);

  const toggle = async (k: NotificationKind) => {
    if (!p) return;
    const muted = p.muted.includes(k) ? p.muted.filter((m) => m !== k) : [...p.muted, k];
    setP({ ...p, muted });
    try {
      setP(await client.setPrefs(muted));
      announceUnreadChange();
      onChange();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <section className="h-fit min-w-0 overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="border-b border-line px-5 py-3">
        <h2 className="font-semibold text-ink">What to show</h2>
        <p className="mt-0.5 text-xs text-muted">Turned-off kinds are hidden here and from the count.</p>
      </div>
      {error && <p className="px-5 py-3 text-sm text-error" role="alert">{error}</p>}
      <ul className="divide-y divide-line">
        {(p?.kinds ?? []).map((k) => {
          const on = !p!.muted.includes(k);
          const { icon: Icon, tone } = ICON[k];
          return (
            <li key={k} className="flex items-start gap-3 px-5 py-3">
              <Icon size={16} className={`mt-0.5 shrink-0 ${tone}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink" id={`pref-${k}`}>{KIND_INFO[k].label}</p>
                <p className="text-xs text-muted">{KIND_INFO[k].about}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={KIND_INFO[k].label}
                onClick={() => toggle(k)}
                className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${on ? 'bg-blue' : 'bg-line'}`}
              >
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-4.5' : 'left-0.5'}`} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

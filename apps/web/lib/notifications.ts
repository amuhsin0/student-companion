'use client';

// Calls to the API's /notifications routes, and the unread count shown beside the bell.
import { BookOpen, Bot, ClipboardList, GraduationCap, Megaphone, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Tone } from '@/components/ui';
import { api } from './auth';
import { currentUniversity } from './me';

export type NotificationKind = 'study' | 'exam' | 'assignment' | 'course' | 'ai_budget';
export interface AppNotification {
  id: string; kind: NotificationKind; title: string; body: string | null; link: string | null;
  courseId: string | null;
  /** Something due tomorrow or changed close to its day. */
  urgent: boolean;
  read: boolean; createdAt: string;
}
/** Each kind's icon and colour. The pictures on phone notifications (public/notify) are the same. */
export const NOTIFICATION_LOOK: Record<NotificationKind, { icon: LucideIcon; tone: Tone }> = {
  study: { icon: BookOpen, tone: 'blue' },
  exam: { icon: GraduationCap, tone: 'rose' },
  assignment: { icon: ClipboardList, tone: 'amber' },
  course: { icon: Megaphone, tone: 'emerald' },
  ai_budget: { icon: Bot, tone: 'violet' },
};
/** How long before a planned session its reminder can come, in minutes. The same list as the API's. */
export const STUDY_LEADS = [0, 5, 10, 15, 30, 60];
export interface NotificationPrefs {
  enabled: boolean;
  /** Minutes before a planned session; null for no study reminders. */
  studyLead: number | null;
  exams: boolean; assignments: boolean;
  /** When nothing is pushed, HH:MM. Null for no quiet hours. */
  quiet: { from: string; to: string } | null;
}
/** studyPaused: study reminders stopped by themselves, as several went unanswered. */
export interface SavedPrefs extends NotificationPrefs { timezone: string; studyPaused: boolean }

export function notificationsApi(universityId: string) {
  const call = <T>(path: string, method = 'GET', body?: unknown) =>
    api<T>(`/notifications${path}`, { method, universityId, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return {
    list: (q: { unread?: boolean; before?: string; limit?: number } = {}) => {
      const p = new URLSearchParams();
      if (q.unread) p.set('unread', 'true');
      if (q.before) p.set('before', q.before);
      if (q.limit) p.set('limit', String(q.limit));
      const s = p.toString();
      return call<AppNotification[]>(s ? `?${s}` : '');
    },
    count: () => call<{ unread: number }>('/count'),
    read: (id: string, read = true) => call<AppNotification>(`/${id}/${read ? 'read' : 'unread'}`, 'POST'),
    readAll: () => call<{ updated: number }>('/read-all', 'POST'),
    remove: (id: string) => call(`/${id}`, 'DELETE'),
    prefs: () => call<SavedPrefs>('/preferences'),
    /** Only what changes. */
    setPrefs: (change: Partial<NotificationPrefs>) => call<SavedPrefs>('/preferences', 'PUT', change),
  };
}

/** Fired after anything that changes the unread count, so the bell updates at once. */
export const UNREAD_EVENT = 'sc:notifications-changed';
export const announceUnreadChange = () => window.dispatchEvent(new Event(UNREAD_EVENT));

export { currentUniversity };

/**
 * The unread count beside the bell: loaded on open, every minute, when the tab comes back into view and after changes.
 * One shared poller serves every bell on screen (the sidebar and the phone's top bar), so the count is fetched once.
 */
let unread = 0;
const listeners = new Set<(n: number) => void>();
let inFlight: Promise<void> | null = null;
let again = false;
let stopPolling: (() => void) | null = null;

function loadUnread(): Promise<void> {
  if (inFlight) {
    again = true;
    return inFlight;
  }
  inFlight = (async () => {
    const uni = await currentUniversity();
    if (!uni) return;
    const r = await notificationsApi(uni).count().catch(() => null);
    if (r) {
      unread = r.unread;
      listeners.forEach((f) => f(unread));
    }
  })().finally(() => {
    inFlight = null;
    if (again) {
      again = false;
      void loadUnread();
    }
  });
  return inFlight;
}

function startPolling() {
  if (stopPolling) return;
  void loadUnread();
  const timer = window.setInterval(loadUnread, 60_000);
  const onVisible = () => document.visibilityState === 'visible' && void loadUnread();
  const onChange = () => void loadUnread();
  window.addEventListener(UNREAD_EVENT, onChange);
  document.addEventListener('visibilitychange', onVisible);
  stopPolling = () => {
    window.clearInterval(timer);
    window.removeEventListener(UNREAD_EVENT, onChange);
    document.removeEventListener('visibilitychange', onVisible);
    stopPolling = null;
  };
}

export function useUnread() {
  const [n, setN] = useState(unread);
  useEffect(() => {
    listeners.add(setN);
    setN(unread);
    startPolling();
    return () => {
      listeners.delete(setN);
      if (!listeners.size) stopPolling?.();
    };
  }, []);
  return n;
}

'use client';

// Calls to the API's /notifications routes, and the unread count shown beside the bell.
import { useEffect, useState } from 'react';
import { api } from './auth';

export type NotificationKind = 'announcement' | 'course_change' | 'enrolled' | 'deadline' | 'at_risk' | 'ai_budget';
export interface AppNotification {
  id: string; kind: NotificationKind; title: string; body: string | null; link: string | null;
  courseId: string | null; read: boolean; createdAt: string;
}
export interface NotificationPrefs { kinds: NotificationKind[]; muted: NotificationKind[] }

export const KIND_INFO: Record<NotificationKind, { label: string; about: string }> = {
  announcement: { label: 'Announcements', about: 'Messages from your lecturers to everyone on a course.' },
  course_change: { label: 'Course changes', about: 'A new exam or deadline, or one that has moved.' },
  enrolled: { label: 'Enrolments', about: 'When you are added to a course.' },
  deadline: { label: 'Deadline reminders', about: 'Three days before, the day before and on the day.' },
  at_risk: { label: 'At-risk warnings', about: 'When My Planner cannot find enough study time before an exam.' },
  ai_budget: { label: 'AI Tutor allowance', about: 'University admins: when 80% and all of the monthly allowance is used.' },
};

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
    prefs: () => call<NotificationPrefs>('/preferences'),
    setPrefs: (muted: NotificationKind[]) => call<NotificationPrefs>('/preferences', 'PUT', { muted }),
  };
}

/** Fired after anything that changes the unread count, so the bell updates at once. */
export const UNREAD_EVENT = 'sc:notifications-changed';
export const announceUnreadChange = () => window.dispatchEvent(new Event(UNREAD_EVENT));

let uniPromise: Promise<string | null> | null = null;
/** The current university's id (the first membership), fetched once per page load. */
export function currentUniversity() {
  uniPromise ??= api<{ memberships: { university: { id: string } }[] }>('/me')
    .then((m) => m.memberships[0]?.university.id ?? null)
    .catch(() => {
      uniPromise = null;
      return null;
    });
  return uniPromise;
}

/** The unread count: on load, every minute, when the tab comes back into view, and after changes. */
export function useUnread() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const uni = await currentUniversity();
      if (!uni || !live) return;
      notificationsApi(uni).count().then((r) => live && setN(r.unread)).catch(() => {});
    };
    void load();
    const timer = window.setInterval(load, 60_000);
    const onVisible = () => document.visibilityState === 'visible' && load();
    window.addEventListener(UNREAD_EVENT, load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener(UNREAD_EVENT, load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return n;
}

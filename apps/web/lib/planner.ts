// Calls to the API's /planner routes and the shapes they return.
import { api } from './auth';
import { announceUnreadChange } from './notifications';

export interface PlanItem {
  id: string;
  date: string;
  start: string;
  minutes: number;
  title: string;
  kind: string;
  source: 'auto' | 'student';
  locked?: boolean;
  done?: boolean;
  courseId?: string;
  why?: string;
  rescheduledFrom?: string;
}

export interface PlanSettings {
  timezone: string;
  startTime: string;
  endTime: string;
  dailyMinutes: number;
  sessionMinutes: number;
  breakMinutes: number;
  daysOff: number[];
  horizonDays: number;
  freeEvenings: number[];
  eveningStart: string;
}

export interface Plan {
  today: string;
  nowMinutes: number;
  from: string;
  to: string;
  plannedAt: string | null;
  settings: PlanSettings;
  items: PlanItem[];
  unplaced: { id: string; title: string; date: string }[];
  atRisk: { assessmentId: string; title: string; date: string; reason: string }[];
}

export interface Course {
  id: string;
  title: string;
  difficulty: number;
  /** An official course the student is enrolled on: managed in My Courses. */
  official?: boolean;
  topics: { id: string; title: string; status: 'new' | 'studied' | 'mastered' }[];
}

export interface Assessment {
  id: string;
  courseId: string;
  title: string;
  type: string;
  date: string;
  time: string | null;
  topicIds: string[];
  done: boolean;
  weightPercent: number | null;
  official?: boolean;
}

export interface FixedEvent {
  id: string;
  title: string;
  kind: 'class' | 'university' | 'personal';
  weekday: number | null;
  date: string | null;
  start: string | null;
  end: string | null;
  travelMinutes: number;
  official?: boolean;
}

/** Calls the planner API in one university. */
export function plannerApi(universityId: string) {
  const call = <T>(path: string, method = 'GET', body?: unknown) =>
    api<T>(`/planner${path}`, { method, universityId, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  /** For what can take a reminder away: the count beside the bell is read again. */
  const settles = <T>(path: string, method: string, body?: unknown) =>
    call<T>(path, method, body).then((r) => {
      announceUnreadChange();
      return r;
    });
  return {
    plan: (from?: string, to?: string) => call<Plan>(from && to ? `?from=${from}&to=${to}` : ''),
    replan: () => call<Plan>('/replan', 'POST'),
    settings: (s: Partial<PlanSettings>) => call<Plan>('/settings', 'PATCH', s),
    updateItem: (id: string, patch: Partial<Pick<PlanItem, 'done' | 'locked' | 'date' | 'start' | 'minutes' | 'title'>>) => settles<Plan>(`/items/${id}`, 'PATCH', patch),
    addItem: (item: { date: string; start: string; minutes: number; title: string; courseId?: string }) => call<Plan>('/items', 'POST', item),
    removeItem: (id: string) => settles<Plan>(`/items/${id}`, 'DELETE'),
    courses: () => call<Course[]>('/courses'),
    addCourse: (c: { title: string; difficulty: number }) => call<Course>('/courses', 'POST', c),
    removeCourse: (id: string) => call(`/courses/${id}`, 'DELETE'),
    addTopic: (courseId: string, title: string) => call(`/courses/${courseId}/topics`, 'POST', { title }),
    updateTopic: (id: string, status: Course['topics'][number]['status']) => call(`/topics/${id}`, 'PATCH', { status }),
    assessments: () => call<Assessment[]>('/assessments'),
    addAssessment: (a: Omit<Assessment, 'id' | 'done'>) => call<Assessment>('/assessments', 'POST', a),
    /** The student has finished it, or not after all. On an official course too. */
    setAssessmentDone: (id: string, done: boolean) => settles<Assessment>(`/assessments/${id}`, 'PATCH', { done }),
    removeAssessment: (id: string) => settles(`/assessments/${id}`, 'DELETE'),
    fixedEvents: () => call<FixedEvent[]>('/fixed-events'),
    addFixedEvent: (f: Omit<FixedEvent, 'id'>) => call<FixedEvent>('/fixed-events', 'POST', f),
    removeFixedEvent: (id: string) => call(`/fixed-events/${id}`, 'DELETE'),
  };
}
export type PlannerApi = ReturnType<typeof plannerApi>;


// ---- Dates as YYYY-MM-DD, worked out at UTC midnight so they never shift a day ----

export const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
export const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** Monday of the week that d falls in. */
export const weekStart = (d: string) => addDays(d, -((weekday(d) + 6) % 7));

export const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;


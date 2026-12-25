// Calls to the API's /planner routes and the shapes they return.
import { api } from './auth';
import { announceUnreadChange } from './notifications';

export { addDays, daysBetween, fromMin, toMin, weekday, weekStart } from './dates';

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

/** What is handed in, not sat. */
export const HAND_IN = new Set(['assignment', 'project', 'report']);

/** How a finished exam or assignment went: 1 (bad) to 5 (excellent), and the mark they got, when they said so. */
export interface Result { rating: number | null; mark: number | null; markOf: number | null }

export interface Assessment extends Partial<Result> {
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

/** Said in the page after a change to the plan, its courses, exams or classes. */
export const PLAN_CHANGED = 'zanora-plan';

/** Whether what was asked for is no longer there. */
export const isMissing = (e: unknown) => (e as { status?: number } | null)?.status === 404;

/** Calls the planner API in one university. `quick`, as in the others: what this device has comes at once (see api() in lib/auth.ts). */
export function plannerApi(universityId: string, quick = false) {
  const call = async <T>(path: string, method = 'GET', body?: unknown) => {
    const r = await api<T>(`/planner${path}`, { method, universityId, quick, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (method !== 'GET') window.dispatchEvent(new Event(PLAN_CHANGED));
    return r;
  };
  /** For what can take a reminder away: the count beside the bell is read again. */
  const settles = <T>(path: string, method: string, body?: unknown) =>
    call<T>(path, method, body).then((r) => {
      announceUnreadChange();
      return r;
    });
  const updateItem = (id: string, patch: Partial<Pick<PlanItem, 'done' | 'locked' | 'date' | 'start' | 'minutes' | 'title'>>) => settles<Plan>(`/items/${id}`, 'PATCH', patch);
  return {
    plan: (from?: string, to?: string) => call<Plan>(from && to ? `?from=${from}&to=${to}` : ''),
    replan: () => call<Plan>('/replan', 'POST'),
    settings: (s: Partial<PlanSettings>) => call<Plan>('/settings', 'PATCH', s),
    updateItem,
    /**
     * Ticks a session done, or not after all. The plan may have been made again since it was read (on another device, or
     * overnight), with the session under a new id: then it is found by its day and name.
     */
    tick: async (it: Pick<PlanItem, 'id' | 'title' | 'date'>, done: boolean): Promise<Plan> => {
      try {
        return await updateItem(it.id, { done });
      } catch (e) {
        if (!isMissing(e)) throw e;
        // From the server: what this device has is the plan it is no longer in.
        const again = (await api<Plan>(`/planner?from=${it.date}&to=${it.date}`, { universityId })).items.find((x) => x.date === it.date && x.title === it.title && x.done !== done);
        if (!again) throw e;
        return updateItem(again.id, { done });
      }
    },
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
    /** How it went, which also finishes it. */
    setResult: (id: string, how: Partial<Result>) => settles<Assessment>(`/assessments/${id}`, 'PATCH', how),
    removeAssessment: (id: string) => settles(`/assessments/${id}`, 'DELETE'),
    fixedEvents: () => call<FixedEvent[]>('/fixed-events'),
    addFixedEvent: (f: Omit<FixedEvent, 'id'>) => call<FixedEvent>('/fixed-events', 'POST', f),
    removeFixedEvent: (id: string) => call(`/fixed-events/${id}`, 'DELETE'),
  };
}
export type PlannerApi = ReturnType<typeof plannerApi>;

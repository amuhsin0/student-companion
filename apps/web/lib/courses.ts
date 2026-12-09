// Calls to the API's /courses routes (My Courses) and the shapes they return.
import { api } from './auth';

export type MyRole = 'admin' | 'lecturer' | 'student';
export type TopicStatus = 'new' | 'studied' | 'mastered';

export interface CourseSummary {
  id: string; code: string; title: string; term: string; description: string; difficulty: number; archived: boolean;
  /** How the AI Tutor treats the course. */
  tutorMode: 'open' | 'hints' | 'off';
  departmentId: string | null; department: string | null; topics: number; students: number; myRole: MyRole;
}
export interface CourseTopic { id: string; title: string; position: number; status?: TopicStatus }
export interface CourseAssessment { id: string; title: string; type: string; date: string; time: string | null; weightPercent: number | null; topicIds: string[] }
export interface CourseSession { id: string; kind: string; weekday: number; start: string; end: string; location: string | null }
export interface Person { id: string; email: string; displayName: string | null }
export interface CourseDetail {
  id: string; code: string; title: string; term: string; description: string; difficulty: number; archived: boolean;
  tutorMode: 'open' | 'hints' | 'off';
  department: { id: string; code: string; name: string } | null;
  myRole: MyRole; canEdit: boolean; canEnroll: boolean;
  topics: CourseTopic[]; assessments: CourseAssessment[]; sessions: CourseSession[];
  lecturers: Person[]; students?: (Person & { enrolledAt: string })[];
}
export interface EnrollResult { added: string[]; already: string[]; notMembers: string[] }

export function coursesApi(universityId: string) {
  const call = <T>(path: string, method = 'GET', body?: unknown) =>
    api<T>(path, { method, universityId, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const c = (id: string) => `/courses/${id}`;
  return {
    list: (archived = false) => call<CourseSummary[]>(`/courses${archived ? '?archived=true' : ''}`),
    get: (id: string) => call<CourseDetail>(c(id)),
    create: (b: { code: string; title: string; term: string; difficulty: number; description?: string; departmentId?: string | null }) => call<CourseSummary>('/courses', 'POST', b),
    update: (id: string, b: Partial<{ title: string; description: string; difficulty: number; archived: boolean; tutorMode: 'open' | 'hints' | 'off' }>) => call(c(id), 'PATCH', b),
    addTopic: (id: string, title: string) => call(`${c(id)}/topics`, 'POST', { title }),
    removeTopic: (id: string, tid: string) => call(`${c(id)}/topics/${tid}`, 'DELETE'),
    addAssessment: (id: string, b: Omit<CourseAssessment, 'id'>) => call(`${c(id)}/assessments`, 'POST', b),
    removeAssessment: (id: string, aid: string) => call(`${c(id)}/assessments/${aid}`, 'DELETE'),
    addSession: (id: string, b: Omit<CourseSession, 'id'>) => call(`${c(id)}/sessions`, 'POST', b),
    removeSession: (id: string, sid: string) => call(`${c(id)}/sessions/${sid}`, 'DELETE'),
    enroll: (id: string, emails: string[], role: 'STUDENT' | 'LECTURER') => call<EnrollResult>(`${c(id)}/enrollments`, 'POST', { emails, role }),
    unenroll: (id: string, userId: string) => call(`${c(id)}/enrollments/${userId}`, 'DELETE'),
    /** A student's own status on a topic lives with My Planner. */
    setStatus: (tid: string, status: TopicStatus) => call(`/planner/topics/${tid}`, 'PATCH', { status }),
    announce: (id: string, b: { title: string; body: string }) => call<{ sent: number }>(`${c(id)}/announcements`, 'POST', b),
    departments: () => call<{ id: string; name: string; code: string }[]>('/departments'),
  };
}
export type CoursesApi = ReturnType<typeof coursesApi>;

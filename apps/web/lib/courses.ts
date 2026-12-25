// Calls to the API's /courses routes (My Courses) and the shapes they return.
import { api, apiResponse } from './auth';
import type { Result } from './planner';
import { isWaitingId, keepFile, keepKey, keptFile, updateWaiting } from './offline-store';

export type MyRole = 'admin' | 'lecturer' | 'student';
export type TopicStatus = 'new' | 'studied' | 'mastered';

/** The cover colours a course can have: each is a .tone-<name> gradient in globals.css. The API accepts the same list. */
export const COURSE_COLORS = ['blue', 'indigo', 'violet', 'purple', 'pink', 'rose', 'red', 'orange', 'amber', 'lime', 'emerald', 'teal', 'cyan', 'brown', 'slate', 'black'] as const;
export type CourseColor = (typeof COURSE_COLORS)[number];

/** The academic year a day falls in, from September to August ("2026-2027"): what a student's first course starts with as its term. */
export function academicYear(at = new Date()): string {
  const from = at.getFullYear() - (at.getMonth() < 8 ? 1 : 0);
  return `${from}-${from + 1}`;
}
/** The order new courses are offered colours in: neighbours look clearly different. */
const OFFER: CourseColor[] = ['blue', 'emerald', 'orange', 'violet', 'rose', 'cyan', 'amber', 'indigo', 'pink', 'teal', 'red', 'purple', 'lime', 'brown', 'slate', 'black'];

/** A course's colour: the chosen one, or for a course from before colours could be chosen, one picked from its name that never changes. */
export function colorOf(c: { color: CourseColor | null; code: string | null; title: string }): CourseColor {
  return c.color ?? OFFER[[...(c.code ?? c.title)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % OFFER.length]!;
}
/** The first colour none of these courses has. */
export function freeColor(courses: { color: CourseColor | null; code: string | null; title: string }[]): CourseColor {
  const used = new Set(courses.map(colorOf));
  return OFFER.find((c) => !used.has(c)) ?? OFFER[courses.length % OFFER.length]!;
}

/** A folder's colour: the chosen one, or for a folder from before colours, one from its place in the list (which never changes). */
export function folderColor(f: { color: CourseColor | null; position: number }): CourseColor {
  return f.color ?? OFFER[f.position % OFFER.length]!;
}
/** The colour a new folder gets: the first one none of the others has. */
export function freeFolderColor(folders: { color: CourseColor | null; position: number }[]): CourseColor {
  const used = new Set(folders.map(folderColor));
  return OFFER.find((c) => !used.has(c)) ?? OFFER[folders.length % OFFER.length]!;
}

const parsed = (url: string): URL | null => {
  // URL.canParse and URL.parse are missing on older phones.
  try { return new URL(url); } catch { return null; }
};
/**
 * The web address in what someone typed or pasted, whole: "https://" is put in where it was left out, and words around it, as
 * apps add when sharing ("Watch this: https://…"), are left out. Null when there is none. The API takes http and https only.
 */
export function webAddress(typed: string): string | null {
  const s = typed.trim();
  const at = /https?:\/\/\S+/i.exec(s)?.[0] ?? (/^[^\s/:@]+\.[^\s/:@.]{2,}(:\d+)?([/?#]\S*)?$/.test(s) ? `https://${s}` : null);
  return at && at.length <= 2000 && parsed(at) ? at : null;
}
/** The site an address is on, without "www.". */
export const siteOf = (url: string) => parsed(url)?.hostname.replace(/^www\./, '') ?? url;
/** What an address leads to, as far as it says so itself. */
export function linkKind(url: string): 'youtube' | 'video' | 'download' | 'document' | 'chat' | 'site' {
  const site = siteOf(url).toLowerCase();
  const on = (...sites: string[]) => sites.some((x) => site === x || site.endsWith(`.${x}`));
  const end = /\.([a-z0-9]{1,5})$/i.exec(parsed(url)?.pathname ?? '')?.[1]?.toLowerCase() ?? '';
  if (on('youtube.com', 'youtu.be')) return 'youtube';
  if (on('vimeo.com', 'dailymotion.com', 'tiktok.com') || ['mp4', 'mov', 'webm', 'm3u8'].includes(end)) return 'video';
  if (on('t.me', 'telegram.me', 'whatsapp.com', 'wa.me', 'discord.gg', 'discord.com')) return 'chat';
  if (on('docs.google.com') || ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx'].includes(end)) return 'document';
  if (on('drive.google.com', 'mega.nz', 'mediafire.com', 'dropbox.com', 'onedrive.live.com', '1drv.ms') || ['zip', 'rar', '7z', 'exe', 'msi', 'dmg', 'iso', 'apk'].includes(end)) return 'download';
  return 'site';
}

export interface CourseSummary {
  id: string; code: string | null; title: string; term: string; description: string; difficulty: number; archived: boolean;
  color: CourseColor | null;
  /** When its cover photo was set; null when it has none. */
  coverAt: string | null;
  /** How the AI Tutor treats the course. */
  tutorMode: 'open' | 'hints' | 'off';
  departmentId: string | null; department: string | null; topics: number; students: number; myRole: MyRole;
}
/** A topic, or a lecture with topics inside it (parentId names the lecture). */
export interface CourseTopic { id: string; title: string; position: number; kind: 'topic' | 'lecture'; parentId: string | null; status?: TopicStatus }
/** A person's own folder on a course, to sort its files into. */
export interface Folder { id: string; courseId: string; name: string; color: CourseColor | null; position: number; count: number }
/** A web page a person keeps on a course, under a name of their own. */
export interface CourseLink { id: string; courseId: string; name: string; url: string; createdAt: string }
export interface CourseAssessment extends Partial<Result> { id: string; title: string; type: string; date: string; time: string | null; weightPercent: number | null; topicIds: string[]; /** Whether they have finished it, on a course they study. */ done?: boolean }
export interface CourseSession { id: string; kind: string; weekday: number; start: string; end: string; location: string | null }
export interface Person { id: string; email: string; displayName: string | null }
export interface CourseDetail {
  id: string; code: string | null; title: string; term: string; description: string; difficulty: number; archived: boolean;
  color: CourseColor | null; coverAt: string | null;
  tutorMode: 'open' | 'hints' | 'off';
  department: { id: string; code: string; name: string } | null;
  myRole: MyRole; canEdit: boolean; canEnroll: boolean;
  /** They study it (enrolled as a student, as everyone is on their own courses): topics carry their status. */
  studying: boolean;
  topics: CourseTopic[]; assessments: CourseAssessment[]; sessions: CourseSession[];
  lecturers: Person[]; students?: (Person & { enrolledAt: string })[];
}
export interface Department { id: string; name: string; code: string }
/** What the new course and edit forms send. */
export interface CourseFields { title: string; code: string | null; term: string; difficulty: number; departmentId: string | null; color: CourseColor }
export interface EnrollResult { added: string[]; already: string[]; notMembers: string[] }

export function coursesApi(universityId: string, quick = false) {
  const call = <T>(path: string, method = 'GET', body?: unknown) =>
    api<T>(path, { method, universityId, quick, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const c = (id: string) => `/courses/${id}`;
  return {
    list: (archived = false) => call<CourseSummary[]>(`/courses${archived ? '?archived=true' : ''}`),
    get: (id: string) => call<CourseDetail>(c(id)),
    create: (b: CourseFields) => call<CourseSummary>('/courses', 'POST', b),
    update: (id: string, b: Partial<CourseFields & { description: string; archived: boolean; tutorMode: 'open' | 'hints' | 'off' }>) => call<CourseSummary>(c(id), 'PATCH', b),
    setCover: (id: string, photo: Blob) => {
      const form = new FormData();
      form.set('file', photo, 'cover.jpg');
      return api<CourseSummary>(`${c(id)}/cover`, { method: 'PUT', universityId, body: form });
    },
    removeCover: (id: string) => call<CourseSummary>(`${c(id)}/cover`, 'DELETE'),
    addTopic: (id: string, title: string, kind: 'topic' | 'lecture' = 'topic', parentId: string | null = null) =>
      call<CourseTopic>(`${c(id)}/topics`, 'POST', { title, kind, ...(parentId ? { parentId } : {}) }),
    moveTopic: (id: string, tid: string, parentId: string | null) => call<CourseTopic>(`${c(id)}/topics/${tid}`, 'PATCH', { parentId }),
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
    folders: (id: string) => call<Folder[]>(`${c(id)}/folders`),
    addFolder: (id: string, name: string, color: CourseColor) => call<Folder>(`${c(id)}/folders`, 'POST', { name, color }),
    /** Renames a folder or gives it another colour. */
    updateFolder: (fid: string, change: { name?: string; color?: CourseColor }) => call<Folder>(`/folders/${fid}`, 'PATCH', change),
    removeFolder: (fid: string) => call(`/folders/${fid}`, 'DELETE'),
    /** Puts a course material in one of the person's folders, or takes it out (null). */
    /** Into one of the person's folders, or out of it (null). A material still waiting on this device just changes there. */
    placeDocument: async (docId: string, folderId: string | null) => {
      if (isWaitingId(docId)) return void (await updateWaiting(docId, { folderId }));
      await call(`/documents/${docId}/folder`, 'PUT', { folderId });
    },
    links: (id: string) => call<CourseLink[]>(`${c(id)}/links`),
    addLink: (id: string, b: { name: string; url: string }) => call<CourseLink>(`${c(id)}/links`, 'POST', b),
    updateLink: (lid: string, change: { name?: string; url?: string }) => call<CourseLink>(`/links/${lid}`, 'PATCH', change),
    removeLink: (lid: string) => call(`/links/${lid}`, 'DELETE'),
    departments: () => call<Department[]>('/departments'),
    addDepartment: (name: string) => call<Department>('/departments', 'POST', { name }),
    removeDepartment: (id: string) => call(`/departments/${id}`, 'DELETE'),
  };
}
export type CoursesApi = ReturnType<typeof coursesApi>;

/** The name a course's cover photo is kept under on this device. A new photo has a new name. */
export const coverName = (c: { id: string; coverAt: string | null }) => keepKey('cover', `${c.id}@${c.coverAt}`);
export const fetchCover = (universityId: string, c: { id: string }) => apiResponse(`/courses/${c.id}/cover`, { universityId }).then((r) => r.blob());

/** Cover photos opened in this visit, by course and version. They need the sign-in, so an <img> cannot load them by itself. */
const covers = new Map<string, Promise<string>>();
export function coverUrl(universityId: string, c: { id: string; coverAt: string | null }): Promise<string> {
  const key = coverName(c);
  let url = covers.get(key);
  if (!url) {
    // From this device once it is here, so it also shows without the internet.
    url = keptFile(key).then(async (kept) => {
      if (kept) return kept;
      const got = await fetchCover(universityId, c);
      void keepFile(key, got);
      return got;
    }).then((b) => URL.createObjectURL(b));
    url.catch(() => covers.delete(key));
    covers.set(key, url);
  }
  return url;
}

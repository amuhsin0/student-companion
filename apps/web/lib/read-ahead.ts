'use client';

// Reads what the app's screens show before they are opened, so that they also open without the internet: the service worker
// (public/sw.js) keeps every answer. Done by itself every few hours for what is used most (components/offline.tsx), and for
// everything a person has when they ask for that in Settings (lib/keep-all.ts).
import { api } from './auth';
import { widePlan } from './changes-view';
import { coursesApi, type CourseSummary } from './courses';
import { filesApi, stubborn, type StudyFile } from './files';
import { libraryApi } from './library';
import { isOffline, offlineError } from './network';
import { notificationsApi } from './notifications';
import { isPendingId } from './pending-ids';
import { plannerApi } from './planner';
import { progressApi } from './progress';
import { documentsApi, type CourseDocument } from './tutor';

/** The time between two requests: the server takes 300 a minute from one person, and some are left for what they do meanwhile. */
const GAP = 250;
let free = 0;
/** Waits until it is this request's turn. `n`: how many requests it stands for. */
export async function turn(n = 1): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, free);
  free = at + GAP * n;
  if (at > now) await new Promise((done) => setTimeout(done, at - now));
}

/** What a person keeps that is not in the answers themselves. */
export interface Found { files: StudyFile[]; documents: CourseDocument[]; covers: CourseSummary[] }

const gone = (e: unknown) => [403, 404].includes((e as { status?: number } | null)?.status ?? 0);

/**
 * Reads ahead in one university or space. By itself it reads the newest courses, notes and quizzes, and passes over what
 * cannot be read now. With `all` it reads every one of them, the lists of their files too, and fails when one cannot be read:
 * nothing may be missed without a word. `step` gets the share done, 0 to 1. It stops, with an offline error, once `go` is false.
 */
export async function readAhead(uni: string, all: boolean, step: (share: number) => void = () => {}, go = () => !isOffline()): Promise<Found> {
  let done = 0;
  let total = 0;
  let share = 0;
  const read = <T,>(asks: (() => Promise<T>)[]): Promise<(T | null)[]> => {
    total += asks.length;
    return Promise.all(asks.map(async (ask) => {
      await turn();
      if (!go()) throw offlineError();
      try {
        const answer = await (all ? stubborn(ask) : ask());
        // Answered from what this device saved: the server is out of reach.
        if (all && !go()) throw offlineError();
        return answer;
      } catch (e) {
        if (all && !gone(e)) throw e;
        return null;
      } finally {
        // What comes later is not known yet: the first part never looks almost finished, and it never goes back.
        share = Math.max(share, ++done / Math.max(total, 60));
        step(share);
      }
    }));
  };
  const known = <T extends { id: string },>(list: T[] | null | undefined, most: number) => (list ?? []).filter((x) => !isPendingId(x.id)).slice(0, all ? undefined : most);

  const planner = plannerApi(uni);
  const library = libraryApi(uni);
  const courses = coursesApi(uni);
  const progress = progressApi(uni);
  const documents = documentsApi(uni);
  const files = filesApi(uni);

  // The account, which every screen asks for first, seven weeks of the plan and what it is made from, the study history as Home and My Progress show it, and the rest of the lists.
  const [active, archived, notes, quizzes] = await Promise.all([
    read([() => courses.list()]).then((r) => r[0]),
    read(all ? [() => courses.list(true)] : []).then((r) => r[0]),
    read([library.notes]).then((r) => r[0]),
    read([library.quizzes]).then((r) => r[0]),
    read<unknown>([
      () => api('/me'), () => api(widePlan(new Date()), { universityId: uni }), planner.courses, planner.assessments, planner.fixedEvents,
      ...[6, 8, ...(all ? [4, 12, 26] : [])].map((weeks) => () => progress.get(weeks)),
      library.summary, () => library.cards(), () => library.cards(true), () => library.mistakes(false), () => library.mistakes(true),
      () => notificationsApi(uni).list({ limit: 30 }),
      // The search, which then finds things without the internet too.
      () => api('/search', { universityId: uni }),
      // Settings.
      ...['/notifications/count', '/notifications/preferences', '/departments', '/files/storage', '/me/mfa'].map((path) => () => api(path, path === '/me/mfa' ? {} : { universityId: uni })),
    ]),
  ]);

  const list = known(all ? [...new Map([...(active ?? []), ...(archived ?? [])].map((c) => [c.id, c])).values()] : active, 20);
  const pages = known(notes, 30);
  const [ofCourses, docs, ofNotes] = await Promise.all([
    read(list.map((c) => () => files.list({ courseId: c.id }))),
    read(list.map((c) => () => documents.list(c.id))),
    read(all ? pages.map((n) => () => files.list({ noteId: n.id })) : []),
    read<unknown>([
      ...list.flatMap((c) => [() => courses.get(c.id), () => courses.links(c.id), () => courses.folders(c.id)]),
      ...pages.map((n) => () => library.note(n.id)),
      ...known(quizzes, 20).map((q) => () => library.quiz(q.id)),
    ]),
  ]);
  return {
    files: [...ofCourses, ...ofNotes].flatMap((r) => r?.files ?? []).filter((f) => !f.waiting),
    documents: docs.flatMap((r) => r ?? []).filter((d) => !d.waiting),
    covers: list.filter((c) => c.coverAt),
  };
}

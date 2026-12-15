import type { Lang } from './phrases.js';

/** A calendar date, `YYYY-MM-DD`, in the student's own time zone. */
export type Ymd = string;
/** A wall-clock time, `HH:MM` (24-hour), in the student's own time zone. */
export type Hhmm = string;

export type AssessmentType = 'final' | 'midterm' | 'quiz' | 'lab' | 'assignment' | 'project' | 'report';

export type TopicStatus = 'new' | 'studied' | 'mastered';

export interface PlannerSettings {
  /** Earliest time a study session may start. */
  startTime: Hhmm;
  /** No session may run past this time. */
  endTime: Hhmm;
  /** Most study minutes the planner may fill in one day, including sessions the student added. */
  dailyMinutes: number;
  /** Length of one study session. */
  sessionMinutes: number;
  /** Gap kept after every class, event and session. */
  breakMinutes: number;
  /** Days with no planned study: 0 = Sunday … 6 = Saturday. */
  daysOff: number[];
  /** How many days ahead to plan, today included. */
  horizonDays: number;
  /** Evenings kept free: 0 = Sunday … 6 = Saturday. No session runs past `eveningStart` on these days. */
  freeEvenings?: number[];
  /** When a free evening begins. Default 18:00. */
  eveningStart?: Hhmm;
}

export interface Course {
  id: string;
  title: string;
  /** 1 (easy) to 5 (hard). */
  difficulty: number;
}

export interface Topic {
  id: string;
  courseId: string;
  title: string;
  status: TopicStatus;
}

export interface Assessment {
  id: string;
  courseId: string;
  title: string;
  type: AssessmentType;
  date: Ymd;
  /** Start time of an exam, or the deadline of submitted work. */
  time?: Hhmm;
  topicIds: string[];
  done?: boolean;
  /** Share of the course grade, 0–100. Pulls more study time toward heavier assessments of the same type. */
  weightPercent?: number;
}

/**
 * Something the planner must never overlap: a weekly class from the timetable, or a dated
 * item from the university calendar or the student's own calendar.
 */
export interface FixedEvent {
  id: string;
  title: string;
  kind: 'class' | 'university' | 'personal';
  /** Weekly repeat: 0 = Sunday … 6 = Saturday. Use either `weekday` or `date`. */
  weekday?: number;
  date?: Ymd;
  /** Leave out `start` and `end` for an all-day item. An all-day item means no study that day. */
  start?: Hhmm;
  end?: Hhmm;
  /** Minutes to get there and back: kept free before the start and after the end, on top of the break. */
  travelMinutes?: number;
}

export type ItemKind =
  | 'learn'
  | 'practice'
  | 'revise'
  | 'study'
  | 'work'
  | 'mock-test'
  | 'mock-review'
  | 'final-review'
  | 'final-check'
  | 'keep-pace'
  | 'flashcards'
  | 'mistakes'
  | 'rescheduled'
  | 'student';

export interface PlannerItem {
  id: string;
  date: Ymd;
  start: Hhmm;
  minutes: number;
  title: string;
  kind: ItemKind;
  /** `auto` items are the planner's; it may move or replace them. `student` items are never moved. */
  source: 'auto' | 'student';
  /** A locked item is never moved or removed by the planner, even if it is `auto`. */
  locked?: boolean;
  done?: boolean;
  courseId?: string;
  assessmentId?: string;
  topicId?: string;
  /** One line telling the student why this session is here. */
  why?: string;
  /** Set when an unfinished session was moved here from an earlier date. */
  rescheduledFrom?: Ymd;
}

export interface PlanInput {
  today: Ymd;
  /** Minutes since midnight now. Sessions today start at least 5 minutes from now. */
  nowMinutes: number;
  settings: PlannerSettings;
  courses: Course[];
  topics: Topic[];
  assessments: Assessment[];
  fixed: FixedEvent[];
  /** The student's current plan: sessions they added, earlier auto sessions, done and locked items. */
  items: PlannerItem[];
  flashcardsDue: number;
  openMistakes: number;
  /** The language session titles and reasons are written in. Default English. */
  lang?: Lang;
}

export interface AtRisk {
  assessmentId: string;
  title: string;
  date: Ymd;
  reason: string;
}

export interface PlanResult {
  /** The whole plan from today to the end of the horizon, sorted by date and time. */
  items: PlannerItem[];
  /** Unfinished sessions that could not be placed anywhere in the horizon. */
  unplaced: PlannerItem[];
  /** Upcoming assessments with no study time found before them. */
  atRisk: AtRisk[];
}

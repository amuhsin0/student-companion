export interface NavItem {
  slug: string;
  label: string;
  /** Shown in the phone's bottom bar (five items). */
  mobile?: string;
  empty: { title: string; body: string };
}

export const NAV: NavItem[] = [
  { slug: 'dashboard', label: 'Dashboard', mobile: 'Home', empty: { title: 'Your week will show here', body: 'Once your university connects your courses, you will see today’s classes, deadlines and study blocks.' } },
  { slug: 'planner', label: 'My Planner', mobile: 'Planner', empty: { title: 'No plan yet', body: 'Your planner fills your free time with study blocks once your timetable and deadlines are in.' } },
  { slug: 'courses', label: 'My Courses', mobile: 'Courses', empty: { title: 'No courses yet', body: 'Courses appear here when you are enrolled by your university.' } },
  { slug: 'tutor', label: 'AI Tutor', mobile: 'AI Tutor', empty: { title: 'The AI Tutor is coming', body: 'It will answer from your course materials and show where each answer comes from.' } },
  { slug: 'library', label: 'Study Library', mobile: 'Library', empty: { title: 'Nothing in your library yet', body: 'Course materials, your own notes and saved answers will be listed and searchable here.' } },
  { slug: 'progress', label: 'My Progress', empty: { title: 'No progress to show yet', body: 'Study sessions and quiz results build your progress by course and topic.' } },
  { slug: 'notifications', label: 'Notifications', empty: { title: 'You are all caught up', body: 'New materials, reminders and announcements will appear here.' } },
  { slug: 'settings', label: 'Settings', empty: { title: 'Settings', body: 'Account, notifications, appearance and your data controls will live here.' } },
];

// Fixed ids so the tests can name them. Inserted as the superuser, which bypasses row-level security.
export const SEED = {
  uniA: '0190a000-0000-7000-8000-00000000000a',
  uniB: '0190b000-0000-7000-8000-00000000000b',
  deptA: '0190a000-0000-7000-8000-0000000000d1',
  deptB: '0190b000-0000-7000-8000-0000000000d2',
  adminA: '0190a000-0000-7000-8000-000000000a01',
  studentA: '0190a000-0000-7000-8000-000000000a02',
  adminB: '0190b000-0000-7000-8000-000000000b01',
  owner: '01900000-0000-7000-8000-000000000001',
  courseA: '0190a000-0000-7000-8000-0000000000c1',
  courseB: '0190b000-0000-7000-8000-0000000000c2',
  studentA2: '0190a000-0000-7000-8000-0000000000a2',
  quizA: '0190a000-0000-7000-8000-0000000000e1',
  quizB: '0190b000-0000-7000-8000-0000000000e2',
  lecturerA: '0190a000-0000-7000-8000-0000000000a3',
  studentA3: '0190a000-0000-7000-8000-0000000000a4',
  studentA4: '0190a000-0000-7000-8000-0000000000a5',
  studentA5: '0190a000-0000-7000-8000-0000000000a6',
  studentA6: '0190a000-0000-7000-8000-0000000000a7',
  docA: '0190a000-0000-7000-8000-0000000000d7',
  docB: '0190b000-0000-7000-8000-0000000000d8',
  noteA: '0190a000-0000-7000-8000-0000000000db',
  noteB: '0190b000-0000-7000-8000-0000000000dc',
  fileA: '0190a000-0000-7000-8000-0000000000dd',
  fileB: '0190b000-0000-7000-8000-0000000000de',
  threadA: '0190a000-0000-7000-8000-0000000000d9',
  threadB: '0190b000-0000-7000-8000-0000000000da',
  officialA: '0190a000-0000-7000-8000-0000000000f1',
  officialB: '0190b000-0000-7000-8000-0000000000f2',
  officialTopicA: '0190a000-0000-7000-8000-0000000000f3',
  officialTopicB: '0190b000-0000-7000-8000-0000000000f4',
  emails: {
    adminA: 'admin@a.example.edu',
    studentA: 'student@a.example.edu',
    studentA2: 'student2@a.example.edu',
    lecturerA: 'lecturer@a.example.edu',
    studentA3: 'student3@a.example.edu',
    studentA4: 'student4@a.example.edu',
    studentA5: 'student5@a.example.edu',
    studentA6: 'student6@a.example.edu',
    adminB: 'admin@b.example.edu',
    owner: 'owner@platform.example',
  },
  sql: '',
};

SEED.sql = `
INSERT INTO university (id, name, slug, region, updated_at) VALUES
  ('${SEED.uniA}', 'University A', 'uni-a', 'eu', now()),
  ('${SEED.uniB}', 'University B', 'uni-b', 'us', now());
INSERT INTO department (id, university_id, name, code, updated_at) VALUES
  ('${SEED.deptA}', '${SEED.uniA}', 'Mathematics', 'MATH', now()),
  ('${SEED.deptB}', '${SEED.uniB}', 'History', 'HIST', now());
INSERT INTO users (id, email, display_name, is_platform_owner, updated_at) VALUES
  ('${SEED.adminA}', '${SEED.emails.adminA}', 'Admin A', false, now()),
  ('${SEED.studentA}', '${SEED.emails.studentA}', 'Student A', false, now()),
  ('${SEED.studentA2}', '${SEED.emails.studentA2}', 'Student A2', false, now()),
  ('${SEED.lecturerA}', '${SEED.emails.lecturerA}', 'Lecturer A', false, now()),
  ('${SEED.studentA3}', '${SEED.emails.studentA3}', 'Student A3', false, now()),
  ('${SEED.studentA4}', '${SEED.emails.studentA4}', 'Student A4', false, now()),
  ('${SEED.studentA5}', '${SEED.emails.studentA5}', 'Student A5', false, now()),
  ('${SEED.studentA6}', '${SEED.emails.studentA6}', 'Student A6', false, now()),
  ('${SEED.adminB}', '${SEED.emails.adminB}', 'Admin B', false, now()),
  ('${SEED.owner}', '${SEED.emails.owner}', 'Platform Owner', true, now());
INSERT INTO membership (id, university_id, user_id, role) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', 'UNIVERSITY_ADMIN'),
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.studentA}', 'STUDENT'),
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.studentA2}', 'STUDENT'),
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.lecturerA}', 'LECTURER'),
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.studentA3}', 'STUDENT'),
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.studentA4}', 'STUDENT'),
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.studentA5}', 'STUDENT'),
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.studentA6}', 'STUDENT'),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', 'UNIVERSITY_ADMIN');
INSERT INTO audit_event (id, university_id, actor_id, action, target_type) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', 'seed', 'test'),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', 'seed', 'test');
-- One planner row of each kind for adminA (university A) and adminB (university B).
INSERT INTO planner_settings (id, university_id, user_id, updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', now());
INSERT INTO study_course (id, university_id, user_id, title, updated_at) VALUES
  ('${SEED.courseA}', '${SEED.uniA}', '${SEED.adminA}', 'Seed course A', now()),
  ('${SEED.courseB}', '${SEED.uniB}', '${SEED.adminB}', 'Seed course B', now());
INSERT INTO study_topic (id, university_id, user_id, course_id, title, updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', '${SEED.courseA}', 'Seed topic A', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', '${SEED.courseB}', 'Seed topic B', now());
INSERT INTO assessment (id, university_id, user_id, course_id, title, type, date, updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', '${SEED.courseA}', 'Seed exam A', 'final', '2099-01-01', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', '${SEED.courseB}', 'Seed exam B', 'final', '2099-01-01', now());
INSERT INTO fixed_event (id, university_id, user_id, title, kind, weekday, start, "end", updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', 'Seed class A', 'class', 1, '09:00', '10:00', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', 'Seed class B', 'class', 1, '09:00', '10:00', now());
INSERT INTO planner_item (id, university_id, user_id, date, start, minutes, title, kind, source, updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', '2099-01-01', '16:00', 60, 'Seed item A', 'student', 'student', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', '2099-01-01', '16:00', 60, 'Seed item B', 'student', 'student', now());
-- One Study Library row of each kind for adminA and adminB.
INSERT INTO study_note (id, university_id, user_id, title, body, updated_at) VALUES
  ('${SEED.noteA}', '${SEED.uniA}', '${SEED.adminA}', 'Seed note A', 'x', now()),
  ('${SEED.noteB}', '${SEED.uniB}', '${SEED.adminB}', 'Seed note B', 'x', now());
INSERT INTO study_file (id, university_id, user_id, note_id, kind, title, filename, mime, size, parts, status, updated_at) VALUES
  ('${SEED.fileA}', '${SEED.uniA}', '${SEED.adminA}', '${SEED.noteA}', 'photo', 'Seed photo A', 'a.jpg', 'image/jpeg', 4, 1, 'ready', now()),
  ('${SEED.fileB}', '${SEED.uniB}', '${SEED.adminB}', '${SEED.noteB}', 'photo', 'Seed photo B', 'b.jpg', 'image/jpeg', 4, 1, 'ready', now());
INSERT INTO study_file_part (file_id, n, university_id, user_id, bytes) VALUES
  ('${SEED.fileA}', 0, '${SEED.uniA}', '${SEED.adminA}', decode('ffd8ffe0', 'hex')),
  ('${SEED.fileB}', 0, '${SEED.uniB}', '${SEED.adminB}', decode('ffd8ffe0', 'hex'));
INSERT INTO flashcard (id, university_id, user_id, front, back, due_date, updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', 'Seed front A', 'back', '2099-01-01', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', 'Seed front B', 'back', '2099-01-01', now());
INSERT INTO quiz (id, university_id, user_id, title, updated_at) VALUES
  ('${SEED.quizA}', '${SEED.uniA}', '${SEED.adminA}', 'Seed quiz A', now()),
  ('${SEED.quizB}', '${SEED.uniB}', '${SEED.adminB}', 'Seed quiz B', now());
INSERT INTO quiz_question (id, university_id, user_id, quiz_id, prompt, choices, answer_index, updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', '${SEED.quizA}', 'Q?', ARRAY['a','b'], 0, now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', '${SEED.quizB}', 'Q?', ARRAY['a','b'], 0, now());
INSERT INTO quiz_attempt (id, university_id, user_id, quiz_id, score, total, answers) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', '${SEED.quizA}', 1, 1, ARRAY[0]),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', '${SEED.quizB}', 1, 1, ARRAY[0]);
INSERT INTO mistake (id, university_id, user_id, question, right_answer, updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', 'Seed mistake A', 'a', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', 'Seed mistake B', 'a', now());
-- One official course of each kind per university. Course A is taught by nobody yet and
-- has adminA enrolled as a student, so every course table has a row in each university.
INSERT INTO course (id, university_id, code, title, term, updated_at) VALUES
  ('${SEED.officialA}', '${SEED.uniA}', 'SEED101', 'Seed course A', '2099', now()),
  ('${SEED.officialB}', '${SEED.uniB}', 'SEED101', 'Seed course B', '2099', now());
INSERT INTO course_cover (course_id, university_id, mime, bytes) VALUES
  ('${SEED.officialA}', '${SEED.uniA}', 'image/jpeg', decode('ffd8ffe0', 'hex')),
  ('${SEED.officialB}', '${SEED.uniB}', 'image/jpeg', decode('ffd8ffe0', 'hex'));
INSERT INTO course_topic (id, university_id, course_id, title, updated_at) VALUES
  ('${SEED.officialTopicA}', '${SEED.uniA}', '${SEED.officialA}', 'Seed official topic A', now()),
  ('${SEED.officialTopicB}', '${SEED.uniB}', '${SEED.officialB}', 'Seed official topic B', now());
INSERT INTO course_assessment (id, university_id, course_id, title, type, date, updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.officialA}', 'Seed final A', 'final', '2099-01-01', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.officialB}', 'Seed final B', 'final', '2099-01-01', now());
INSERT INTO course_assessment_done (user_id, assessment_id, university_id)
  SELECT u.id, a.id, a.university_id FROM course_assessment a
  JOIN (VALUES ('${SEED.adminA}'::uuid, '${SEED.uniA}'::uuid), ('${SEED.adminB}', '${SEED.uniB}')) AS u(id, uni) ON u.uni = a.university_id;
INSERT INTO course_session (id, university_id, course_id, weekday, start, "end", updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.officialA}', 6, '09:00', '10:00', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.officialB}', 6, '09:00', '10:00', now());
INSERT INTO enrollment (id, university_id, course_id, user_id, role) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.officialA}', '${SEED.adminA}', 'STUDENT'),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.officialB}', '${SEED.adminB}', 'STUDENT');
INSERT INTO course_topic_progress (id, university_id, user_id, topic_id, status, updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', '${SEED.officialTopicA}', 'studied', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', '${SEED.officialTopicB}', 'studied', now());
INSERT INTO notification (id, university_id, user_id, kind, title) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', 'course', 'Seed notification A'),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', 'course', 'Seed notification B');
INSERT INTO notification_preference (id, university_id, user_id, updated_at) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', now()),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', now());
-- One course document (with its file and a passage) and one tutor conversation per university.
INSERT INTO document (id, university_id, course_id, title, filename, mime, size, status, page_count, updated_at) VALUES
  ('${SEED.docA}', '${SEED.uniA}', '${SEED.officialA}', 'Seed document A', 'a.txt', 'text/plain', 4, 'ready', 1, now()),
  ('${SEED.docB}', '${SEED.uniB}', '${SEED.officialB}', 'Seed document B', 'b.txt', 'text/plain', 4, 'ready', 1, now());
INSERT INTO document_file (document_id, university_id, bytes) VALUES
  ('${SEED.docA}', '${SEED.uniA}', decode('61626364', 'hex')),
  ('${SEED.docB}', '${SEED.uniB}', decode('61626364', 'hex'));
INSERT INTO document_chunk (id, university_id, document_id, course_id, page, position, text) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.docA}', '${SEED.officialA}', 1, 0, 'Seed passage about entropy in university A'),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.docB}', '${SEED.officialB}', 1, 0, 'Seed passage about entropy in university B');
-- A folder of adminA's and adminB's own on their course, with the course document in it, and a study reminder each.
INSERT INTO course_folder (id, university_id, user_id, course_id, name, updated_at) VALUES
  ('0193a000-0000-7000-8000-0000000f01a0', '${SEED.uniA}', '${SEED.adminA}', '${SEED.officialA}', 'Seed folder A', now()),
  ('0193a000-0000-7000-8000-0000000f01b0', '${SEED.uniB}', '${SEED.adminB}', '${SEED.officialB}', 'Seed folder B', now());
INSERT INTO document_place (user_id, document_id, university_id, folder_id) VALUES
  ('${SEED.adminA}', '${SEED.docA}', '${SEED.uniA}', '0193a000-0000-7000-8000-0000000f01a0'),
  ('${SEED.adminB}', '${SEED.docB}', '${SEED.uniB}', '0193a000-0000-7000-8000-0000000f01b0');
INSERT INTO course_link (id, university_id, user_id, course_id, name, url, updated_at) VALUES
  ('0193a000-0000-7000-8000-0000000c11a0', '${SEED.uniA}', '${SEED.adminA}', '${SEED.officialA}', 'Seed link A', 'https://a.example/', now()),
  ('0193a000-0000-7000-8000-0000000c11b0', '${SEED.uniB}', '${SEED.adminB}', '${SEED.officialB}', 'Seed link B', 'https://b.example/', now());
INSERT INTO study_nudge (user_id, university_id, day, slot) VALUES
  ('${SEED.adminA}', '${SEED.uniA}', '2099-01-01', 'day'),
  ('${SEED.adminB}', '${SEED.uniB}', '2099-01-01', 'day');
INSERT INTO study_day (user_id, university_id, day) VALUES
  ('${SEED.adminA}', '${SEED.uniA}', '2099-01-01'),
  ('${SEED.adminB}', '${SEED.uniB}', '2099-01-01');
INSERT INTO tutor_thread (id, university_id, user_id, title, updated_at) VALUES
  ('${SEED.threadA}', '${SEED.uniA}', '${SEED.adminA}', 'Seed thread A', now()),
  ('${SEED.threadB}', '${SEED.uniB}', '${SEED.adminB}', 'Seed thread B', now());
INSERT INTO tutor_message (id, university_id, user_id, thread_id, role, content) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', '${SEED.threadA}', 'user', 'Seed question A'),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', '${SEED.threadB}', 'user', 'Seed question B');
INSERT INTO ai_usage (id, university_id, user_id, feature, model) VALUES
  (gen_random_uuid(), '${SEED.uniA}', '${SEED.adminA}', 'tutor', 'seed'),
  (gen_random_uuid(), '${SEED.uniB}', '${SEED.adminB}', 'tutor', 'seed');
`;

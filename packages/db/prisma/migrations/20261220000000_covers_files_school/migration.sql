-- Courses get a colour and an optional cover photo, and their code becomes optional. People can add the school they study
-- at. Photos and voice recordings can be added to courses and notes, and are private to the person who added them.

-- The school or university a person typed in Settings. (Departments of a personal space are rows in department.)
ALTER TABLE users ADD COLUMN school TEXT;
ALTER TABLE users ADD CONSTRAINT users_school CHECK (school IS NULL OR length(school) BETWEEN 1 AND 160);
GRANT UPDATE (school) ON users TO app_rls;

-- Codes such as EE321 are optional. Two courses without one never clash (NULLs are distinct in the unique index).
ALTER TABLE course ALTER COLUMN code DROP NOT NULL;
-- A colour name the website knows; NULL picks one from the course itself. cover_at is set while the course has a cover photo.
ALTER TABLE course ADD COLUMN color TEXT;
ALTER TABLE course ADD COLUMN cover_at TIMESTAMPTZ(3);
ALTER TABLE course ADD CONSTRAINT course_color CHECK (color IS NULL OR color ~ '^[a-z]{3,16}$');

CREATE TABLE "course_cover" (
    "course_id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "mime" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,

    CONSTRAINT "course_cover_pkey" PRIMARY KEY ("course_id")
);
CREATE UNIQUE INDEX "course_cover_course_id_university_id_key" ON "course_cover"("course_id", "university_id");
ALTER TABLE "course_cover" ADD CONSTRAINT "course_cover_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "course_cover" ADD CONSTRAINT "course_cover_course_id_university_id_fkey" FOREIGN KEY ("course_id", "university_id") REFERENCES "course"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE course_cover ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_cover FORCE ROW LEVEL SECURITY;
-- Everyone on the course sees its cover; its staff set it.
CREATE POLICY course_cover_read ON course_cover FOR SELECT
  USING (university_id = app_current_university() AND app_on_course(course_id));
CREATE POLICY course_cover_edit ON course_cover FOR ALL
  USING (university_id = app_current_university() AND app_can_edit_course(course_id))
  WITH CHECK (university_id = app_current_university() AND app_can_edit_course(course_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON course_cover TO app_rls;

-- A person's own photos and recordings, on a course or a note (kind photo or audio), and files on their way to becoming
-- course materials (kind upload). The bytes come and go in parts: the host limits each request to about 4.5 MB.
CREATE TABLE "study_file" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID,
    "note_id" UUID,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "parts" INTEGER NOT NULL,
    "duration_sec" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'uploading',
    "thumb" BYTEA,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "study_file_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "study_file_part" (
    "file_id" UUID NOT NULL,
    "n" INTEGER NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "bytes" BYTEA NOT NULL,

    CONSTRAINT "study_file_part_pkey" PRIMARY KEY ("file_id", "n")
);
CREATE INDEX "study_file_university_id_user_id_idx" ON "study_file"("university_id", "user_id");
CREATE INDEX "study_file_course_id_idx" ON "study_file"("course_id");
CREATE INDEX "study_file_note_id_idx" ON "study_file"("note_id");
-- A part, or a note's file, always belongs to the same person as the file or the note.
CREATE UNIQUE INDEX "study_file_id_user_id_key" ON "study_file"("id", "user_id");
CREATE UNIQUE INDEX "study_note_id_user_id_key" ON "study_note"("id", "user_id");

ALTER TABLE "study_file" ADD CONSTRAINT "study_file_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "study_file" ADD CONSTRAINT "study_file_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "study_file" ADD CONSTRAINT "study_file_course_id_university_id_fkey" FOREIGN KEY ("course_id", "university_id") REFERENCES "course"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "study_file" ADD CONSTRAINT "study_file_note_id_user_id_fkey" FOREIGN KEY ("note_id", "user_id") REFERENCES "study_note"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "study_file_part" ADD CONSTRAINT "study_file_part_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "study_file_part" ADD CONSTRAINT "study_file_part_file_id_user_id_fkey" FOREIGN KEY ("file_id", "user_id") REFERENCES "study_file"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE study_file
  ADD CONSTRAINT study_file_kind CHECK (kind IN ('photo', 'audio', 'upload')),
  ADD CONSTRAINT study_file_status CHECK (status IN ('uploading', 'ready')),
  ADD CONSTRAINT study_file_place CHECK (course_id IS NOT NULL OR note_id IS NOT NULL),
  ADD CONSTRAINT study_file_numbers CHECK (size > 0 AND parts BETWEEN 1 AND 40 AND (duration_sec IS NULL OR duration_sec >= 0));
ALTER TABLE study_file_part ADD CONSTRAINT study_file_part_numbers CHECK (n >= 0 AND octet_length(bytes) > 0);

ALTER TABLE study_file      ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_file      FORCE ROW LEVEL SECURITY;
ALTER TABLE study_file_part ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_file_part FORCE ROW LEVEL SECURITY;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['study_file', 'study_file_part'] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (university_id = app_current_university() AND user_id = app_current_user()) '
      'WITH CHECK (university_id = app_current_university() AND user_id = app_current_user())',
      t || '_own', t);
  END LOOP;
END
$$;
GRANT SELECT, INSERT, UPDATE, DELETE ON study_file, study_file_part TO app_rls;

-- "Delete my account" also erases the new tables. Everything else is as in 20261209090000_delete_account.
CREATE OR REPLACE FUNCTION app_delete_me() RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_me uuid := app_current_user();
  v_ctx text := current_setting('app.university_id', true);
  v_uni uuid;
  t text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = 'insufficient_privilege';
  END IF;

  FOR v_uni IN
    SELECT m.university_id FROM membership m JOIN university u ON u.id = m.university_id
    WHERE m.user_id = v_me AND m.role = 'UNIVERSITY_ADMIN' AND u.kind = 'university'
  LOOP
    PERFORM set_config('app.university_id', v_uni::text, true);
    IF NOT EXISTS (SELECT 1 FROM membership WHERE university_id = v_uni AND role = 'UNIVERSITY_ADMIN' AND user_id <> v_me) THEN
      RAISE EXCEPTION 'last university admin' USING ERRCODE = 'check_violation', DETAIL = v_uni::text;
    END IF;
  END LOOP;

  FOR v_uni IN
    SELECT u.id FROM university u JOIN membership m ON m.university_id = u.id AND m.user_id = v_me
    WHERE u.kind = 'personal'
  LOOP
    PERFORM set_config('app.university_id', v_uni::text, true);
    IF EXISTS (SELECT 1 FROM membership WHERE university_id = v_uni AND user_id <> v_me) THEN
      RAISE EXCEPTION 'personal space has other members' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM set_config('app.erasing', v_uni::text, true);
    -- Children before parents.
    FOREACH t IN ARRAY ARRAY[
      'study_file_part', 'study_file', 'course_cover',
      'document_chunk', 'document_file', 'document', 'tutor_message', 'tutor_thread', 'ai_usage',
      'notification', 'notification_preference', 'course_topic_progress', 'enrollment',
      'course_session', 'course_assessment', 'course_topic', 'mistake', 'quiz_attempt', 'quiz_question', 'quiz',
      'flashcard', 'study_note', 'planner_item', 'fixed_event', 'assessment', 'study_topic', 'study_course',
      'planner_settings', 'course', 'audit_event', 'membership', 'department'
    ] LOOP
      EXECUTE format('DELETE FROM %I WHERE university_id = $1', t) USING v_uni;
    END LOOP;
    DELETE FROM university WHERE id = v_uni;
  END LOOP;

  PERFORM set_config('app.erasing', '', true);
  PERFORM set_config('app.university_id', coalesce(v_ctx, ''), true);
  DELETE FROM users WHERE id = v_me;
END
$$;

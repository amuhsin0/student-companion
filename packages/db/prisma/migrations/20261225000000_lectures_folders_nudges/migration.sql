-- Lectures with topics inside, a person's own folders for a course's files, and study reminders.

-- ============================================================================
-- Lectures: a course's topic list can hold lectures, and a lecture can hold topics (one level).
-- ============================================================================
ALTER TABLE "course_topic" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'topic';
ALTER TABLE "course_topic" ADD COLUMN "parent_id" UUID;
CREATE INDEX "course_topic_parent_id_idx" ON "course_topic"("parent_id");
ALTER TABLE "course_topic" ADD CONSTRAINT "course_topic_parent_id_university_id_fkey" FOREIGN KEY ("parent_id", "university_id") REFERENCES "course_topic"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE course_topic
  ADD CONSTRAINT course_topic_kind CHECK (kind IN ('topic', 'lecture')),
  -- A lecture is never inside anything, and nothing is inside itself.
  ADD CONSTRAINT course_topic_parent CHECK (parent_id IS NULL OR (kind = 'topic' AND parent_id <> id));

-- ============================================================================
-- Folders: each person's own, on one course. Photos and recordings carry their folder; course materials, which
-- the whole course shares, are placed in a folder per person (document_place).
-- ============================================================================
CREATE TABLE "course_folder" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "course_folder_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "course_folder_university_id_user_id_idx" ON "course_folder"("university_id", "user_id");
CREATE INDEX "course_folder_course_id_idx" ON "course_folder"("course_id");
ALTER TABLE "course_folder" ADD CONSTRAINT "course_folder_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "course_folder" ADD CONSTRAINT "course_folder_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "course_folder" ADD CONSTRAINT "course_folder_course_id_university_id_fkey" FOREIGN KEY ("course_id", "university_id") REFERENCES "course"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE course_folder ADD CONSTRAINT course_folder_name CHECK (length(name) BETWEEN 1 AND 80 AND position >= 0);

ALTER TABLE "study_file" ADD COLUMN "folder_id" UUID;
CREATE INDEX "study_file_folder_id_idx" ON "study_file"("folder_id");
-- Deleting a folder leaves its files on the course, outside any folder.
ALTER TABLE "study_file" ADD CONSTRAINT "study_file_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "course_folder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "document_place" (
    "user_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "folder_id" UUID NOT NULL,

    CONSTRAINT "document_place_pkey" PRIMARY KEY ("user_id", "document_id")
);
CREATE INDEX "document_place_folder_id_idx" ON "document_place"("folder_id");
ALTER TABLE "document_place" ADD CONSTRAINT "document_place_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "document_place" ADD CONSTRAINT "document_place_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_place" ADD CONSTRAINT "document_place_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_place" ADD CONSTRAINT "document_place_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "course_folder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE course_folder  ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_folder  FORCE ROW LEVEL SECURITY;
ALTER TABLE document_place ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_place FORCE ROW LEVEL SECURITY;
-- Each person sees and changes only their own folders, on courses they can see.
CREATE POLICY course_folder_own ON course_folder
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user()
              AND EXISTS (SELECT 1 FROM course c WHERE c.id = course_id));
-- A material goes only into one of the person's own folders on the material's own course.
CREATE POLICY document_place_own ON document_place
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user()
              AND EXISTS (SELECT 1 FROM course_folder f JOIN document d ON d.course_id = f.course_id
                          WHERE f.id = folder_id AND d.id = document_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON course_folder, document_place TO app_rls;

-- A photo or recording goes only into one of its owner's folders on its own course.
DROP POLICY study_file_own ON study_file;
CREATE POLICY study_file_own ON study_file
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user()
              AND (folder_id IS NULL OR EXISTS (SELECT 1 FROM course_folder f WHERE f.id = folder_id AND f.course_id = study_file.course_id)));

-- ============================================================================
-- Study reminders: a new kind of notification, written by the background tick at the person's usual study time.
-- ============================================================================
ALTER TABLE notification DROP CONSTRAINT notification_kind;
ALTER TABLE notification ADD CONSTRAINT notification_kind
  CHECK (kind IN ('announcement', 'course_change', 'enrolled', 'deadline', 'at_risk', 'ai_budget', 'study'));
ALTER TABLE notification_preference DROP CONSTRAINT notification_preference_muted;
ALTER TABLE notification_preference ADD CONSTRAINT notification_preference_muted
  CHECK (muted <@ ARRAY['announcement', 'course_change', 'enrolled', 'deadline', 'at_risk', 'ai_budget', 'study']::TEXT[]);
-- When study reminders come ('HH:MM' in the person's time zone). Null: at the time they usually study.
ALTER TABLE "notification_preference" ADD COLUMN "study_time" TEXT;
ALTER TABLE notification_preference ADD CONSTRAINT notification_preference_study_time
  CHECK (study_time IS NULL OR study_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- Which study reminders were written, by the day they were for (in the person's time zone). Kept apart from the
-- notifications so deleting one does not bring it back, and so reminders that went unanswered can be counted.
CREATE TABLE "study_nudge" (
    "user_id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "slot" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "study_nudge_pkey" PRIMARY KEY ("user_id", "university_id", "day", "slot")
);
ALTER TABLE "study_nudge" ADD CONSTRAINT "study_nudge_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "study_nudge" ADD CONSTRAINT "study_nudge_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE study_nudge ADD CONSTRAINT study_nudge_slot CHECK (slot IN ('day', 'saver', 'streak'));
ALTER TABLE study_nudge ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_nudge FORCE ROW LEVEL SECURITY;
CREATE POLICY study_nudge_own ON study_nudge
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());
GRANT SELECT, INSERT, UPDATE, DELETE ON study_nudge TO app_rls;

-- Pushes now say what kind they are, so a phone can replace an older study reminder with a newer one.
DROP FUNCTION app_push_claim(int);
CREATE FUNCTION app_push_claim(p_limit int) RETURNS TABLE (
  notification_id uuid, endpoint text, p256dh text, auth text, title text, body text, link text, kind text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM set_config('app.pushing', 'on', true);
  RETURN QUERY
    WITH picked AS (
      UPDATE notification n SET push_due = false
      WHERE n.id IN (
        SELECT x.id FROM notification x WHERE x.push_due ORDER BY x.created_at
        LIMIT least(greatest(p_limit, 1), 500) FOR UPDATE SKIP LOCKED)
      RETURNING n.id, n.university_id, n.user_id, n.kind, n.title, n.body, n.link, n.read_at, n.created_at)
    SELECT p.id, s.endpoint, s.p256dh, s.auth, p.title, p.body, p.link, p.kind
    FROM picked p
    JOIN push_subscription s ON s.user_id = p.user_id
    WHERE p.read_at IS NULL
      AND p.created_at > now() - interval '1 day'
      AND NOT EXISTS (
        SELECT 1 FROM notification_preference np
        WHERE np.university_id = p.university_id AND np.user_id = p.user_id AND p.kind = ANY(np.muted));
  PERFORM set_config('app.pushing', '', true);
END
$$;
REVOKE ALL ON FUNCTION app_push_claim(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_push_claim(int) TO app_rls;

-- The daily email leaves study reminders out: they are about that moment, and stale by the next morning.
-- Everything else is as in 20261218000000_email_digest.
CREATE OR REPLACE FUNCTION app_email_claim(p_limit int) RETURNS TABLE (
  user_id uuid, email text, display_name text, locale text, since timestamptz, items jsonb, total int)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM set_config('app.emailing', 'on', true);
  RETURN QUERY
    WITH zone AS (
      -- A zone Postgres does not know would stop everyone's emails, so those count as UTC.
      SELECT DISTINCT ON (s.user_id) s.user_id AS uid, s.timezone AS tz
      FROM planner_settings s
      WHERE s.timezone IN (SELECT name FROM pg_timezone_names)
      ORDER BY s.user_id, s.updated_at DESC
    ), pending AS (
      SELECT n.user_id AS uid, n.title, n.body, n.link, n.created_at AS at
      FROM notification n
      WHERE n.read_at IS NULL AND n.created_at > now() - interval '7 days' AND n.kind <> 'study'
        AND NOT EXISTS (
          SELECT 1 FROM notification_preference np
          WHERE np.university_id = n.university_id AND np.user_id = n.user_id AND n.kind = ANY(np.muted))
    ), due AS (
      SELECT u.id AS uid, u.email_digest_at AS prev
      FROM users u
      LEFT JOIN zone z ON z.uid = u.id
      WHERE u.email_digest
        AND (now() AT TIME ZONE coalesce(z.tz, 'UTC'))::time >= time '07:00'
        AND (now() AT TIME ZONE coalesce(z.tz, 'UTC'))::time < time '21:00'
        AND (u.email_digest_at IS NULL
             OR (u.email_digest_at AT TIME ZONE coalesce(z.tz, 'UTC'))::date < (now() AT TIME ZONE coalesce(z.tz, 'UTC'))::date)
        AND EXISTS (SELECT 1 FROM pending p WHERE p.uid = u.id AND p.at > coalesce(u.email_digest_at, '-infinity'))
      ORDER BY u.email_digest_at NULLS FIRST
      LIMIT least(greatest(p_limit, 1), 100)
      FOR UPDATE OF u SKIP LOCKED
    ), marked AS (
      UPDATE users u SET email_digest_at = now() FROM due
      WHERE u.id = due.uid
      RETURNING u.id AS uid, u.email AS addr, u.display_name AS name, u.locale AS lang, due.prev
    )
    SELECT m.uid, m.addr, m.name, m.lang, m.prev,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'body', x.body, 'link', x.link) ORDER BY x.at DESC), '[]'::jsonb)
         FROM (SELECT * FROM pending p WHERE p.uid = m.uid AND p.at > coalesce(m.prev, '-infinity') ORDER BY p.at DESC LIMIT 20) x),
      (SELECT count(*)::int FROM pending p WHERE p.uid = m.uid AND p.at > coalesce(m.prev, '-infinity'))
    FROM marked m;
  PERFORM set_config('app.emailing', '', true);
END
$$;

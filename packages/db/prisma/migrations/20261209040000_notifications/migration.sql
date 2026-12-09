-- Notifications: in-app messages for one person, and which kinds they have turned off.

CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "link" TEXT,
    "course_id" UUID,
    "dedupe_key" TEXT,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notification_preference" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "muted" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_preference_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "notification_user_id_dedupe_key_key" ON "notification"("user_id", "dedupe_key");
CREATE INDEX "notification_university_id_user_id_created_at_idx" ON "notification"("university_id", "user_id", "created_at");
CREATE UNIQUE INDEX "notification_preference_university_id_user_id_key" ON "notification_preference"("university_id", "user_id");

ALTER TABLE "notification" ADD CONSTRAINT "notification_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE notification ADD CONSTRAINT notification_kind CHECK (kind IN ('announcement', 'course_change', 'enrolled', 'deadline', 'at_risk'));
-- Links stay inside the web app.
ALTER TABLE notification ADD CONSTRAINT notification_link CHECK (link IS NULL OR (link LIKE '/%' AND link NOT LIKE '//%'));
ALTER TABLE notification_preference ADD CONSTRAINT notification_preference_muted
  CHECK (muted <@ ARRAY['announcement', 'course_change', 'enrolled', 'deadline', 'at_risk']::TEXT[]);

-- ============================================================================
-- Row-level security
-- ============================================================================
ALTER TABLE notification            ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification            FORCE ROW LEVEL SECURITY;
ALTER TABLE notification_preference ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_preference FORCE ROW LEVEL SECURITY;

-- Each person reads, marks read and deletes only their own, and may write their own reminders.
CREATE POLICY notification_own ON notification
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());

-- Course staff may write to someone enrolled on a course they can edit, and to no one else.
-- They cannot read what they wrote: the rows belong to the recipient.
CREATE POLICY notification_course_staff ON notification FOR INSERT
  WITH CHECK (
    university_id = app_current_university()
    AND course_id IS NOT NULL
    AND app_can_edit_course(course_id)
    AND EXISTS (SELECT 1 FROM enrollment e WHERE e.course_id = notification.course_id AND e.user_id = notification.user_id));

CREATE POLICY notification_preference_own ON notification_preference
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());

GRANT SELECT, INSERT, UPDATE, DELETE ON notification, notification_preference TO app_rls;

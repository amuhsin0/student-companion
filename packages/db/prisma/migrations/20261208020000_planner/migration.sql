-- CreateTable
CREATE TABLE "planner_settings" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "start_time" TEXT NOT NULL DEFAULT '16:00',
    "end_time" TEXT NOT NULL DEFAULT '23:00',
    "daily_minutes" INTEGER NOT NULL DEFAULT 180,
    "session_minutes" INTEGER NOT NULL DEFAULT 50,
    "break_minutes" INTEGER NOT NULL DEFAULT 10,
    "days_off" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "horizon_days" INTEGER NOT NULL DEFAULT 14,
    "planned_at" TIMESTAMPTZ(3),
    "last_report" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "planner_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "study_course" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "difficulty" INTEGER NOT NULL DEFAULT 3,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "study_course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "study_topic" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "study_topic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "time" TEXT,
    "topic_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "done" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fixed_event" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "weekday" INTEGER,
    "date" DATE,
    "start" TEXT,
    "end" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fixed_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "planner_item" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "start" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "course_id" UUID,
    "assessment_id" UUID,
    "topic_id" UUID,
    "why" TEXT,
    "rescheduled_from" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "planner_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "planner_settings_university_id_user_id_key" ON "planner_settings"("university_id", "user_id");

-- CreateIndex
CREATE INDEX "study_course_university_id_user_id_idx" ON "study_course"("university_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "study_course_id_user_id_key" ON "study_course"("id", "user_id");

-- CreateIndex
CREATE INDEX "study_topic_university_id_user_id_idx" ON "study_topic"("university_id", "user_id");

-- CreateIndex
CREATE INDEX "study_topic_course_id_idx" ON "study_topic"("course_id");

-- CreateIndex
CREATE INDEX "assessment_university_id_user_id_date_idx" ON "assessment"("university_id", "user_id", "date");

-- CreateIndex
CREATE INDEX "fixed_event_university_id_user_id_idx" ON "fixed_event"("university_id", "user_id");

-- CreateIndex
CREATE INDEX "planner_item_university_id_user_id_date_idx" ON "planner_item"("university_id", "user_id", "date");

-- AddForeignKey
ALTER TABLE "planner_settings" ADD CONSTRAINT "planner_settings_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planner_settings" ADD CONSTRAINT "planner_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_course" ADD CONSTRAINT "study_course_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_course" ADD CONSTRAINT "study_course_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_topic" ADD CONSTRAINT "study_topic_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_topic" ADD CONSTRAINT "study_topic_course_id_user_id_fkey" FOREIGN KEY ("course_id", "user_id") REFERENCES "study_course"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment" ADD CONSTRAINT "assessment_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment" ADD CONSTRAINT "assessment_course_id_user_id_fkey" FOREIGN KEY ("course_id", "user_id") REFERENCES "study_course"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixed_event" ADD CONSTRAINT "fixed_event_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixed_event" ADD CONSTRAINT "fixed_event_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planner_item" ADD CONSTRAINT "planner_item_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planner_item" ADD CONSTRAINT "planner_item_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- Checks that Prisma cannot express. Kinds and statuses are text because some
-- values contain hyphens; these keep them to the planner engine's values.
-- ============================================================================
ALTER TABLE planner_settings
  ADD CONSTRAINT planner_settings_times CHECK (start_time ~ '^([01]\d|2[0-3]):[0-5]\d$' AND end_time ~ '^([01]\d|2[0-3]):[0-5]\d$' AND start_time < end_time),
  ADD CONSTRAINT planner_settings_numbers CHECK (daily_minutes BETWEEN 30 AND 720 AND session_minutes BETWEEN 15 AND 180 AND break_minutes BETWEEN 0 AND 60 AND horizon_days BETWEEN 1 AND 28),
  ADD CONSTRAINT planner_settings_days_off CHECK (days_off <@ ARRAY[0,1,2,3,4,5,6]);
ALTER TABLE study_course ADD CONSTRAINT study_course_difficulty CHECK (difficulty BETWEEN 1 AND 5);
ALTER TABLE study_topic ADD CONSTRAINT study_topic_status CHECK (status IN ('new', 'studied', 'mastered'));
ALTER TABLE assessment
  ADD CONSTRAINT assessment_type CHECK (type IN ('final', 'midterm', 'quiz', 'lab', 'assignment', 'project', 'report')),
  ADD CONSTRAINT assessment_time CHECK (time IS NULL OR time ~ '^([01]\d|2[0-3]):[0-5]\d$');
ALTER TABLE fixed_event
  ADD CONSTRAINT fixed_event_kind CHECK (kind IN ('class', 'university', 'personal')),
  ADD CONSTRAINT fixed_event_when CHECK ((weekday IS NULL) <> (date IS NULL) AND (weekday IS NULL OR weekday BETWEEN 0 AND 6)),
  ADD CONSTRAINT fixed_event_hours CHECK ((start IS NULL) = ("end" IS NULL) AND (start IS NULL OR start < "end"));
ALTER TABLE planner_item
  ADD CONSTRAINT planner_item_source CHECK (source IN ('auto', 'student')),
  ADD CONSTRAINT planner_item_start CHECK (start ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  ADD CONSTRAINT planner_item_minutes CHECK (minutes BETWEEN 5 AND 600);

-- ============================================================================
-- Row-level security: a student's plan is theirs alone, inside the current
-- university. Staff of the same university do not see it either.
-- ============================================================================
ALTER TABLE study_course ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_course FORCE ROW LEVEL SECURITY;
ALTER TABLE study_topic  ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_topic  FORCE ROW LEVEL SECURITY;
ALTER TABLE assessment   ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment   FORCE ROW LEVEL SECURITY;
ALTER TABLE fixed_event  ENABLE ROW LEVEL SECURITY;
ALTER TABLE fixed_event  FORCE ROW LEVEL SECURITY;
ALTER TABLE planner_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE planner_item FORCE ROW LEVEL SECURITY;
ALTER TABLE planner_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE planner_settings FORCE ROW LEVEL SECURITY;

CREATE POLICY planner_settings_own ON planner_settings
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());
CREATE POLICY study_course_own ON study_course
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());
CREATE POLICY study_topic_own ON study_topic
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());
CREATE POLICY assessment_own ON assessment
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());
CREATE POLICY fixed_event_own ON fixed_event
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());
CREATE POLICY planner_item_own ON planner_item
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());

-- Membership itself is checked by the API (TenantGuard) before it sets app.university_id,
-- and the policies above only accept rows for that university and the signed-in user.

-- The table owner (the role running this migration, which app_planner_due() below runs as)
-- may read every student's settings row, so the hourly job can find plans to roll forward.
-- The API's role is never the owner, so this policy never applies to it.
DO $$
BEGIN
  EXECUTE format('CREATE POLICY planner_settings_owner_sweep ON planner_settings FOR SELECT TO %I USING (true)', current_user);
END
$$;

-- For the hourly roll-forward job: who has a plan, in which zone, and when it was last
-- built. Ids and times only; the job then reads each plan under that student's identity.
CREATE FUNCTION app_planner_due() RETURNS TABLE (university_id uuid, user_id uuid, timezone text, planned_at timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT s.university_id, s.user_id, s.timezone, s.planned_at
    FROM planner_settings s
$$;
REVOKE ALL ON FUNCTION app_planner_due() FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON planner_settings, study_course, study_topic, assessment, fixed_event, planner_item TO app_rls;
GRANT EXECUTE ON FUNCTION app_planner_due() TO app_rls;

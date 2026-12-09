-- My Courses: official courses, their topics, assessments and timetable, enrolments,
-- and each student's own progress on official topics.

-- CreateTable
CREATE TABLE "course" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "department_id" UUID,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "difficulty" INTEGER NOT NULL DEFAULT 3,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "content_updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_topic" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "course_topic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_assessment" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "time" TEXT,
    "weight_percent" INTEGER,
    "topic_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "course_assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_session" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'lecture',
    "weekday" INTEGER NOT NULL,
    "start" TEXT NOT NULL,
    "end" TEXT NOT NULL,
    "location" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "course_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollment" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'STUDENT',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_topic_progress" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "topic_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "course_topic_progress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "course_university_id_idx" ON "course"("university_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_id_university_id_key" ON "course"("id", "university_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_university_id_code_term_key" ON "course"("university_id", "code", "term");

-- CreateIndex
CREATE INDEX "course_topic_course_id_idx" ON "course_topic"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_topic_id_university_id_key" ON "course_topic"("id", "university_id");

-- CreateIndex
CREATE INDEX "course_assessment_course_id_idx" ON "course_assessment"("course_id");

-- CreateIndex
CREATE INDEX "course_session_course_id_idx" ON "course_session"("course_id");

-- CreateIndex
CREATE INDEX "enrollment_university_id_user_id_idx" ON "enrollment"("university_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrollment_course_id_user_id_key" ON "enrollment"("course_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_topic_progress_user_id_topic_id_key" ON "course_topic_progress"("user_id", "topic_id");

-- AddForeignKey
ALTER TABLE "course" ADD CONSTRAINT "course_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course" ADD CONSTRAINT "course_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_topic" ADD CONSTRAINT "course_topic_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_topic" ADD CONSTRAINT "course_topic_course_id_university_id_fkey" FOREIGN KEY ("course_id", "university_id") REFERENCES "course"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_assessment" ADD CONSTRAINT "course_assessment_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_assessment" ADD CONSTRAINT "course_assessment_course_id_university_id_fkey" FOREIGN KEY ("course_id", "university_id") REFERENCES "course"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_session" ADD CONSTRAINT "course_session_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_session" ADD CONSTRAINT "course_session_course_id_university_id_fkey" FOREIGN KEY ("course_id", "university_id") REFERENCES "course"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment" ADD CONSTRAINT "enrollment_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment" ADD CONSTRAINT "enrollment_course_id_university_id_fkey" FOREIGN KEY ("course_id", "university_id") REFERENCES "course"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment" ADD CONSTRAINT "enrollment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_topic_progress" ADD CONSTRAINT "course_topic_progress_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_topic_progress" ADD CONSTRAINT "course_topic_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_topic_progress" ADD CONSTRAINT "course_topic_progress_topic_id_university_id_fkey" FOREIGN KEY ("topic_id", "university_id") REFERENCES "course_topic"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- Checks
-- ============================================================================
ALTER TABLE course ADD CONSTRAINT course_values CHECK (difficulty BETWEEN 1 AND 5 AND length(code) BETWEEN 1 AND 32 AND length(term) BETWEEN 1 AND 32);
ALTER TABLE course_assessment
  ADD CONSTRAINT course_assessment_type CHECK (type IN ('final', 'midterm', 'quiz', 'lab', 'assignment', 'project', 'report')),
  ADD CONSTRAINT course_assessment_time CHECK (time IS NULL OR time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  ADD CONSTRAINT course_assessment_weight CHECK (weight_percent IS NULL OR weight_percent BETWEEN 0 AND 100);
ALTER TABLE course_session
  ADD CONSTRAINT course_session_kind CHECK (kind IN ('lecture', 'lab', 'tutorial', 'seminar')),
  ADD CONSTRAINT course_session_when CHECK (
    weekday BETWEEN 0 AND 6
    AND start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "end" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND start < "end");
ALTER TABLE enrollment ADD CONSTRAINT enrollment_role CHECK (role IN ('STUDENT', 'LECTURER'));
ALTER TABLE course_topic_progress ADD CONSTRAINT course_topic_progress_status CHECK (status IN ('new', 'studied', 'mastered'));

-- ============================================================================
-- Who may change a course. Reading is open to the whole university.
-- ============================================================================

-- A University Admin, or a Department Admin of the course's department.
CREATE FUNCTION app_is_course_admin(p_department uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM membership
    WHERE user_id = app_current_user() AND university_id = app_current_university()
      AND (role = 'UNIVERSITY_ADMIN' OR (role = 'DEPARTMENT_ADMIN' AND department_id = p_department)))
$$;

-- A lecturer enrolled on the course.
CREATE FUNCTION app_teaches(p_course uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM enrollment
    WHERE course_id = p_course AND user_id = app_current_user() AND role = 'LECTURER'
      AND university_id = app_current_university())
$$;

CREATE FUNCTION app_can_edit_course(p_course uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT app_teaches(p_course) OR EXISTS (SELECT 1 FROM course c WHERE c.id = p_course AND app_is_course_admin(c.department_id))
$$;

-- ============================================================================
-- Row-level security
-- ============================================================================
ALTER TABLE course                ENABLE ROW LEVEL SECURITY;
ALTER TABLE course                FORCE ROW LEVEL SECURITY;
ALTER TABLE course_topic          ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_topic          FORCE ROW LEVEL SECURITY;
ALTER TABLE course_assessment     ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_assessment     FORCE ROW LEVEL SECURITY;
ALTER TABLE course_session        ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_session        FORCE ROW LEVEL SECURITY;
ALTER TABLE enrollment            ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollment            FORCE ROW LEVEL SECURITY;
ALTER TABLE course_topic_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_topic_progress FORCE ROW LEVEL SECURITY;

CREATE POLICY course_read ON course FOR SELECT USING (university_id = app_current_university());
CREATE POLICY course_insert ON course FOR INSERT
  WITH CHECK (university_id = app_current_university() AND app_is_course_admin(department_id));
-- Lecturers update their own course's details (the API limits which); admins any in their remit.
CREATE POLICY course_update ON course FOR UPDATE
  USING (university_id = app_current_university() AND (app_teaches(id) OR app_is_course_admin(department_id)))
  WITH CHECK (university_id = app_current_university() AND (app_teaches(id) OR app_is_course_admin(department_id)));
CREATE POLICY course_delete ON course FOR DELETE
  USING (university_id = app_current_university() AND app_is_course_admin(department_id));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['course_topic', 'course_assessment', 'course_session'] LOOP
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (university_id = app_current_university())', t || '_read', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (university_id = app_current_university() AND app_can_edit_course(course_id)) '
      'WITH CHECK (university_id = app_current_university() AND app_can_edit_course(course_id))',
      t || '_edit', t);
  END LOOP;
END
$$;

-- Enrolments are readable inside the university (the API shows a student only their own,
-- and a roster only to the course's staff); only admins enrol and unenrol.
CREATE POLICY enrollment_read ON enrollment FOR SELECT USING (university_id = app_current_university());
CREATE POLICY enrollment_write ON enrollment FOR ALL
  USING (university_id = app_current_university() AND EXISTS (SELECT 1 FROM course c WHERE c.id = course_id AND app_is_course_admin(c.department_id)))
  WITH CHECK (university_id = app_current_university() AND EXISTS (SELECT 1 FROM course c WHERE c.id = course_id AND app_is_course_admin(c.department_id)));

CREATE POLICY course_topic_progress_own ON course_topic_progress
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());

GRANT SELECT, INSERT, UPDATE, DELETE ON course, course_topic, course_assessment, course_session, enrollment, course_topic_progress TO app_rls;
GRANT EXECUTE ON FUNCTION app_is_course_admin(uuid), app_teaches(uuid), app_can_edit_course(uuid) TO app_rls;

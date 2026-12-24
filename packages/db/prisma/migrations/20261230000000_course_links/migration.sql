-- Useful links: web pages a person keeps on a course (a video, a program to download), each under a name of their own.
CREATE TABLE "course_link" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "course_link_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "course_link_university_id_user_id_idx" ON "course_link"("university_id", "user_id");
CREATE INDEX "course_link_course_id_idx" ON "course_link"("course_id");
ALTER TABLE "course_link" ADD CONSTRAINT "course_link_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "course_link" ADD CONSTRAINT "course_link_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "course_link" ADD CONSTRAINT "course_link_course_id_university_id_fkey" FOREIGN KEY ("course_id", "university_id") REFERENCES "course"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE course_link
  ADD CONSTRAINT course_link_name CHECK (length(name) BETWEEN 1 AND 80),
  -- Web pages only: an address such as javascript:… would run in the app when tapped.
  ADD CONSTRAINT course_link_url CHECK (length(url) <= 2000 AND url ~* '^https?://[^[:space:]]+$');

-- Each person sees and changes only their own, and only on a course they can see.
ALTER TABLE course_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_link FORCE ROW LEVEL SECURITY;
CREATE POLICY course_link_own ON course_link
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user()
              AND EXISTS (SELECT 1 FROM course c WHERE c.id = course_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON course_link TO app_rls;

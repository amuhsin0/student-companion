-- Days someone studied without a session or a quiz to show for it: they marked a topic studied, or went through flashcards.
-- With the finished sessions and quizzes, these are the days a streak is counted from.
CREATE TABLE "study_day" (
    "user_id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "day" DATE NOT NULL,

    CONSTRAINT "study_day_pkey" PRIMARY KEY ("user_id", "university_id", "day")
);
ALTER TABLE "study_day" ADD CONSTRAINT "study_day_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "study_day" ADD CONSTRAINT "study_day_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE study_day ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_day FORCE ROW LEVEL SECURITY;
CREATE POLICY study_day_own ON study_day
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user());
GRANT SELECT, INSERT, UPDATE, DELETE ON study_day TO app_rls;

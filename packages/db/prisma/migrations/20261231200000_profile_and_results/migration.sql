-- More of a person's own in Settings › Profile (a photo, their college, their year and a goal), and how a finished exam went:
-- one of five words, and the mark if they want to keep it.
--
-- Everything is optional and new, so the version of the API this replaces goes on working for the minute both run.

-- ============================================================================
-- The person
-- ============================================================================
ALTER TABLE users
  ADD COLUMN college TEXT,
  -- 1 to 7; 8 is a postgraduate.
  ADD COLUMN study_year INTEGER,
  -- A line of their own, shown on their profile.
  ADD COLUMN goal TEXT,
  -- Set while they have a profile photo.
  ADD COLUMN photo_at TIMESTAMPTZ(3);
ALTER TABLE users ADD CONSTRAINT users_college CHECK (college IS NULL OR length(college) BETWEEN 1 AND 160);
ALTER TABLE users ADD CONSTRAINT users_study_year CHECK (study_year IS NULL OR study_year BETWEEN 1 AND 8);
ALTER TABLE users ADD CONSTRAINT users_goal CHECK (goal IS NULL OR length(goal) BETWEEN 1 AND 160);
GRANT UPDATE (college, study_year, goal, photo_at) ON users TO app_rls;

-- Their photo. Not tied to a university, and seen by nobody but them.
CREATE TABLE user_photo (
    user_id UUID NOT NULL,
    mime TEXT NOT NULL,
    bytes BYTEA NOT NULL,

    CONSTRAINT user_photo_pkey PRIMARY KEY (user_id)
);
ALTER TABLE user_photo ADD CONSTRAINT user_photo_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE user_photo ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_photo FORCE ROW LEVEL SECURITY;
CREATE POLICY user_photo_own ON user_photo
  USING (user_id = app_current_user()) WITH CHECK (user_id = app_current_user());
GRANT SELECT, INSERT, UPDATE, DELETE ON user_photo TO app_rls;

-- ============================================================================
-- How an exam or assignment went: on the student's own ones, and on a course's for each student
-- ============================================================================
ALTER TABLE assessment
  -- 1 bad, 2 not bad, 3 good, 4 very good, 5 excellent.
  ADD COLUMN rating INTEGER,
  -- The mark, and what it is out of. Both or neither.
  ADD COLUMN mark DOUBLE PRECISION,
  ADD COLUMN mark_of DOUBLE PRECISION;
ALTER TABLE assessment ADD CONSTRAINT assessment_rating CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);
ALTER TABLE assessment ADD CONSTRAINT assessment_mark CHECK ((mark IS NULL AND mark_of IS NULL) OR (mark >= 0 AND mark_of > 0 AND mark <= mark_of));

ALTER TABLE course_assessment_done
  ADD COLUMN rating INTEGER,
  ADD COLUMN mark DOUBLE PRECISION,
  ADD COLUMN mark_of DOUBLE PRECISION;
ALTER TABLE course_assessment_done ADD CONSTRAINT course_assessment_done_rating CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);
ALTER TABLE course_assessment_done ADD CONSTRAINT course_assessment_done_mark CHECK ((mark IS NULL AND mark_of IS NULL) OR (mark >= 0 AND mark_of > 0 AND mark <= mark_of));
GRANT UPDATE (rating, mark, mark_of) ON course_assessment_done TO app_rls;

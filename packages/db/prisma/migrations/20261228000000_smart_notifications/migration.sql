-- Smart notifications: four kinds only (study, exam, assignment, course), quiet hours, at most two routine pushes a day,
-- and reminders sent on time. Nothing is deleted: older notifications are put under the new kinds.
--
-- The version of the API this replaces keeps running for a minute after this is applied, and is what a rollback goes back
-- to. So the old kinds stay allowed, and app_push_claim(), notification_preference.muted and study_time and study_nudge
-- stay in place, though nothing uses them now.
--
-- The policies marked TO CURRENT_USER are only for the owner role running this migration, which is the role the
-- SECURITY DEFINER functions run as, and only while app.pushing is on inside them. The API's role can never use them.

-- ============================================================================
-- Notifications
-- ============================================================================
ALTER TABLE notification
  -- About something a day or so away: does not count towards the two routine pushes a day.
  ADD COLUMN urgent BOOLEAN NOT NULL DEFAULT false,
  -- Not pushed before this (quiet hours, or a short wait so that several course updates go as one). Null: now.
  ADD COLUMN push_after TIMESTAMPTZ(3),
  -- No longer of use after this: not pushed, not listed, not counted as unread. Null: always of use.
  ADD COLUMN expires_at TIMESTAMPTZ(3),
  -- When it was pushed, and in which push: several notifications can go as one.
  ADD COLUMN pushed_at TIMESTAMPTZ(3),
  ADD COLUMN push_id UUID,
  -- Removed by the person, or no longer true (the work was finished or moved). The row stays, so its reminder is never written again.
  ADD COLUMN dismissed_at TIMESTAMPTZ(3);
CREATE INDEX notification_user_id_pushed_at_idx ON notification(user_id, pushed_at) WHERE pushed_at IS NOT NULL;

ALTER TABLE notification DROP CONSTRAINT notification_kind;
ALTER TABLE notification ADD CONSTRAINT notification_kind
  CHECK (kind IN ('study', 'exam', 'assignment', 'course', 'ai_budget',
                  'announcement', 'course_change', 'enrolled', 'deadline', 'at_risk'));

-- ============================================================================
-- What each person chose
-- ============================================================================
ALTER TABLE notification_preference
  ADD COLUMN enabled BOOLEAN NOT NULL DEFAULT true,
  -- How many minutes before a planned session the reminder comes. Null: no study reminders.
  ADD COLUMN study_lead INTEGER DEFAULT 10,
  ADD COLUMN exams BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN assignments BOOLEAN NOT NULL DEFAULT true,
  -- 'HH:MM' where the person is. Both null: no quiet hours.
  ADD COLUMN quiet_from TEXT DEFAULT '22:00',
  ADD COLUMN quiet_to TEXT DEFAULT '08:00';
ALTER TABLE notification_preference ADD CONSTRAINT notification_preference_study_lead
  CHECK (study_lead IS NULL OR study_lead BETWEEN 0 AND 120);
ALTER TABLE notification_preference ADD CONSTRAINT notification_preference_quiet
  CHECK ((quiet_from IS NULL AND quiet_to IS NULL)
         OR (quiet_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND quiet_to ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND quiet_from <> quiet_to));

-- ============================================================================
-- When each person's next reminder is
-- ============================================================================
ALTER TABLE planner_settings
  -- When something next has to be worked out for them: a reminder, or the start of their day. Null: not known, as their plan changed.
  ADD COLUMN next_reminder_at TIMESTAMPTZ(3),
  -- Their next routine exam or assignment reminder: a study reminder leaves it one of the day's two pushes.
  ADD COLUMN next_deadline_at TIMESTAMPTZ(3);
CREATE INDEX planner_settings_next_reminder_at_idx ON planner_settings(next_reminder_at);

-- The one wake-up call the API has booked, where no server runs all the time. A single row, reached only through the functions below.
CREATE TABLE reminder_clock (
    one BOOLEAN NOT NULL DEFAULT true,
    wake_at TIMESTAMPTZ(3),

    CONSTRAINT reminder_clock_pkey PRIMARY KEY (one),
    CONSTRAINT reminder_clock_one CHECK (one)
);
INSERT INTO reminder_clock (one) VALUES (true);

-- ============================================================================
-- An exam or assignment on an official course that a student has finished
-- ============================================================================
CREATE TABLE course_assessment_done (
    user_id UUID NOT NULL,
    assessment_id UUID NOT NULL,
    university_id UUID NOT NULL,
    done_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT course_assessment_done_pkey PRIMARY KEY (user_id, assessment_id)
);
ALTER TABLE course_assessment_done ADD CONSTRAINT course_assessment_done_university_id_fkey FOREIGN KEY (university_id) REFERENCES university(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE course_assessment_done ADD CONSTRAINT course_assessment_done_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE course_assessment_done ADD CONSTRAINT course_assessment_done_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES course_assessment(id) ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX course_assessment_done_assessment_id_idx ON course_assessment_done(assessment_id);
ALTER TABLE course_assessment_done ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_assessment_done FORCE ROW LEVEL SECURITY;
CREATE POLICY course_assessment_done_own ON course_assessment_done
  USING (university_id = app_current_university() AND user_id = app_current_user())
  WITH CHECK (university_id = app_current_university() AND user_id = app_current_user()
              AND EXISTS (SELECT 1 FROM course_assessment a WHERE a.id = assessment_id AND a.university_id = course_assessment_done.university_id));
GRANT SELECT, INSERT, DELETE ON course_assessment_done TO app_rls;

-- ============================================================================
-- What is there already, under the new kinds
-- ============================================================================
-- Row-level security would hide these rows from the owner too, so it is off for the owner until the end of this part.
ALTER TABLE notification NO FORCE ROW LEVEL SECURITY;
ALTER TABLE notification_preference NO FORCE ROW LEVEL SECURITY;
ALTER TABLE assessment NO FORCE ROW LEVEL SECURITY;
ALTER TABLE course_assessment NO FORCE ROW LEVEL SECURITY;

UPDATE notification SET kind = 'course' WHERE kind IN ('announcement', 'course_change', 'enrolled');
-- "deadline:<assessment>:<date>:<stage>" becomes "due:<assessment>:<date>:<days before>", as they are written from now on, so none is repeated.
UPDATE notification n
SET kind = CASE WHEN coalesce(
                       (SELECT a.type FROM assessment a WHERE a.id::text = split_part(n.dedupe_key, ':', 2)),
                       (SELECT c.type FROM course_assessment c WHERE c.id::text = split_part(n.dedupe_key, ':', 2))) IN ('final', 'midterm', 'quiz')
                THEN 'exam' ELSE 'assignment' END,
    dedupe_key = CASE split_part(n.dedupe_key, ':', 4)
                   WHEN '1d' THEN 'due:' || split_part(n.dedupe_key, ':', 2) || ':' || split_part(n.dedupe_key, ':', 3) || ':1'
                   WHEN '3d' THEN 'due:' || split_part(n.dedupe_key, ':', 2) || ':' || split_part(n.dedupe_key, ':', 3) || ':3'
                   ELSE n.dedupe_key END
WHERE n.kind = 'deadline' AND n.dedupe_key LIKE 'deadline:%';
-- Warnings about too little time, and nudges to study, are not sent any more. The planner page still shows the first.
UPDATE notification SET dismissed_at = now(), push_due = false,
                        kind = CASE WHEN kind = 'study' THEN 'study' ELSE 'assignment' END
WHERE kind IN ('at_risk', 'study', 'deadline');

UPDATE notification_preference
SET study_lead = CASE WHEN 'study' = ANY(muted) THEN NULL ELSE 10 END,
    exams = NOT 'deadline' = ANY(muted),
    assignments = NOT 'deadline' = ANY(muted),
    enabled = NOT muted @> ARRAY['study', 'deadline', 'announcement', 'course_change'];

ALTER TABLE notification FORCE ROW LEVEL SECURITY;
ALTER TABLE notification_preference FORCE ROW LEVEL SECURITY;
ALTER TABLE assessment FORCE ROW LEVEL SECURITY;
ALTER TABLE course_assessment FORCE ROW LEVEL SECURITY;

-- ============================================================================
-- For the API's background work. It gives the time, so that tests can set it.
-- ============================================================================
CREATE POLICY planner_settings_push ON planner_settings FOR UPDATE TO CURRENT_USER
  USING (current_setting('app.pushing', true) = 'on') WITH CHECK (current_setting('app.pushing', true) = 'on');

-- Takes up to p_limit people whose next reminder has come, or has to be worked out again, and who have a phone or browser to
-- send it to. The API then works out each one's next time under their own identity. If it fails, they come up again in 15 minutes.
CREATE FUNCTION app_reminders_claim(p_now timestamptz, p_limit int) RETURNS TABLE (university_id uuid, user_id uuid)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM set_config('app.pushing', 'on', true);
  RETURN QUERY
    UPDATE planner_settings s SET next_reminder_at = p_now + interval '15 minutes'
    WHERE s.id IN (
      SELECT x.id FROM planner_settings x
      WHERE (x.next_reminder_at IS NULL OR x.next_reminder_at <= p_now)
        AND EXISTS (SELECT 1 FROM push_subscription d WHERE d.user_id = x.user_id)
      ORDER BY x.next_reminder_at NULLS FIRST
      LIMIT least(greatest(p_limit, 1), 500) FOR UPDATE SKIP LOCKED)
    RETURNING s.university_id, s.user_id;
  PERFORM set_config('app.pushing', '', true);
END
$$;

-- People with a notification that may go to their devices now. Ones that no longer need to go are set aside first: read,
-- removed, past their use, two days old, or for someone with no device.
CREATE FUNCTION app_push_people(p_now timestamptz, p_limit int) RETURNS SETOF uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM set_config('app.pushing', 'on', true);
  UPDATE notification n SET push_due = false
  WHERE n.push_due
    AND (n.read_at IS NOT NULL OR n.dismissed_at IS NOT NULL OR n.expires_at <= p_now OR n.created_at <= p_now - interval '2 days'
         OR NOT EXISTS (SELECT 1 FROM push_subscription d WHERE d.user_id = n.user_id));
  RETURN QUERY
    SELECT n.user_id FROM notification n
    WHERE n.push_due AND (n.push_after IS NULL OR n.push_after <= p_now)
    GROUP BY n.user_id ORDER BY min(n.created_at) LIMIT least(greatest(p_limit, 1), 500);
  PERFORM set_config('app.pushing', '', true);
END
$$;

-- Everything waiting for one person, with what they chose in the university it is from. Held by one sender at a time, until the transaction ends.
CREATE FUNCTION app_push_waiting(p_user uuid, p_now timestamptz) RETURNS TABLE (
  id uuid, kind text, urgent boolean, title text, body text, link text, created_at timestamptz, expires_at timestamptz,
  timezone text, enabled boolean, study_lead int, exams boolean, assignments boolean, quiet_from text, quiet_to text, next_deadline_at timestamptz)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('push:' || p_user::text, 0));
  PERFORM set_config('app.pushing', 'on', true);
  RETURN QUERY
    SELECT n.id, n.kind, n.urgent, n.title, n.body, n.link, n.created_at, n.expires_at,
           coalesce(s.timezone, 'UTC'), coalesce(p.enabled, true),
           -- Nothing chosen yet means the defaults, which a null in the row itself does not.
           CASE WHEN p.id IS NULL THEN 10 ELSE p.study_lead END, coalesce(p.exams, true), coalesce(p.assignments, true),
           CASE WHEN p.id IS NULL THEN '22:00' ELSE p.quiet_from END, CASE WHEN p.id IS NULL THEN '08:00' ELSE p.quiet_to END,
           s.next_deadline_at
    FROM notification n
    LEFT JOIN planner_settings s ON s.university_id = n.university_id AND s.user_id = n.user_id
    LEFT JOIN notification_preference p ON p.university_id = n.university_id AND p.user_id = n.user_id
    WHERE n.user_id = p_user AND n.push_due AND n.read_at IS NULL AND n.dismissed_at IS NULL
      AND (n.push_after IS NULL OR n.push_after <= p_now) AND (n.expires_at IS NULL OR n.expires_at > p_now)
    ORDER BY n.created_at;
  PERFORM set_config('app.pushing', '', true);
END
$$;

-- The pushes one person got since a time, from any of their universities, and whether each counts as routine.
CREATE FUNCTION app_push_recent(p_user uuid, p_since timestamptz) RETURNS TABLE (at timestamptz, routine boolean)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM set_config('app.pushing', 'on', true);
  RETURN QUERY
    SELECT min(n.pushed_at), NOT bool_or(n.urgent) FROM notification n
    WHERE n.user_id = p_user AND n.pushed_at >= p_since AND n.push_id IS NOT NULL
    GROUP BY n.push_id;
  PERFORM set_config('app.pushing', '', true);
END
$$;

-- Writes down what was decided: these went out in this push, these will not go, and these wait until then. Returns the devices to send to.
CREATE FUNCTION app_push_settle(p_user uuid, p_now timestamptz, p_push uuid, p_sent uuid[], p_dropped uuid[], p_held uuid[], p_until timestamptz[])
  RETURNS TABLE (endpoint text, p256dh text, auth text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM set_config('app.pushing', 'on', true);
  UPDATE notification n SET push_due = false, pushed_at = p_now, push_id = p_push WHERE n.user_id = p_user AND n.id = ANY(p_sent);
  UPDATE notification n SET push_due = false WHERE n.user_id = p_user AND n.id = ANY(p_dropped);
  UPDATE notification n SET push_after = h.until FROM unnest(p_held, p_until) AS h(id, until) WHERE n.user_id = p_user AND n.id = h.id;
  RETURN QUERY SELECT d.endpoint, d.p256dh, d.auth FROM push_subscription d WHERE d.user_id = p_user AND cardinality(p_sent) > 0;
  PERFORM set_config('app.pushing', '', true);
END
$$;

-- When the API should next be woken, if no wake-up call is booked for then or sooner. The caller books it, or gives it back.
-- At most six days ahead, as a call can wait seven.
CREATE FUNCTION app_wake_claim(p_now timestamptz) RETURNS timestamptz
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_next timestamptz;
  v_booked timestamptz;
BEGIN
  PERFORM set_config('app.pushing', 'on', true);
  SELECT least(
    (SELECT min(s.next_reminder_at) FROM planner_settings s WHERE EXISTS (SELECT 1 FROM push_subscription d WHERE d.user_id = s.user_id)),
    (SELECT min(n.push_after) FROM notification n WHERE n.push_due AND n.push_after > p_now)) INTO v_next;
  PERFORM set_config('app.pushing', '', true);
  IF v_next IS NULL THEN RETURN NULL; END IF;
  v_next := least(greatest(v_next, p_now), p_now + interval '6 days');
  SELECT wake_at INTO v_booked FROM reminder_clock WHERE one FOR UPDATE;
  IF v_booked > p_now AND v_booked <= v_next THEN RETURN NULL; END IF;
  UPDATE reminder_clock SET wake_at = v_next WHERE one;
  RETURN v_next;
END
$$;
CREATE FUNCTION app_wake_release(p_at timestamptz) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE reminder_clock SET wake_at = NULL WHERE one AND wake_at = p_at;
$$;

REVOKE ALL ON FUNCTION app_reminders_claim(timestamptz, int), app_push_people(timestamptz, int), app_push_waiting(uuid, timestamptz),
  app_push_recent(uuid, timestamptz), app_push_settle(uuid, timestamptz, uuid, uuid[], uuid[], uuid[], timestamptz[]),
  app_wake_claim(timestamptz), app_wake_release(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_reminders_claim(timestamptz, int), app_push_people(timestamptz, int), app_push_waiting(uuid, timestamptz),
  app_push_recent(uuid, timestamptz), app_push_settle(uuid, timestamptz, uuid, uuid[], uuid[], uuid[], timestamptz[]),
  app_wake_claim(timestamptz), app_wake_release(timestamptz) TO app_rls;

-- The daily email follows the same choices, and leaves out what was removed or is past. Everything else is as in 20261225000000.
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
        AND n.dismissed_at IS NULL AND (n.expires_at IS NULL OR n.expires_at > now())
        AND NOT EXISTS (
          SELECT 1 FROM notification_preference np
          WHERE np.university_id = n.university_id AND np.user_id = n.user_id
            AND (NOT np.enabled OR (n.kind = 'exam' AND NOT np.exams) OR (n.kind = 'assignment' AND NOT np.assignments)))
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

-- "Delete my account" and a Platform Owner reset of someone's two-step sign-in.
--
-- The policies below are only for the owner role running this migration (TO CURRENT_USER), which is the role the
-- SECURITY DEFINER functions run as. The API's role (app_rls) can never use them.

-- Erasing a personal space: its rows, then the space itself. app.erasing names the one space being erased.
CREATE POLICY university_erase ON university FOR DELETE TO CURRENT_USER
  USING (kind = 'personal' AND id::text = current_setting('app.erasing', true));
CREATE POLICY audit_event_erase ON audit_event FOR DELETE TO CURRENT_USER
  USING (university_id::text = current_setting('app.erasing', true));
-- A Platform Owner resetting someone's authenticator.
CREATE POLICY user_totp_reset ON user_totp FOR DELETE TO CURRENT_USER
  USING (app_is_platform_owner());

-- Deletes the signed-in person: their personal spaces with everything in them, then their account, which takes their
-- own rows everywhere else with it (memberships, plans, notes, notifications, tutor conversations, sessions...).
-- Courses and materials they made in a real university stay: they belong to the university.
-- Refused when they are the last University Admin of a real university.
CREATE FUNCTION app_delete_me() RETURNS void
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
REVOKE ALL ON FUNCTION app_delete_me() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_delete_me() TO app_rls;

-- A Platform Owner turns off someone's two-step sign-in (lost phone and recovery codes). Returns whether there was one.
CREATE FUNCTION app_reset_totp(p_email text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  n int;
BEGIN
  IF NOT app_is_platform_owner() THEN
    RAISE EXCEPTION 'platform owners only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  DELETE FROM user_totp WHERE user_id = (SELECT id FROM users WHERE email = lower(p_email));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END
$$;
REVOKE ALL ON FUNCTION app_reset_totp(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_reset_totp(text) TO app_rls;

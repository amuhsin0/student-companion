-- AI Tutor extras: a tutor setting per course, and a monthly AI allowance per university.

-- open: any explanation mode. hints: the tutor only gives hints for this course. off: it does not use the course at all.
ALTER TABLE course ADD COLUMN tutor_mode TEXT NOT NULL DEFAULT 'open';
ALTER TABLE course ADD CONSTRAINT course_tutor_mode CHECK (tutor_mode IN ('open', 'hints', 'off'));

-- Model tokens (input plus output) the whole university may use per calendar month (UTC). NULL: no limit.
ALTER TABLE university ADD COLUMN ai_monthly_tokens BIGINT;
ALTER TABLE university ADD CONSTRAINT university_ai_monthly_tokens CHECK (ai_monthly_tokens IS NULL OR ai_monthly_tokens > 0);

ALTER TABLE notification DROP CONSTRAINT notification_kind;
ALTER TABLE notification ADD CONSTRAINT notification_kind
  CHECK (kind IN ('announcement', 'course_change', 'enrolled', 'deadline', 'at_risk', 'ai_budget'));

-- What the SECURITY DEFINER functions below need, granted only to the owner role they run as (never to app_rls).
CREATE POLICY ai_usage_budget ON ai_usage FOR SELECT TO CURRENT_USER
  USING (university_id = app_current_university());
CREATE POLICY university_ai_budget ON university FOR UPDATE TO CURRENT_USER
  USING (id = app_current_university() AND kind = 'university')
  WITH CHECK (id = app_current_university() AND kind = 'university');
CREATE POLICY notification_ai_budget ON notification FOR INSERT TO CURRENT_USER
  WITH CHECK (university_id = app_current_university() AND kind = 'ai_budget');
CREATE POLICY notification_preference_ai_budget ON notification_preference FOR SELECT TO CURRENT_USER
  USING (university_id = app_current_university());

-- This month's allowance and use for the current university.
CREATE FUNCTION app_ai_budget(OUT budget bigint, OUT used bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.ai_monthly_tokens,
         coalesce((SELECT sum(a.input_tokens + a.output_tokens) FROM ai_usage a
                   WHERE a.university_id = u.id AND a.created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'), 0)::bigint
  FROM university u WHERE u.id = app_current_university()
$$;
REVOKE ALL ON FUNCTION app_ai_budget() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_ai_budget() TO app_rls;

-- A University Admin sets the allowance (NULL removes it). Not for personal spaces.
CREATE FUNCTION app_ai_budget_set(p_tokens bigint) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM membership m JOIN university u ON u.id = m.university_id
                 WHERE m.university_id = app_current_university() AND m.user_id = app_current_user()
                   AND m.role = 'UNIVERSITY_ADMIN' AND u.kind = 'university') THEN
    RAISE EXCEPTION 'university admins only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE university SET ai_monthly_tokens = p_tokens WHERE id = app_current_university();
END
$$;
REVOKE ALL ON FUNCTION app_ai_budget_set(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_ai_budget_set(bigint) TO app_rls;

-- After AI use: tells the university's admins once a month when 80% and when all of the allowance is used.
-- The dedupe key makes each alert happen once, however many requests cross the line at the same moment.
CREATE FUNCTION app_ai_budget_alert() RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  b record;
  v_level int;
  v_month text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM');
BEGIN
  SELECT * INTO b FROM app_ai_budget();
  IF b.budget IS NULL THEN RETURN; END IF;
  v_level := CASE WHEN b.used >= b.budget THEN 100 WHEN b.used >= b.budget * 0.8 THEN 80 ELSE 0 END;
  IF v_level = 0 THEN RETURN; END IF;
  INSERT INTO notification (id, university_id, user_id, kind, title, body, link, dedupe_key, created_at)
  SELECT gen_random_uuid(), m.university_id, m.user_id, 'ai_budget',
         CASE WHEN v_level = 100 THEN 'AI Tutor allowance used up for this month' ELSE 'AI Tutor allowance 80% used' END,
         CASE WHEN v_level = 100
              THEN 'Students can''t ask the AI Tutor until the 1st, unless you raise the monthly allowance in Settings.'
              ELSE 'Your university has used 80% of this month''s AI Tutor allowance. You can raise it in Settings.' END,
         '/settings#ai-budget', 'ai_budget:' || v_month || ':' || v_level, now()
  FROM membership m
  WHERE m.university_id = app_current_university() AND m.role = 'UNIVERSITY_ADMIN'
    AND NOT EXISTS (SELECT 1 FROM notification_preference p
                    WHERE p.university_id = m.university_id AND p.user_id = m.user_id AND 'ai_budget' = ANY (p.muted))
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
END
$$;
REVOKE ALL ON FUNCTION app_ai_budget_alert() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_ai_budget_alert() TO app_rls;

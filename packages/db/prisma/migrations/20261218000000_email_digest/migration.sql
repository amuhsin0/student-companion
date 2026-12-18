-- A daily email: one summary a day of the notifications a person has not read, sent by the API's email sender.
--
-- users.email_digest: whether they get it. On for everyone; turned off in Settings or from the link in any email.
-- users.email_digest_at: when their last summary went out. Set to now for everyone already here, so their first one lists
-- only notifications written after this; NULL for people who join later (their first one lists the last 7 days).
--
-- The policies marked TO CURRENT_USER are only for the owner role running this migration, which is the role the
-- SECURITY DEFINER functions run as, and only while app.emailing is on inside them. The API's role can never use them.

ALTER TABLE users ADD COLUMN email_digest BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN email_digest_at TIMESTAMPTZ(3);
UPDATE users SET email_digest_at = now();
GRANT UPDATE (email_digest) ON users TO app_rls;

CREATE POLICY notification_email ON notification FOR SELECT TO CURRENT_USER
  USING (current_setting('app.emailing', true) = 'on');
CREATE POLICY notification_preference_email ON notification_preference FOR SELECT TO CURRENT_USER
  USING (current_setting('app.emailing', true) = 'on');

-- For the API's email sender: takes up to p_limit people whose summary is due, marks it sent, and returns each with
-- their unread notifications since the last one (newest first, at most 20, and none older than 7 days), leaving out
-- kinds they muted. Due means: emails on, between 07:00 and 21:00 where they are (their planner's time zone, or UTC),
-- no summary yet today there, and something new to tell them.
-- SKIP LOCKED lets several API processes run this at once without sending anyone two.
CREATE FUNCTION app_email_claim(p_limit int) RETURNS TABLE (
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
      WHERE n.read_at IS NULL AND n.created_at > now() - interval '7 days'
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
REVOKE ALL ON FUNCTION app_email_claim(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_email_claim(int) TO app_rls;

-- For the API's email sender: a summary that could not be sent is tried again on its next run. It can only move the
-- time back to what it was before (p_since), never forward.
CREATE FUNCTION app_email_unclaim(p_user uuid, p_since timestamptz) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE users SET email_digest_at = p_since
  WHERE id = p_user AND email_digest_at IS NOT NULL AND (p_since IS NULL OR p_since < email_digest_at);
$$;
REVOKE ALL ON FUNCTION app_email_unclaim(uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_email_unclaim(uuid, timestamptz) TO app_rls;

-- For the "stop these emails" link in every email, which works without signing in. The API checks the link's signature
-- before calling this.
CREATE FUNCTION app_email_unsubscribe(p_user uuid) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE users SET email_digest = false WHERE id = p_user;
$$;
REVOKE ALL ON FUNCTION app_email_unsubscribe(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_email_unsubscribe(uuid) TO app_rls;

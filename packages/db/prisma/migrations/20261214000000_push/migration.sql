-- Push notifications to phones and browsers (Web Push).
--
-- push_subscription: one row per browser or installed app a person turned notifications on in. It belongs to the
-- person, not to a university, so it has no university_id; it goes when the account is deleted.
-- notification.push_due: true until the API's sender has picked the notification up.
--
-- The policies marked TO CURRENT_USER are only for the owner role running this migration, which is the role the
-- SECURITY DEFINER functions run as, and only while app.pushing is on inside them. The API's role can never use them.

CREATE TABLE push_subscription (
    id UUID NOT NULL,
    user_id UUID NOT NULL,
    endpoint TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT push_subscription_pkey PRIMARY KEY (id)
);
CREATE UNIQUE INDEX push_subscription_endpoint_key ON push_subscription(endpoint);
CREATE INDEX push_subscription_user_id_idx ON push_subscription(user_id);
ALTER TABLE push_subscription ADD CONSTRAINT push_subscription_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE push_subscription ADD CONSTRAINT push_subscription_endpoint_https CHECK (endpoint LIKE 'https://%' AND length(endpoint) <= 1000);
ALTER TABLE push_subscription ADD CONSTRAINT push_subscription_keys CHECK (length(p256dh) BETWEEN 1 AND 200 AND length(auth) BETWEEN 1 AND 100);

ALTER TABLE push_subscription ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscription FORCE ROW LEVEL SECURITY;
CREATE POLICY push_subscription_own ON push_subscription
  USING (user_id = app_current_user())
  WITH CHECK (user_id = app_current_user());
GRANT SELECT, DELETE ON push_subscription TO app_rls;

-- Notifications written before this are not pushed; new ones are.
ALTER TABLE notification ADD COLUMN push_due BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE notification ALTER COLUMN push_due SET DEFAULT true;
CREATE INDEX notification_push_due_idx ON notification(created_at) WHERE push_due;

CREATE POLICY notification_push ON notification FOR SELECT TO CURRENT_USER
  USING (current_setting('app.pushing', true) = 'on');
CREATE POLICY notification_push_mark ON notification FOR UPDATE TO CURRENT_USER
  USING (current_setting('app.pushing', true) = 'on') WITH CHECK (current_setting('app.pushing', true) = 'on');
CREATE POLICY notification_preference_push ON notification_preference FOR SELECT TO CURRENT_USER
  USING (current_setting('app.pushing', true) = 'on');
CREATE POLICY push_subscription_push ON push_subscription FOR ALL TO CURRENT_USER
  USING (current_setting('app.pushing', true) = 'on') WITH CHECK (current_setting('app.pushing', true) = 'on');

-- Saves this browser for the signed-in person. A browser has one endpoint, so if someone else signed in on it before,
-- their row is replaced: the device follows whoever is signed in now.
CREATE FUNCTION app_push_subscribe(p_endpoint text, p_p256dh text, p_auth text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_me uuid := app_current_user();
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM set_config('app.pushing', 'on', true);
  INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth)
  VALUES (gen_random_uuid(), v_me, p_endpoint, p_p256dh, p_auth)
  ON CONFLICT (endpoint) DO UPDATE SET user_id = v_me, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, created_at = now();
  -- At most 20 devices a person; the oldest go first.
  DELETE FROM push_subscription WHERE id IN (
    SELECT id FROM push_subscription WHERE user_id = v_me ORDER BY created_at DESC OFFSET 20);
  PERFORM set_config('app.pushing', '', true);
END
$$;
REVOKE ALL ON FUNCTION app_push_subscribe(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_push_subscribe(text, text, text) TO app_rls;

-- For the API's sender: takes up to p_limit notifications waiting to be pushed, marks them taken, and returns one row
-- for each device of each recipient. Skipped: read ones, kinds the person muted, and anything over a day old.
-- SKIP LOCKED lets several API processes run this at once without sending anything twice.
CREATE FUNCTION app_push_claim(p_limit int) RETURNS TABLE (
  notification_id uuid, endpoint text, p256dh text, auth text, title text, body text, link text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM set_config('app.pushing', 'on', true);
  RETURN QUERY
    WITH picked AS (
      UPDATE notification n SET push_due = false
      WHERE n.id IN (
        SELECT x.id FROM notification x WHERE x.push_due ORDER BY x.created_at
        LIMIT least(greatest(p_limit, 1), 500) FOR UPDATE SKIP LOCKED)
      RETURNING n.id, n.university_id, n.user_id, n.kind, n.title, n.body, n.link, n.read_at, n.created_at)
    SELECT p.id, s.endpoint, s.p256dh, s.auth, p.title, p.body, p.link
    FROM picked p
    JOIN push_subscription s ON s.user_id = p.user_id
    WHERE p.read_at IS NULL
      AND p.created_at > now() - interval '1 day'
      AND NOT EXISTS (
        SELECT 1 FROM notification_preference np
        WHERE np.university_id = p.university_id AND np.user_id = p.user_id AND p.kind = ANY(np.muted));
  PERFORM set_config('app.pushing', '', true);
END
$$;
REVOKE ALL ON FUNCTION app_push_claim(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_push_claim(int) TO app_rls;

-- For the API's sender: forgets a device the push service says is gone.
CREATE FUNCTION app_push_forget(p_endpoint text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM set_config('app.pushing', 'on', true);
  DELETE FROM push_subscription WHERE endpoint = p_endpoint;
  PERFORM set_config('app.pushing', '', true);
END
$$;
REVOKE ALL ON FUNCTION app_push_forget(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_push_forget(text) TO app_rls;

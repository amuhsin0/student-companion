-- Notifications that come from the Android app itself. The app is a subscriber of its own (android/native/AppPush.java),
-- beside the browsers.
--
-- device: the name the app gave itself on this phone; null for a browser. A phone has one row, whatever its address is now.
-- replaced: a browser from before this person's app had notifications of its own. If it is on an Android phone it stops by
-- itself at the next push (apps/web/public/sw.js), as the app shows the same ones. Turned on again later, it stays.
ALTER TABLE push_subscription ADD COLUMN device TEXT;
ALTER TABLE push_subscription ADD COLUMN replaced BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE push_subscription ADD CONSTRAINT push_subscription_device CHECK (length(device) BETWEEN 16 AND 64);
CREATE UNIQUE INDEX push_subscription_device_key ON push_subscription(device);

-- Saves the app on this phone for the signed-in person, in place of what was saved for the phone before, whoever it was for.
CREATE FUNCTION app_push_subscribe_app(p_device text, p_endpoint text, p_p256dh text, p_auth text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_me uuid := app_current_user();
  v_known boolean;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM set_config('app.pushing', 'on', true);
  v_known := EXISTS (SELECT 1 FROM push_subscription WHERE device = p_device AND user_id = v_me);
  DELETE FROM push_subscription WHERE device = p_device OR endpoint = p_endpoint;
  INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth, device)
  VALUES (gen_random_uuid(), v_me, p_endpoint, p_p256dh, p_auth, p_device);
  IF NOT v_known THEN
    UPDATE push_subscription SET replaced = true WHERE user_id = v_me AND device IS NULL;
  END IF;
  -- At most 20 devices a person; the oldest go first.
  DELETE FROM push_subscription WHERE id IN (
    SELECT id FROM push_subscription WHERE user_id = v_me ORDER BY created_at DESC OFFSET 20);
  PERFORM set_config('app.pushing', '', true);
END
$$;
REVOKE ALL ON FUNCTION app_push_subscribe_app(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_push_subscribe_app(text, text, text, text) TO app_rls;

-- As before, and a browser turned on now is not one the app replaced.
CREATE OR REPLACE FUNCTION app_push_subscribe(p_endpoint text, p_p256dh text, p_auth text) RETURNS void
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
  ON CONFLICT (endpoint) DO UPDATE SET user_id = v_me, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, created_at = now(), device = NULL, replaced = false;
  -- At most 20 devices a person; the oldest go first.
  DELETE FROM push_subscription WHERE id IN (
    SELECT id FROM push_subscription WHERE user_id = v_me ORDER BY created_at DESC OFFSET 20);
  PERFORM set_config('app.pushing', '', true);
END
$$;

-- As before, and says which devices the app replaced. (Another column in the answer needs the function made anew; the version
-- of the API from before this reads the columns it knows.)
DROP FUNCTION app_push_settle(uuid, timestamptz, uuid, uuid[], uuid[], uuid[], timestamptz[]);
CREATE FUNCTION app_push_settle(p_user uuid, p_now timestamptz, p_push uuid, p_sent uuid[], p_dropped uuid[], p_held uuid[], p_until timestamptz[])
  RETURNS TABLE (endpoint text, p256dh text, auth text, replaced boolean)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM set_config('app.pushing', 'on', true);
  UPDATE notification n SET push_due = false, pushed_at = p_now, push_id = p_push WHERE n.user_id = p_user AND n.id = ANY(p_sent);
  UPDATE notification n SET push_due = false WHERE n.user_id = p_user AND n.id = ANY(p_dropped);
  UPDATE notification n SET push_after = h.until FROM unnest(p_held, p_until) AS h(id, until) WHERE n.user_id = p_user AND n.id = h.id;
  RETURN QUERY SELECT d.endpoint, d.p256dh, d.auth, d.replaced FROM push_subscription d WHERE d.user_id = p_user AND cardinality(p_sent) > 0;
  PERFORM set_config('app.pushing', '', true);
END
$$;
REVOKE ALL ON FUNCTION app_push_settle(uuid, timestamptz, uuid, uuid[], uuid[], uuid[], timestamptz[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_push_settle(uuid, timestamptz, uuid, uuid[], uuid[], uuid[], timestamptz[]) TO app_rls;

-- A phone that closes the app while it is opening can lose the answer to a refresh: the server has swapped the token, and
-- the phone still holds the old one. Coming back with it looked like a stolen token, and the person was signed out.
-- Now the last token that was used may be used again, as long as nothing newer in its session was ever used: that newer
-- one was lost on the way, so it is ended and a new one takes its place. An older token, or one whose replacement was
-- used, still counts as stolen and ends the session everywhere. So does the replaced one, should it turn up after all.
CREATE OR REPLACE FUNCTION app_session_rotate(p_old_hash text, p_new_hash text, p_expires timestamptz, p_ip text, p_ua text)
  RETURNS TABLE (user_id uuid, mfa boolean, session_id uuid)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  s session%ROWTYPE;
  v_new uuid;
BEGIN
  SELECT * INTO s FROM session WHERE refresh_token_hash = p_old_hash FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF s.revoked_at IS NOT NULL
     OR (s.used_at IS NOT NULL AND EXISTS (SELECT 1 FROM session n WHERE n.family_id = s.family_id AND n.id <> s.id AND n.used_at >= s.used_at)) THEN
    UPDATE session SET revoked_at = now() WHERE family_id = s.family_id AND revoked_at IS NULL;
    RETURN;
  END IF;
  IF s.expires_at <= now() THEN
    UPDATE session SET revoked_at = now() WHERE id = s.id;
    RETURN;
  END IF;
  IF s.used_at IS NULL THEN
    UPDATE session SET used_at = now() WHERE id = s.id;
  ELSE
    -- Its replacement never arrived.
    UPDATE session SET revoked_at = now() WHERE family_id = s.family_id AND used_at IS NULL AND revoked_at IS NULL;
  END IF;
  INSERT INTO session (id, user_id, family_id, refresh_token_hash, mfa, expires_at, ip, user_agent)
    VALUES (uuidv7(), s.user_id, s.family_id, p_new_hash, s.mfa, p_expires, p_ip, p_ua)
    RETURNING id INTO v_new;
  RETURN QUERY SELECT s.user_id, s.mfa, v_new;
END
$$;

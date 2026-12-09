-- Sign-in with Google for anyone, and a private personal space for people with no university.

-- A Google account can be linked to a user alongside their university sign-in (auth_subject).
ALTER TABLE users ADD COLUMN google_subject TEXT;
CREATE UNIQUE INDEX users_google_subject_key ON users (google_subject);

-- 'university' (run by an institution) or 'personal' (one person's own space, which they own).
ALTER TABLE university ADD COLUMN kind TEXT NOT NULL DEFAULT 'university';
ALTER TABLE university ADD CONSTRAINT university_kind CHECK (kind IN ('university', 'personal'));

-- Sign-in with Google. Finds the user by their Google account; else links the account to an
-- existing user with the same email, but only when Google is authoritative for that address
-- (a gmail.com address, or a Google Workspace domain that matches it); else creates the user
-- with a personal space they own. Returns the user and whether a space was just made.
CREATE FUNCTION app_provision_google_user(p_subject text, p_email text, p_name text, p_authoritative boolean)
  RETURNS TABLE (user_id uuid, created boolean)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_id uuid;
  v_existing text;
  v_uni uuid;
  v_owner text;
  v_ctx text;
BEGIN
  IF p_subject IS NULL OR p_subject = '' OR p_email IS NULL OR p_email = '' THEN
    RAISE EXCEPTION 'subject and email are required';
  END IF;

  SELECT id INTO v_id FROM users WHERE google_subject = p_subject;
  IF v_id IS NOT NULL THEN
    RETURN QUERY SELECT v_id, false;
    RETURN;
  END IF;

  SELECT id, google_subject INTO v_id, v_existing FROM users WHERE email = lower(p_email);
  IF v_id IS NOT NULL THEN
    IF NOT p_authoritative THEN
      RAISE EXCEPTION 'google is not authoritative for this address' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF v_existing IS NOT NULL THEN
      RAISE EXCEPTION 'this email is already linked to a different Google account' USING ERRCODE = 'unique_violation';
    END IF;
    UPDATE users SET google_subject = p_subject, display_name = coalesce(display_name, p_name), updated_at = now() WHERE id = v_id;
    RETURN QUERY SELECT v_id, false;
    RETURN;
  END IF;

  INSERT INTO users (id, google_subject, email, display_name, updated_at)
    VALUES (uuidv7(), p_subject, lower(p_email), p_name, now())
    RETURNING id INTO v_id;
  -- university and membership force row-level security even for this function's owner, so the
  -- two inserts run with just enough context to pass their policies, which is then put back.
  v_uni := uuidv7();
  v_owner := current_setting('app.platform_owner', true);
  v_ctx := current_setting('app.university_id', true);
  PERFORM set_config('app.platform_owner', 'on', true);
  INSERT INTO university (id, name, slug, region, kind, updated_at)
    VALUES (v_uni, 'My study space', 'personal-' || replace(v_id::text, '-', ''), 'eu', 'personal', now());
  PERFORM set_config('app.platform_owner', coalesce(v_owner, ''), true);
  -- The owner of a personal space is its admin. Admin routes that reach other people (adding
  -- members, SSO, departments) still need a two-factor sign-in, so a space stays private.
  PERFORM set_config('app.university_id', v_uni::text, true);
  INSERT INTO membership (id, university_id, user_id, role) VALUES (uuidv7(), v_uni, v_id, 'UNIVERSITY_ADMIN');
  PERFORM set_config('app.university_id', coalesce(v_ctx, ''), true);
  RETURN QUERY SELECT v_id, true;
END
$$;

REVOKE ALL ON FUNCTION app_provision_google_user(text, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_provision_google_user(text, text, text, boolean) TO app_rls;

-- "Sign out everywhere": ends every session of the signed-in user (app.user_id), never anyone else's.
CREATE FUNCTION app_session_revoke_mine() RETURNS integer
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH done AS (
    UPDATE session SET revoked_at = now()
    WHERE user_id = app_current_user() AND app_current_user() IS NOT NULL AND revoked_at IS NULL
    RETURNING 1)
  SELECT count(*)::int FROM done
$$;
REVOKE ALL ON FUNCTION app_session_revoke_mine() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_session_revoke_mine() TO app_rls;

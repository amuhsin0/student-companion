-- Two-step sign-in with an authenticator app (TOTP, RFC 6238). Admin routes need a session that passed it.
-- One row per person who has started or finished setting it up. Not tied to a university.
CREATE TABLE user_totp (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  -- The shared secret, sealed with AES-256-GCM (SSO_SECRET_KEY). Never returned after setup.
  secret_enc text NOT NULL,
  -- Null until the first code is entered, which proves the app was set up.
  confirmed_at timestamptz,
  -- The last 30-second step a code was accepted for, so a code cannot be used twice.
  last_step bigint NOT NULL DEFAULT 0,
  -- SHA-256 of each unused recovery code.
  recovery_hashes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE user_totp ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_totp FORCE ROW LEVEL SECURITY;
CREATE POLICY user_totp_own ON user_totp
  USING (user_id = app_current_user()) WITH CHECK (user_id = app_current_user());
GRANT SELECT, INSERT, UPDATE, DELETE ON user_totp TO app_rls;

-- Marks the signed-in person's current session as having passed the second step.
-- Only their own, still-current session (not used, revoked or expired).
CREATE FUNCTION app_session_step_up(p_session uuid) RETURNS boolean
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH done AS (
    UPDATE session SET mfa = true
    WHERE id = p_session AND user_id = app_current_user() AND app_current_user() IS NOT NULL
      AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()
    RETURNING 1)
  SELECT count(*) > 0 FROM done
$$;
REVOKE ALL ON FUNCTION app_session_step_up(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_session_step_up(uuid) TO app_rls;

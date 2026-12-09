-- CreateTable
CREATE TABLE "sso_connection" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "issuer" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "client_secret_enc" TEXT NOT NULL,
    "allowed_domains" TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sso_connection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "mfa" BOOLEAN NOT NULL DEFAULT false,
    "ip" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sso_connection_university_id_key" ON "sso_connection"("university_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_refresh_token_hash_key" ON "session"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "session_user_id_idx" ON "session"("user_id");

-- CreateIndex
CREATE INDEX "session_family_id_idx" ON "session"("family_id");

-- AddForeignKey
ALTER TABLE "sso_connection" ADD CONSTRAINT "sso_connection_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- Row-level security
-- ============================================================================

-- SSO settings belong to one university, like any other tenant table.
ALTER TABLE sso_connection ENABLE ROW LEVEL SECURITY;
ALTER TABLE sso_connection FORCE ROW LEVEL SECURITY;
CREATE POLICY sso_connection_tenant ON sso_connection
  USING (university_id = app_current_university())
  WITH CHECK (university_id = app_current_university());
GRANT SELECT, INSERT, UPDATE, DELETE ON sso_connection TO app_rls;

-- Sessions: you can list your own. Creating, rotating and ending them happens only
-- through the functions below (enabled, not forced, so those functions can find a
-- session by its token hash before anyone is signed in).
ALTER TABLE session ENABLE ROW LEVEL SECURITY;
CREATE POLICY session_own ON session FOR SELECT USING (user_id = app_current_user());
GRANT SELECT ON session TO app_rls;

-- Sign-in start and callback: the SSO settings for a university address, before
-- anyone is signed in. It acts as that one university for its two reads and then
-- puts the caller's settings back, so nothing carries over into the caller's transaction.
CREATE FUNCTION app_sso_for_slug(p_slug text)
  RETURNS TABLE (university_id uuid, university_name text, issuer text, client_id text, client_secret_enc text, allowed_domains text[])
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_owner text := coalesce(current_setting('app.platform_owner', true), '');
  v_uni   text := coalesce(current_setting('app.university_id', true), '');
  v_id    uuid;
  v_name  text;
BEGIN
  PERFORM set_config('app.platform_owner', 'on', true);
  SELECT u.id, u.name INTO v_id, v_name FROM university u WHERE u.slug = p_slug AND u.status = 'ACTIVE';
  PERFORM set_config('app.platform_owner', v_owner, true);
  IF v_id IS NULL THEN
    RETURN;
  END IF;
  PERFORM set_config('app.university_id', v_id::text, true);
  RETURN QUERY
    SELECT s.university_id, v_name, s.issuer, s.client_id, s.client_secret_enc, s.allowed_domains
    FROM sso_connection s WHERE s.university_id = v_id AND s.enabled;
  PERFORM set_config('app.university_id', v_uni, true);
END
$$;

CREATE FUNCTION app_session_create(p_user uuid, p_hash text, p_mfa boolean, p_expires timestamptz, p_ip text, p_ua text)
  RETURNS uuid
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO session (id, user_id, family_id, refresh_token_hash, mfa, expires_at, ip, user_agent)
  VALUES (uuidv7(), p_user, uuidv7(), p_hash, p_mfa, p_expires, p_ip, p_ua)
  RETURNING id
$$;

-- Swaps a refresh token for a new one. An unknown, expired or already-used token
-- returns nothing; an already-used one also ends every session in its family,
-- because it means the token was copied.
CREATE FUNCTION app_session_rotate(p_old_hash text, p_new_hash text, p_expires timestamptz, p_ip text, p_ua text)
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
  IF s.used_at IS NOT NULL OR s.revoked_at IS NOT NULL THEN
    UPDATE session SET revoked_at = now() WHERE family_id = s.family_id AND revoked_at IS NULL;
    RETURN;
  END IF;
  IF s.expires_at <= now() THEN
    UPDATE session SET revoked_at = now() WHERE id = s.id;
    RETURN;
  END IF;
  UPDATE session SET used_at = now() WHERE id = s.id;
  INSERT INTO session (id, user_id, family_id, refresh_token_hash, mfa, expires_at, ip, user_agent)
    VALUES (uuidv7(), s.user_id, s.family_id, p_new_hash, s.mfa, p_expires, p_ip, p_ua)
    RETURNING id INTO v_new;
  RETURN QUERY SELECT s.user_id, s.mfa, v_new;
END
$$;

CREATE FUNCTION app_session_revoke(p_hash text) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE session SET revoked_at = now()
  WHERE family_id = (SELECT family_id FROM session WHERE refresh_token_hash = p_hash) AND revoked_at IS NULL
$$;

REVOKE ALL ON FUNCTION app_sso_for_slug(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_session_create(uuid, text, boolean, timestamptz, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_session_rotate(text, text, timestamptz, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_session_revoke(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  app_sso_for_slug(text),
  app_session_create(uuid, text, boolean, timestamptz, text, text),
  app_session_rotate(text, text, timestamptz, text, text),
  app_session_revoke(text)
TO app_rls;

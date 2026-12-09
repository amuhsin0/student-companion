-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UniversityStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('UNIVERSITY_ADMIN', 'DEPARTMENT_ADMIN', 'LECTURER', 'STUDENT');

-- CreateTable
CREATE TABLE "university" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "status" "UniversityStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "university_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "auth_subject" TEXT,
    "email" TEXT NOT NULL,
    "display_name" TEXT,
    "is_platform_owner" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "department_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_event" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT,
    "before" JSONB,
    "after" JSONB,
    "ip" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "university_slug_key" ON "university"("slug");

-- CreateIndex
CREATE INDEX "department_university_id_idx" ON "department"("university_id");

-- CreateIndex
CREATE UNIQUE INDEX "department_university_id_code_key" ON "department"("university_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "users_auth_subject_key" ON "users"("auth_subject");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "membership_university_id_idx" ON "membership"("university_id");

-- CreateIndex
CREATE INDEX "membership_user_id_idx" ON "membership"("user_id");

-- CreateIndex
CREATE INDEX "audit_event_university_id_created_at_idx" ON "audit_event"("university_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "department" ADD CONSTRAINT "department_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- Row-level security: each university's rows are visible only to requests
-- acting in that university. Hand-written; keep it at the end of this file.
-- ============================================================================

-- The API's database role. The login role the API uses is a member of this
-- role, owns nothing, and therefore cannot bypass the policies below.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_rls') THEN
    CREATE ROLE app_rls NOLOGIN;
  END IF;
END
$$;

-- Who is asking, as set by the API for each transaction. Unset means NULL, and
-- NULL never equals anything, so no identity means no rows.
CREATE FUNCTION app_current_user() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE FUNCTION app_current_university() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.university_id', true), '')::uuid $$;

CREATE FUNCTION app_is_platform_owner() RETURNS boolean
  LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.platform_owner', true), '') = 'on' $$;

-- Tenant tables: enabled AND forced, so even the table owner is held to them.
ALTER TABLE department  ENABLE ROW LEVEL SECURITY;
ALTER TABLE department  FORCE ROW LEVEL SECURITY;
ALTER TABLE membership  ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership  FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_event FORCE ROW LEVEL SECURITY;
ALTER TABLE university  ENABLE ROW LEVEL SECURITY;
ALTER TABLE university  FORCE ROW LEVEL SECURITY;
-- users is enabled but not forced: the two SECURITY DEFINER functions below run
-- as the owner and must find a user by sign-in or email before any identity is set.
ALTER TABLE users       ENABLE ROW LEVEL SECURITY;

CREATE POLICY department_tenant ON department
  USING (university_id = app_current_university())
  WITH CHECK (university_id = app_current_university());

-- Your own memberships (for the university switcher), or anyone's in the current university.
CREATE POLICY membership_read ON membership FOR SELECT
  USING (user_id = app_current_user() OR university_id = app_current_university());
CREATE POLICY membership_insert ON membership FOR INSERT
  WITH CHECK (university_id = app_current_university());
CREATE POLICY membership_update ON membership FOR UPDATE
  USING (university_id = app_current_university())
  WITH CHECK (university_id = app_current_university());
CREATE POLICY membership_delete ON membership FOR DELETE
  USING (university_id = app_current_university());

CREATE POLICY audit_read ON audit_event FOR SELECT
  USING (university_id = app_current_university());
CREATE POLICY audit_insert ON audit_event FOR INSERT
  WITH CHECK (university_id = app_current_university());

-- Universities: the current one, ones you belong to, or all of them for a Platform Owner
-- (names and status only; their content stays behind the tenant policies).
CREATE POLICY university_read ON university FOR SELECT
  USING (
    id = app_current_university()
    OR app_is_platform_owner()
    OR id IN (SELECT m.university_id FROM membership m WHERE m.user_id = app_current_user())
  );
CREATE POLICY university_insert ON university FOR INSERT WITH CHECK (app_is_platform_owner());
CREATE POLICY university_update ON university FOR UPDATE
  USING (app_is_platform_owner()) WITH CHECK (app_is_platform_owner());

-- People: yourself, members of the current university, or anyone for a Platform Owner.
CREATE POLICY users_read ON users FOR SELECT
  USING (
    id = app_current_user()
    OR app_is_platform_owner()
    OR EXISTS (SELECT 1 FROM membership m WHERE m.user_id = users.id AND m.university_id = app_current_university())
  );
CREATE POLICY users_update_self ON users FOR UPDATE
  USING (id = app_current_user()) WITH CHECK (id = app_current_user());

-- A membership's department must belong to the same university.
CREATE FUNCTION app_check_membership_department() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM department d WHERE d.id = NEW.department_id AND d.university_id = NEW.university_id
  ) THEN
    RAISE EXCEPTION 'department % is not in university %', NEW.department_id, NEW.university_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER membership_department_same_university
  BEFORE INSERT OR UPDATE OF department_id, university_id ON membership
  FOR EACH ROW EXECUTE FUNCTION app_check_membership_department();

-- Sign-in: find the user by their identity provider subject, or link an invited
-- user (added by email, not yet signed in), or create a new user.
CREATE FUNCTION app_provision_user(p_subject text, p_email text, p_name text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_subject IS NULL OR p_subject = '' OR p_email IS NULL OR p_email = '' THEN
    RAISE EXCEPTION 'subject and email are required';
  END IF;
  SELECT id INTO v_id FROM users WHERE auth_subject = p_subject;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;
  UPDATE users SET auth_subject = p_subject, display_name = coalesce(display_name, p_name), updated_at = now()
    WHERE email = lower(p_email) AND auth_subject IS NULL
    RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE email = lower(p_email)) THEN
    RAISE EXCEPTION 'this email is already linked to a different sign-in' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO users (id, auth_subject, email, display_name, updated_at)
    VALUES (uuidv7(), p_subject, lower(p_email), p_name, now())
    RETURNING id INTO v_id;
  RETURN v_id;
END
$$;

-- Adding a member by email: returns the user's id, creating an invited user if
-- needed. Returns only the id, so it reveals nothing else about people elsewhere.
CREATE FUNCTION app_user_id_for_email(p_email text) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  IF app_current_university() IS NULL THEN
    RAISE EXCEPTION 'only callable inside a university';
  END IF;
  INSERT INTO users (id, email, updated_at) VALUES (uuidv7(), lower(p_email), now())
    ON CONFLICT (email) DO NOTHING;
  SELECT id INTO v_id FROM users WHERE email = lower(p_email);
  RETURN v_id;
END
$$;

-- What the API's role may do. The audit log is insert and read only; on users,
-- only the display name can be changed (never is_platform_owner).
GRANT USAGE ON SCHEMA public TO app_rls;
GRANT SELECT, INSERT, UPDATE, DELETE ON university, department, membership TO app_rls;
GRANT SELECT ON users TO app_rls;
GRANT UPDATE (display_name, updated_at) ON users TO app_rls;
GRANT SELECT, INSERT ON audit_event TO app_rls;
REVOKE ALL ON FUNCTION app_provision_user(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_user_id_for_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_provision_user(text, text, text), app_user_id_for_email(text) TO app_rls;

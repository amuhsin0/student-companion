-- Course materials (documents, their files and searchable passages) and the AI Tutor
-- (threads, messages, and a usage row per AI request).

CREATE TABLE "document" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "uploaded_by" UUID,
    "title" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'processing',
    "error" TEXT,
    "page_count" INTEGER NOT NULL DEFAULT 0,
    "ai_enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "document_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "document_file" (
    "document_id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "bytes" BYTEA NOT NULL,

    CONSTRAINT "document_file_pkey" PRIMARY KEY ("document_id")
);

CREATE TABLE "document_chunk" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "page" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "tsv" tsvector GENERATED ALWAYS AS (to_tsvector('english', "text")) STORED,

    CONSTRAINT "document_chunk_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "tutor_thread" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID,
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tutor_thread_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "tutor_message" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "thread_id" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'explain',
    "citations" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tutor_message_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_usage" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "feature" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "document_university_id_course_id_idx" ON "document"("university_id", "course_id");
-- A passage always belongs to its document's course.
CREATE UNIQUE INDEX "document_id_course_id_key" ON "document"("id", "course_id");
CREATE INDEX "document_chunk_university_id_course_id_idx" ON "document_chunk"("university_id", "course_id");
CREATE INDEX "document_chunk_document_id_idx" ON "document_chunk"("document_id");
CREATE INDEX "document_chunk_tsv_idx" ON "document_chunk" USING GIN ("tsv");
CREATE INDEX "tutor_thread_university_id_user_id_updated_at_idx" ON "tutor_thread"("university_id", "user_id", "updated_at");
CREATE INDEX "tutor_message_thread_id_created_at_idx" ON "tutor_message"("thread_id", "created_at");
CREATE INDEX "ai_usage_university_id_created_at_idx" ON "ai_usage"("university_id", "created_at");

ALTER TABLE "document" ADD CONSTRAINT "document_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "document" ADD CONSTRAINT "document_course_id_university_id_fkey" FOREIGN KEY ("course_id", "university_id") REFERENCES "course"("id", "university_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_file" ADD CONSTRAINT "document_file_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "document_file" ADD CONSTRAINT "document_file_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_chunk" ADD CONSTRAINT "document_chunk_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "document_chunk" ADD CONSTRAINT "document_chunk_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_chunk" ADD CONSTRAINT "document_chunk_document_course_fkey" FOREIGN KEY ("document_id", "course_id") REFERENCES "document"("id", "course_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tutor_thread" ADD CONSTRAINT "tutor_thread_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tutor_thread" ADD CONSTRAINT "tutor_thread_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tutor_message" ADD CONSTRAINT "tutor_message_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tutor_message" ADD CONSTRAINT "tutor_message_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "tutor_thread"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE document ADD CONSTRAINT document_status CHECK (status IN ('processing', 'ready', 'failed'));
ALTER TABLE tutor_message ADD CONSTRAINT tutor_message_role CHECK (role IN ('user', 'assistant'));
ALTER TABLE tutor_message ADD CONSTRAINT tutor_message_mode CHECK (mode IN ('explain', 'simple', 'steps', 'hints'));

-- ============================================================================
-- Who may see a course's materials: anyone enrolled on it, and anyone who can edit it.
-- ============================================================================
CREATE FUNCTION app_on_course(p_course uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
  SELECT app_can_edit_course(p_course) OR EXISTS (
    SELECT 1 FROM enrollment
    WHERE course_id = p_course AND user_id = app_current_user() AND university_id = app_current_university())
$$;

ALTER TABLE document       ENABLE ROW LEVEL SECURITY;
ALTER TABLE document       FORCE ROW LEVEL SECURITY;
ALTER TABLE document_file  ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_file  FORCE ROW LEVEL SECURITY;
ALTER TABLE document_chunk ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_chunk FORCE ROW LEVEL SECURITY;
ALTER TABLE tutor_thread   ENABLE ROW LEVEL SECURITY;
ALTER TABLE tutor_thread   FORCE ROW LEVEL SECURITY;
ALTER TABLE tutor_message  ENABLE ROW LEVEL SECURITY;
ALTER TABLE tutor_message  FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_usage       ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage       FORCE ROW LEVEL SECURITY;

CREATE POLICY document_read ON document FOR SELECT
  USING (university_id = app_current_university() AND app_on_course(course_id));
CREATE POLICY document_edit ON document FOR ALL
  USING (university_id = app_current_university() AND app_can_edit_course(course_id))
  WITH CHECK (university_id = app_current_university() AND app_can_edit_course(course_id));

CREATE POLICY document_file_read ON document_file FOR SELECT
  USING (university_id = app_current_university() AND EXISTS (SELECT 1 FROM document d WHERE d.id = document_id AND app_on_course(d.course_id)));
CREATE POLICY document_file_edit ON document_file FOR ALL
  USING (university_id = app_current_university() AND EXISTS (SELECT 1 FROM document d WHERE d.id = document_id AND app_can_edit_course(d.course_id)))
  WITH CHECK (university_id = app_current_university() AND EXISTS (SELECT 1 FROM document d WHERE d.id = document_id AND app_can_edit_course(d.course_id)));

CREATE POLICY document_chunk_read ON document_chunk FOR SELECT
  USING (university_id = app_current_university() AND app_on_course(course_id));
CREATE POLICY document_chunk_edit ON document_chunk FOR ALL
  USING (university_id = app_current_university() AND app_can_edit_course(course_id))
  WITH CHECK (university_id = app_current_university() AND app_can_edit_course(course_id));

-- Tutor conversations and usage rows are their owner's alone.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tutor_thread', 'tutor_message', 'ai_usage'] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (university_id = app_current_university() AND user_id = app_current_user()) '
      'WITH CHECK (university_id = app_current_university() AND user_id = app_current_user())',
      t || '_own', t);
  END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON document, document_file, document_chunk, tutor_thread, tutor_message TO app_rls;
-- Usage rows are written and read, never changed.
GRANT SELECT, INSERT ON ai_usage TO app_rls;
GRANT EXECUTE ON FUNCTION app_on_course(uuid) TO app_rls;

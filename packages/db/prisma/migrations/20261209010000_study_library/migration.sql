-- Study Library: notes, flashcards (SM-2), quizzes and the mistake notebook.

-- CreateTable
CREATE TABLE "study_note" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "study_note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "flashcard" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID,
    "topic_id" UUID,
    "front" TEXT NOT NULL,
    "back" TEXT NOT NULL,
    "ease" DOUBLE PRECISION NOT NULL DEFAULT 2.5,
    "interval_days" INTEGER NOT NULL DEFAULT 0,
    "reps" INTEGER NOT NULL DEFAULT 0,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "due_date" DATE NOT NULL,
    "last_reviewed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "flashcard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID,
    "topic_id" UUID,
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "quiz_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_question" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "quiz_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "prompt" TEXT NOT NULL,
    "choices" TEXT[],
    "answer_index" INTEGER NOT NULL,
    "explanation" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "quiz_question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_attempt" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "quiz_id" UUID NOT NULL,
    "score" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "answers" INTEGER[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_attempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mistake" (
    "id" UUID NOT NULL,
    "university_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "course_id" UUID,
    "topic_id" UUID,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "quiz_question_id" UUID,
    "question" TEXT NOT NULL,
    "wrong_answer" TEXT,
    "right_answer" TEXT NOT NULL,
    "note" TEXT,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mistake_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "study_note_university_id_user_id_idx" ON "study_note"("university_id", "user_id");

-- CreateIndex
CREATE INDEX "flashcard_university_id_user_id_due_date_idx" ON "flashcard"("university_id", "user_id", "due_date");

-- CreateIndex
CREATE INDEX "quiz_university_id_user_id_idx" ON "quiz"("university_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_id_user_id_key" ON "quiz"("id", "user_id");

-- CreateIndex
CREATE INDEX "quiz_question_quiz_id_idx" ON "quiz_question"("quiz_id");

-- CreateIndex
CREATE INDEX "quiz_attempt_quiz_id_created_at_idx" ON "quiz_attempt"("quiz_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "mistake_university_id_user_id_resolved_idx" ON "mistake"("university_id", "user_id", "resolved");

-- AddForeignKey
ALTER TABLE "study_note" ADD CONSTRAINT "study_note_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_note" ADD CONSTRAINT "study_note_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flashcard" ADD CONSTRAINT "flashcard_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flashcard" ADD CONSTRAINT "flashcard_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz" ADD CONSTRAINT "quiz_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz" ADD CONSTRAINT "quiz_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_question" ADD CONSTRAINT "quiz_question_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_question" ADD CONSTRAINT "quiz_question_quiz_id_user_id_fkey" FOREIGN KEY ("quiz_id", "user_id") REFERENCES "quiz"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_attempt" ADD CONSTRAINT "quiz_attempt_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_attempt" ADD CONSTRAINT "quiz_attempt_quiz_id_user_id_fkey" FOREIGN KEY ("quiz_id", "user_id") REFERENCES "quiz"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mistake" ADD CONSTRAINT "mistake_university_id_fkey" FOREIGN KEY ("university_id") REFERENCES "university"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mistake" ADD CONSTRAINT "mistake_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- Checks
-- ============================================================================
ALTER TABLE flashcard
  ADD CONSTRAINT flashcard_numbers CHECK (ease >= 1.3 AND interval_days >= 0 AND reps >= 0 AND lapses >= 0),
  ADD CONSTRAINT flashcard_text CHECK (length(front) BETWEEN 1 AND 2000 AND length(back) BETWEEN 1 AND 4000);
ALTER TABLE quiz_question
  ADD CONSTRAINT quiz_question_choices CHECK (cardinality(choices) BETWEEN 2 AND 8 AND answer_index >= 0 AND answer_index < cardinality(choices));
ALTER TABLE quiz_attempt ADD CONSTRAINT quiz_attempt_score CHECK (total >= 0 AND score BETWEEN 0 AND total);
ALTER TABLE mistake ADD CONSTRAINT mistake_source CHECK (source IN ('manual', 'quiz_question'));
ALTER TABLE study_note ADD CONSTRAINT study_note_size CHECK (length(body) <= 200000);

-- ============================================================================
-- Row-level security: a student's library is theirs alone, inside the current
-- university. Staff of the same university do not see it either.
-- ============================================================================
ALTER TABLE study_note    ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_note    FORCE ROW LEVEL SECURITY;
ALTER TABLE flashcard     ENABLE ROW LEVEL SECURITY;
ALTER TABLE flashcard     FORCE ROW LEVEL SECURITY;
ALTER TABLE quiz          ENABLE ROW LEVEL SECURITY;
ALTER TABLE quiz          FORCE ROW LEVEL SECURITY;
ALTER TABLE quiz_question ENABLE ROW LEVEL SECURITY;
ALTER TABLE quiz_question FORCE ROW LEVEL SECURITY;
ALTER TABLE quiz_attempt  ENABLE ROW LEVEL SECURITY;
ALTER TABLE quiz_attempt  FORCE ROW LEVEL SECURITY;
ALTER TABLE mistake       ENABLE ROW LEVEL SECURITY;
ALTER TABLE mistake       FORCE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['study_note', 'flashcard', 'quiz', 'quiz_question', 'quiz_attempt', 'mistake'] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (university_id = app_current_university() AND user_id = app_current_user()) '
      'WITH CHECK (university_id = app_current_university() AND user_id = app_current_user())',
      t || '_own', t);
  END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON study_note, flashcard, quiz, quiz_question, quiz_attempt, mistake TO app_rls;

-- The app language a person chose: en (English), ar (Arabic), ckb (Kurdish Sorani) or kmr (Kurdish Badini).
-- Plans, reminders, course updates and AI Tutor answers follow it. NULL until they choose (English is used).
ALTER TABLE users ADD COLUMN locale TEXT;
ALTER TABLE users ADD CONSTRAINT users_locale CHECK (locale IN ('en', 'ar', 'ckb', 'kmr'));
GRANT UPDATE (locale) ON users TO app_rls;

-- The AI Tutor allowance alerts, now in each admin's language.
CREATE OR REPLACE FUNCTION app_ai_budget_alert() RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  b record;
  v_level int;
  v_month text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM');
BEGIN
  SELECT * INTO b FROM app_ai_budget();
  IF b.budget IS NULL THEN RETURN; END IF;
  v_level := CASE WHEN b.used >= b.budget THEN 100 WHEN b.used >= b.budget * 0.8 THEN 80 ELSE 0 END;
  IF v_level = 0 THEN RETURN; END IF;
  INSERT INTO notification (id, university_id, user_id, kind, title, body, link, dedupe_key, created_at)
  SELECT gen_random_uuid(), m.university_id, m.user_id, 'ai_budget',
         CASE coalesce(u.locale, 'en')
           WHEN 'ar' THEN CASE WHEN v_level = 100 THEN 'نفدت حصة المعلّم الذكي لهذا الشهر' ELSE 'استُخدم 80% من حصة المعلّم الذكي' END
           WHEN 'ckb' THEN CASE WHEN v_level = 100 THEN 'بڕی مامۆستای زیرەک بۆ ئەم مانگە تەواو بوو' ELSE '80%ی بڕی مامۆستای زیرەک بەکارهات' END
           WHEN 'kmr' THEN CASE WHEN v_level = 100 THEN 'پشکا مامۆستایێ زیرەک بۆ ڤێ هەیڤێ ب دوماهی هات' ELSE '80% ژ پشکا مامۆستایێ زیرەک هاتە بکارئینان' END
           ELSE CASE WHEN v_level = 100 THEN 'AI Tutor allowance used up for this month' ELSE 'AI Tutor allowance 80% used' END
         END,
         CASE coalesce(u.locale, 'en')
           WHEN 'ar' THEN CASE WHEN v_level = 100
             THEN 'لا يستطيع الطلاب سؤال المعلّم الذكي حتى أول الشهر، إلا إذا رفعت الحصة الشهرية من الإعدادات.'
             ELSE 'استخدمت جامعتك 80% من حصة المعلّم الذكي لهذا الشهر. يمكنك رفعها من الإعدادات.' END
           WHEN 'ckb' THEN CASE WHEN v_level = 100
             THEN 'قوتابیان ناتوانن پرسیار لە مامۆستای زیرەک بکەن هەتا یەکی مانگ، مەگەر بڕی مانگانە لە ڕێکخستنەکان زیاد بکەیت.'
             ELSE 'زانکۆکەت 80%ی بڕی مامۆستای زیرەکی ئەم مانگەی بەکارهێناوە. دەتوانیت لە ڕێکخستنەکان زیادی بکەیت.' END
           WHEN 'kmr' THEN CASE WHEN v_level = 100
             THEN 'قوتابی نەشێن پسیاران ژ مامۆستایێ زیرەک بکەن هەتا ڕۆژا ئێکێ یا هەیڤێ، ئەگەر تو پشکا هەیڤانە د ڕێکخستنان دا زێدە نەکەی.'
             ELSE 'زانکۆیا تە 80% ژ پشکا مامۆستایێ زیرەک یا ڤێ هەیڤێ بکارئینا. دشێی د ڕێکخستنان دا زێدە بکەی.' END
           ELSE CASE WHEN v_level = 100
             THEN 'Students can''t ask the AI Tutor until the 1st, unless you raise the monthly allowance in Settings.'
             ELSE 'Your university has used 80% of this month''s AI Tutor allowance. You can raise it in Settings.' END
         END,
         '/settings#ai-budget', 'ai_budget:' || v_month || ':' || v_level, now()
  FROM membership m
  JOIN users u ON u.id = m.user_id
  WHERE m.university_id = app_current_university() AND m.role = 'UNIVERSITY_ADMIN'
    AND NOT EXISTS (SELECT 1 FROM notification_preference p
                    WHERE p.university_id = m.university_id AND p.user_id = m.user_id AND 'ai_budget' = ANY (p.muted))
  ON CONFLICT (user_id, dedupe_key) DO NOTHING;
END
$$;
REVOKE ALL ON FUNCTION app_ai_budget_alert() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_ai_budget_alert() TO app_rls;

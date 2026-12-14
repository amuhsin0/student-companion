-- The AI Tutor allowance kind (ai_budget) was added to notifications without being added to the kinds a person may
-- turn off, so turning it off failed. Allow every notification kind.
ALTER TABLE notification_preference DROP CONSTRAINT notification_preference_muted;
ALTER TABLE notification_preference ADD CONSTRAINT notification_preference_muted
  CHECK (muted <@ ARRAY['announcement', 'course_change', 'enrolled', 'deadline', 'at_risk', 'ai_budget']::TEXT[]);

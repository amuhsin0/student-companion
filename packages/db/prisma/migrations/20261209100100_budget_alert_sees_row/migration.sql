-- INSERT ... ON CONFLICT must also pass the SELECT policies, so the budget alert needs to see the alerts it writes.
-- Only for the owner role that app_ai_budget_alert() runs as, never the API's role, and only budget alerts.
CREATE POLICY notification_ai_budget_read ON notification FOR SELECT TO CURRENT_USER
  USING (university_id = app_current_university() AND kind = 'ai_budget');

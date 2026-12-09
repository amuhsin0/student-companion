-- A DELETE with a WHERE clause must also pass the SELECT policies, so the reset has to see the row it deletes.
-- Still only for the owner role (the SECURITY DEFINER function), never the API's role.
DROP POLICY user_totp_reset ON user_totp;
CREATE POLICY user_totp_reset ON user_totp FOR ALL TO CURRENT_USER
  USING (app_is_platform_owner());

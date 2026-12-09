-- Sign-in is Google only: the per-university OpenID Connect settings and their lookup are no longer used.
-- users.auth_subject stays: the development sign-in still uses it.
DROP FUNCTION app_sso_for_slug(text);
DROP TABLE sso_connection;

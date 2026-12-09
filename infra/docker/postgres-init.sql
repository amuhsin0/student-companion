-- Local development only. The API logs in as companion_api, which is a member of
-- app_rls (created by the first migration) and never owns tables, so row-level
-- security applies to every query it makes.
CREATE ROLE app_rls NOLOGIN;
CREATE ROLE companion_api LOGIN PASSWORD 'companion_api' IN ROLE app_rls;

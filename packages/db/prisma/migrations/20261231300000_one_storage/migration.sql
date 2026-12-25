-- One storage for each person, whatever it is used for: what they keep is counted over all their spaces together, instead of
-- each space having a limit of its own.
--
-- As with app.moving: these policies are only for the owner role the function runs as, and only while app.counting is on.
CREATE POLICY study_file_count ON study_file FOR SELECT TO CURRENT_USER USING (current_setting('app.counting', true) = 'on');
CREATE POLICY document_count ON document FOR SELECT TO CURRENT_USER USING (current_setting('app.counting', true) = 'on');

-- What the signed-in person keeps, by kind: their photos, recordings and PDFs everywhere (and uploads on their way), and the
-- course materials of the personal space they own. A university's materials are the university's.
CREATE FUNCTION app_storage_used() RETURNS TABLE (kind text, files int, size bigint)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_me uuid := app_current_user();
BEGIN
  PERFORM set_config('app.counting', 'on', true);
  RETURN QUERY
    SELECT f.kind, count(*)::int, sum(f.size)::bigint FROM study_file f WHERE f.user_id = v_me GROUP BY f.kind
    UNION ALL
    SELECT 'material'::text, count(*)::int, sum(d.size)::bigint FROM document d
    WHERE d.university_id IN (
      SELECT u.id FROM university u JOIN membership m ON m.university_id = u.id
      WHERE u.kind = 'personal' AND m.user_id = v_me AND m.role = 'UNIVERSITY_ADMIN')
    HAVING count(*) > 0;
  PERFORM set_config('app.counting', '', true);
END
$$;
REVOKE ALL ON FUNCTION app_storage_used() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_storage_used() TO app_rls;

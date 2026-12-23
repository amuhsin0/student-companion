-- Nightly copies of the whole database (.github/workflows/backup.yml). The host keeps only a few hours of history on its free
-- plan. Each copy reaches the bucket through the API in pieces, and each piece is noted in stored_object like any other
-- object, with the day it is to be deleted: the sweep that clears deleted files clears old copies too, and the bucket's total
-- (app_object_total) includes them.

-- Notes a piece of a copy, to be deleted after p_days. Only names under backups/: a file's object is never touched.
CREATE FUNCTION app_backup_keep(p_key text, p_size int, p_days int) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_key !~ '^backups/[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}/[0-9]{2}-of-[0-9]{2}$' THEN
    RAISE EXCEPTION 'not a backup: %', p_key USING ERRCODE = '22023';
  END IF;
  INSERT INTO stored_object (key, size, delete_after) VALUES (p_key, p_size, now() + make_interval(days => greatest(p_days, 1)))
  ON CONFLICT (key) DO UPDATE SET size = EXCLUDED.size, delete_after = EXCLUDED.delete_after;
END
$$;

REVOKE ALL ON FUNCTION app_backup_keep(text, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_backup_keep(text, int, int) TO app_rls;

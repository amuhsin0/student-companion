-- Photos, recordings and course materials can be kept in file storage (an S3 bucket) instead of in the database, which the
-- host limits to 1 GB. The database keeps the list: who owns each file, and the name (key) of each object that holds it.
-- Whoever may see the row gets the file, so row-level security decides about the files exactly as before.
--
-- stored_object: every object in the bucket. delete_after is set while nothing uses it: from just before it is sent until the
-- row that uses it is saved (so a send that breaks off is cleaned up), and again when that row is deleted, however that
-- happens. The API then deletes the object itself. It says nothing about whose file it is.
-- download_month: how much has been read back each month (UTC). The host includes 5 GB a month and stops the whole database
-- when that is used up, so the API stops opening files a little earlier.
-- The API's role reaches both only through the functions below.

CREATE TABLE stored_object (
    key TEXT NOT NULL,
    size INTEGER NOT NULL,
    delete_after TIMESTAMPTZ(3),
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT stored_object_pkey PRIMARY KEY (key)
);
ALTER TABLE stored_object ADD CONSTRAINT stored_object_fits CHECK (size > 0 AND length(key) BETWEEN 1 AND 200);
CREATE INDEX stored_object_delete_after_idx ON stored_object(delete_after);

CREATE TABLE download_month (
    month DATE NOT NULL,
    bytes BIGINT NOT NULL,

    CONSTRAINT download_month_pkey PRIMARY KEY (month)
);

ALTER TABLE study_file_part ALTER COLUMN bytes DROP NOT NULL;
ALTER TABLE study_file_part ADD COLUMN object_key TEXT;
ALTER TABLE study_file_part ADD CONSTRAINT study_file_part_one_place CHECK ((bytes IS NULL) <> (object_key IS NULL));
CREATE UNIQUE INDEX study_file_part_object_key_key ON study_file_part(object_key);
ALTER TABLE study_file_part ADD CONSTRAINT study_file_part_object_key_fkey FOREIGN KEY (object_key) REFERENCES stored_object(key) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE document_file ALTER COLUMN bytes DROP NOT NULL;
ALTER TABLE document_file ADD COLUMN object_key TEXT;
ALTER TABLE document_file ADD CONSTRAINT document_file_one_place CHECK ((bytes IS NULL) <> (object_key IS NULL));
CREATE UNIQUE INDEX document_file_object_key_key ON document_file(object_key);
ALTER TABLE document_file ADD CONSTRAINT document_file_object_key_fkey FOREIGN KEY (object_key) REFERENCES stored_object(key) ON DELETE RESTRICT ON UPDATE CASCADE;

-- However a file goes (one by one, with its course or note, or with the whole account), its object is marked for deletion.
CREATE FUNCTION app_object_unused() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE stored_object SET delete_after = now() WHERE key = OLD.object_key;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION app_object_unused() FROM PUBLIC;
CREATE TRIGGER study_file_part_object_unused AFTER DELETE ON study_file_part
  FOR EACH ROW WHEN (OLD.object_key IS NOT NULL) EXECUTE FUNCTION app_object_unused();
CREATE TRIGGER document_file_object_unused AFTER DELETE ON document_file
  FOR EACH ROW WHEN (OLD.object_key IS NOT NULL) EXECUTE FUNCTION app_object_unused();

-- Before an object is sent: notes its name, to be deleted in a day unless app_object_keep() is called.
CREATE FUNCTION app_object_reserve(p_key text, p_size int) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO stored_object (key, size, delete_after) VALUES (p_key, p_size, now() + interval '1 day');
$$;

-- In the transaction that saves the row using it. False if it has been cleaned up in the meantime.
CREATE FUNCTION app_object_keep(p_key text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE stored_object SET delete_after = NULL WHERE key = p_key AND delete_after > now();
  RETURN FOUND;
END
$$;

-- How many bytes the bucket holds, with what is still waiting to be deleted.
CREATE FUNCTION app_object_total() RETURNS bigint
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(sum(size), 0)::bigint FROM stored_object;
$$;

-- Objects to delete now. Each is handed out for ten minutes, so several API processes can do this at once, and one that
-- could not be deleted is tried again later. app_object_gone() forgets those that are gone.
CREATE FUNCTION app_object_claim(p_limit int) RETURNS TABLE (key text)
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE stored_object o SET delete_after = now() + interval '10 minutes'
  WHERE o.key IN (
    SELECT x.key FROM stored_object x
    WHERE x.delete_after <= now()
    ORDER BY x.delete_after LIMIT least(greatest(p_limit, 1), 500) FOR UPDATE SKIP LOCKED)
  RETURNING o.key;
$$;
CREATE FUNCTION app_object_gone(p_keys text[]) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM stored_object WHERE key = ANY(p_keys) AND delete_after IS NOT NULL;
$$;

-- Counts a download against this month. False, and not counted, when it would go over the limit.
CREATE FUNCTION app_download_count(p_bytes bigint, p_limit bigint) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_month date := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
BEGIN
  INSERT INTO download_month (month, bytes) VALUES (v_month, 0) ON CONFLICT DO NOTHING;
  UPDATE download_month SET bytes = bytes + greatest(p_bytes, 0) WHERE month = v_month AND bytes + greatest(p_bytes, 0) <= p_limit;
  RETURN FOUND;
END
$$;

-- ---- Moving files that are still in the database to file storage, one at a time.
-- As with app.pushing: these policies are only for the owner role the functions run as, and only while app.moving is on.
CREATE POLICY study_file_move ON study_file FOR SELECT TO CURRENT_USER USING (current_setting('app.moving', true) = 'on');
CREATE POLICY study_file_part_move ON study_file_part FOR SELECT TO CURRENT_USER USING (current_setting('app.moving', true) = 'on');
CREATE POLICY study_file_part_moved ON study_file_part FOR UPDATE TO CURRENT_USER
  USING (current_setting('app.moving', true) = 'on') WITH CHECK (current_setting('app.moving', true) = 'on');
CREATE POLICY document_file_move ON document_file FOR SELECT TO CURRENT_USER USING (current_setting('app.moving', true) = 'on');
CREATE POLICY document_file_moved ON document_file FOR UPDATE TO CURRENT_USER
  USING (current_setting('app.moving', true) = 'on') WITH CHECK (current_setting('app.moving', true) = 'on');

-- The next file still in the database, if any. (An upload on its way to becoming course material stays: it is gone in a moment.)
CREATE FUNCTION app_move_next() RETURNS TABLE (place text, id uuid, n int, bytes bytea)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM set_config('app.moving', 'on', true);
  RETURN QUERY
    SELECT 'part'::text, p.file_id, p.n, p.bytes FROM study_file_part p JOIN study_file f ON f.id = p.file_id
    WHERE p.object_key IS NULL AND f.status = 'ready' AND f.kind <> 'upload' LIMIT 1;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'document'::text, d.document_id, 0, d.bytes FROM document_file d WHERE d.object_key IS NULL LIMIT 1;
  END IF;
  PERFORM set_config('app.moving', '', true);
END
$$;

-- Lets go of the database's copy, once the API has read the object back and it is the same. p_sha256 is the object's own, in
-- hex: if it does not match what is here (or the file is gone), nothing changes and the answer is false.
CREATE FUNCTION app_move_done(p_place text, p_id uuid, p_n int, p_key text, p_sha256 text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_done boolean;
BEGIN
  PERFORM set_config('app.moving', 'on', true);
  IF p_place = 'part' THEN
    UPDATE study_file_part SET object_key = p_key, bytes = NULL
    WHERE file_id = p_id AND n = p_n AND object_key IS NULL AND encode(sha256(bytes), 'hex') = p_sha256;
  ELSE
    UPDATE document_file SET object_key = p_key, bytes = NULL
    WHERE document_id = p_id AND object_key IS NULL AND encode(sha256(bytes), 'hex') = p_sha256;
  END IF;
  v_done := FOUND;
  PERFORM set_config('app.moving', '', true);
  IF v_done AND NOT app_object_keep(p_key) THEN
    RAISE EXCEPTION 'the object is gone' USING ERRCODE = 'check_violation';
  END IF;
  RETURN v_done;
END
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'app_object_reserve(text, int)', 'app_object_keep(text)', 'app_object_total()', 'app_object_claim(int)', 'app_object_gone(text[])',
    'app_download_count(bigint, bigint)', 'app_move_next()', 'app_move_done(text, uuid, int, text, text)'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f || ' TO app_rls';
  END LOOP;
END
$$;

-- Things that went wrong (a request the server could not finish, a background job that failed, a crash in the app), so that
-- whoever runs ZANORA gets an email about them. The API takes names, addresses and anything people wrote out before a problem
-- is saved, and nothing here says whose screen it was. The same problem is one row, counted.
-- unsent: how often it happened since the last email about it. Rows go 30 days after they last happened.
-- The API's role reaches this only through the functions below.
CREATE TABLE error_report (
    key TEXT NOT NULL,
    source TEXT NOT NULL,
    name TEXT NOT NULL,
    message TEXT NOT NULL,
    place TEXT NOT NULL,
    detail TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    unsent INTEGER NOT NULL DEFAULT 1,
    first_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    emailed_at TIMESTAMPTZ(3),

    CONSTRAINT error_report_pkey PRIMARY KEY (key)
);
ALTER TABLE error_report ADD CONSTRAINT error_report_source CHECK (source IN ('server', 'background', 'website'));
ALTER TABLE error_report ADD CONSTRAINT error_report_fits CHECK (
  length(key) <= 64 AND length(name) <= 100 AND length(message) <= 400 AND length(place) <= 200 AND length(detail) <= 1000);

-- Counts a problem. Anyone can send a crash report from the website, so each source has room for 200 different problems:
-- made-up ones can never crowd out the server's own.
CREATE FUNCTION app_error_record(p_key text, p_source text, p_name text, p_message text, p_place text, p_detail text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE error_report SET count = count + 1, unsent = unsent + 1, last_at = now(), detail = p_detail WHERE key = p_key;
  IF FOUND THEN RETURN; END IF;
  IF (SELECT count(*) FROM error_report WHERE source = p_source) >= 200 THEN RETURN; END IF;
  INSERT INTO error_report (key, source, name, message, place, detail)
    VALUES (p_key, p_source, p_name, p_message, p_place, p_detail)
    ON CONFLICT (key) DO UPDATE SET count = error_report.count + 1, unsent = error_report.unsent + 1, last_at = now();
END
$$;

-- What the next email should tell about, marked as told: problems that happened since the last email about them, each at
-- most once a day. Nothing within an hour of the last email (a little less, as the job that asks runs every 15 minutes).
-- was: when each was last told before, so that a failed send can be undone.
CREATE FUNCTION app_error_claim() RETURNS TABLE (
  key text, source text, name text, message text, place text, detail text, times int, total int, first_at timestamptz, last_at timestamptz, was timestamptz)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  -- One at a time, so two jobs running at once do not both send.
  PERFORM pg_advisory_xact_lock(hashtextextended('app_error_claim', 0));
  DELETE FROM error_report e WHERE e.last_at < now() - interval '30 days';
  IF EXISTS (SELECT 1 FROM error_report e WHERE e.emailed_at > now() - interval '55 minutes') THEN RETURN; END IF;
  RETURN QUERY
    WITH due AS (
      SELECT e.key AS k, e.unsent AS n, e.emailed_at AS prev
      FROM error_report e
      WHERE e.unsent > 0 AND (e.emailed_at IS NULL OR e.emailed_at < now() - interval '23 hours 55 minutes')
      FOR UPDATE
    ), told AS (
      UPDATE error_report e SET emailed_at = now(), unsent = 0 FROM due WHERE e.key = due.k
      RETURNING e.key AS k, e.source, e.name, e.message, e.place, e.detail, due.n, e.count, e.first_at, e.last_at, due.prev
    )
    SELECT t.k, t.source, t.name, t.message, t.place, t.detail, t.n, t.count, t.first_at, t.last_at, t.prev
    FROM told t
    ORDER BY (t.source = 'website'), t.n DESC, t.last_at DESC;
END
$$;

-- The email could not be sent: the next run tells about it again.
CREATE FUNCTION app_error_unclaim(p_key text, p_times int, p_was timestamptz) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE error_report SET unsent = unsent + p_times, emailed_at = p_was WHERE key = p_key;
$$;

REVOKE ALL ON TABLE error_report FROM PUBLIC;
REVOKE ALL ON FUNCTION app_error_record(text, text, text, text, text, text), app_error_claim(), app_error_unclaim(text, int, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_error_record(text, text, text, text, text, text), app_error_claim(), app_error_unclaim(text, int, timestamptz) TO app_rls;

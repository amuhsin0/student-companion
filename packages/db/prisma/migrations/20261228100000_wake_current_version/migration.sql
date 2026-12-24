-- Wake-up calls now go to whichever version of the API is online then. Those booked before go to the version that booked them,
-- which would book the next one too, and so go on for ever beside the versions after it. It books through app_wake_claim:
-- that name now answers that there is nothing to book, and the API uses app_wake_book.
ALTER FUNCTION app_wake_claim(timestamptz) RENAME TO app_wake_book;

CREATE FUNCTION app_wake_claim(p_now timestamptz) RETURNS timestamptz
  LANGUAGE sql AS $$ SELECT NULL::timestamptz $$;
REVOKE ALL ON FUNCTION app_wake_claim(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_wake_claim(timestamptz) TO app_rls;

-- The next call is booked again, the new way.
UPDATE reminder_clock SET wake_at = NULL;

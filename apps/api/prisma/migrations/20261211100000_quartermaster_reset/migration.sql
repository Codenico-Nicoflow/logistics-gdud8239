-- An admin can start the אפסנאות over (while it is still being set up): one function, and nothing else, may delete or
-- rewrite what the append-only guards protect.
--
-- The guards keep refusing every UPDATE and DELETE, from anyone, EXCEPT while this function runs. "While this function
-- runs" is told by two things together: a flag set inside it, and the effective user differing from the session user,
-- which is true only inside a SECURITY DEFINER function. The application role can set the flag but cannot make the
-- second part true outside the function, so it cannot use the flag to get around the guard.
CREATE OR REPLACE FUNCTION qm_reset_allowed() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT current_setting('app.qm_reset', true) = 'on' AND current_user <> session_user $$;

CREATE OR REPLACE FUNCTION "qm_movements_append_only"() RETURNS trigger AS $$
BEGIN
  IF qm_reset_allowed() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'qm_movements is append-only (attempted %)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "qm_forms_append_only"() RETURNS trigger AS $$
BEGIN
  IF qm_reset_allowed() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '% is append-only (attempted %)', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

-- Erases every אפסנאות row of the current battalion and nothing of any other battalion or of the armory. It runs as the
-- owner (which the tenant policies do not bind), so the battalion is filtered here explicitly. Returns what it removed.
CREATE OR REPLACE FUNCTION qm_reset_battalion_data() RETURNS jsonb
    LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
    AS $$
DECLARE
  b TEXT := current_battalion_id();
  removed JSONB := '{}'::jsonb;
  n BIGINT;
BEGIN
  IF b IS NULL THEN RAISE EXCEPTION 'no battalion is set for this connection'; END IF;
  PERFORM set_config('app.qm_reset', 'on', true);

  DELETE FROM qm_count_lines WHERE battalion_id = b;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('countLines', n);
  DELETE FROM qm_counts WHERE battalion_id = b;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('counts', n);
  DELETE FROM qm_movements WHERE battalion_id = b;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('movements', n);
  DELETE FROM qm_holdings WHERE battalion_id = b;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('holdings', n);
  DELETE FROM qm_form_lines WHERE battalion_id = b;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('formLines', n);
  -- A form points at the one it replaced, so the chain is cut before the forms go.
  UPDATE qm_forms SET supersedes_form_id = NULL WHERE battalion_id = b;
  DELETE FROM qm_forms WHERE battalion_id = b;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('forms', n);
  DELETE FROM qm_company_rasaps WHERE battalion_id = b;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('rasaps', n);
  DELETE FROM qm_form_counters WHERE battalion_id = b;
  DELETE FROM qm_items WHERE battalion_id = b;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('items', n);

  PERFORM set_config('app.qm_reset', 'off', true);
  RETURN removed;
END
$$;

REVOKE ALL ON FUNCTION qm_reset_battalion_data() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'logistics_app') THEN
    GRANT EXECUTE ON FUNCTION qm_reset_battalion_data() TO logistics_app;
  END IF;
END $$;

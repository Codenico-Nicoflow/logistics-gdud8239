-- An admin can erase a soldier together with everything recorded about him (forms, movements, signatures, אפסנאות).
-- For a record that should never have existed, or a person whose data must go. It is the one door through the
-- append-only guards besides the אפסנאות reset, and it works the same way: the guards keep refusing every UPDATE and
-- DELETE EXCEPT while this function runs, told by a flag set inside it together with the effective user differing from
-- the session user (true only inside a SECURITY DEFINER function), so the application role cannot use the flag alone.
CREATE OR REPLACE FUNCTION soldier_erase_allowed() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT current_setting('app.soldier_erase', true) = 'on' AND current_user <> session_user $$;

-- The אפסנאות guards already honour qm_reset_allowed(); erasing a soldier deletes his אפסנאות forms and movements too.
CREATE OR REPLACE FUNCTION qm_reset_allowed() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$ SELECT (current_setting('app.qm_reset', true) = 'on' OR current_setting('app.soldier_erase', true) = 'on')
                 AND current_user <> session_user $$;

CREATE OR REPLACE FUNCTION movements_append_only() RETURNS trigger AS $$
BEGIN
  IF soldier_erase_allowed() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'movements is append-only (attempted %)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION issue_forms_append_only() RETURNS trigger AS $$
BEGIN
  IF soldier_erase_allowed() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'issue_forms is append-only (attempted %)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION issue_form_amendments_append_only() RETURNS trigger AS $$
BEGIN
  IF soldier_erase_allowed() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'issue_form_amendments is append-only (attempted %)', TG_OP;
END;
$$ LANGUAGE plpgsql;

-- Erases one soldier of the current battalion and every row that names him, and returns how much it removed. It runs
-- as the owner (which the tenant policies do not bind), so the battalion is checked here explicitly. It refuses while he
-- still holds anything (an open signature, an אפסנאות holding): that equipment is out there, and erasing the record
-- would make it vanish from the books instead of coming back.
CREATE OR REPLACE FUNCTION erase_soldier(p_soldier_id TEXT) RETURNS jsonb
    LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp
    AS $$
DECLARE
  b TEXT := current_battalion_id();
  removed JSONB := '{}'::jsonb;
  n BIGINT;
BEGIN
  IF b IS NULL THEN RAISE EXCEPTION 'no battalion is set for this connection'; END IF;
  PERFORM 1 FROM soldiers WHERE id = p_soldier_id AND battalion_id = b;
  IF NOT FOUND THEN RAISE EXCEPTION 'soldier not found' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (SELECT 1 FROM signatures WHERE soldier_id = p_soldier_id AND returned_at IS NULL) THEN
    RAISE EXCEPTION 'soldier still holds equipment' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM qm_holdings WHERE soldier_id = p_soldier_id AND quantity > 0) THEN
    RAISE EXCEPTION 'soldier still holds אפסנאות equipment' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.soldier_erase', 'on', true);

  DELETE FROM ifsun_records WHERE soldier_id = p_soldier_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('stored', n);
  DELETE FROM movements WHERE soldier_id = p_soldier_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('movements', n);
  -- A form points at the one it replaced; all of them are his, so the chain is cut before they go.
  UPDATE issue_forms SET supersedes_form_id = NULL WHERE soldier_id = p_soldier_id;
  DELETE FROM issue_forms WHERE soldier_id = p_soldier_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('forms', n);
  DELETE FROM signatures WHERE soldier_id = p_soldier_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('signatures', n);

  DELETE FROM qm_movements WHERE soldier_id = p_soldier_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('qmMovements', n);
  DELETE FROM qm_form_lines WHERE form_id IN (SELECT id FROM qm_forms WHERE soldier_id = p_soldier_id);
  UPDATE qm_forms SET supersedes_form_id = NULL WHERE soldier_id = p_soldier_id;
  DELETE FROM qm_forms WHERE soldier_id = p_soldier_id;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed || jsonb_build_object('qmForms', n);
  DELETE FROM qm_holdings WHERE soldier_id = p_soldier_id;
  DELETE FROM qm_company_rasaps WHERE soldier_id = p_soldier_id;

  -- Not evidence, just a pointer to a row that is going: the import report keeps its line without him.
  UPDATE import_issues SET soldier_id = NULL WHERE soldier_id = p_soldier_id;

  -- Enlistments and allocations go with him (they cascade).
  DELETE FROM soldiers WHERE id = p_soldier_id;

  PERFORM set_config('app.soldier_erase', 'off', true);
  RETURN removed;
END
$$;

REVOKE ALL ON FUNCTION erase_soldier(TEXT) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'logistics_app') THEN
    GRANT EXECUTE ON FUNCTION erase_soldier(TEXT) TO logistics_app;
  END IF;
END $$;

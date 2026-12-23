-- The public demo database only, never production (this is not a migration).
--
-- Load the made-up data once, then run `SELECT public.demo_snapshot();` to keep a copy of every
-- public table in the demo_seed schema. The demo site's daily keep-alive then calls
-- `demo_reset(owner)`, which puts every table back to that copy. p_owner is the demo account's
-- id today; if a visitor deleted the account and it was recreated with a new id, every
-- reference to the old one moves to the new one.

CREATE SCHEMA IF NOT EXISTS demo_seed;
REVOKE ALL ON SCHEMA demo_seed FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.demo_snapshot() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record;
BEGIN
  SET LOCAL client_min_messages = warning;
  FOR r IN SELECT c.relname FROM pg_class c
           WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' LOOP
    EXECUTE format('DROP TABLE IF EXISTS demo_seed.%I', r.relname);
    EXECUTE format('CREATE TABLE demo_seed.%I AS TABLE public.%I', r.relname, r.relname);
  END LOOP;
  DROP TABLE IF EXISTS demo_seed.owner;
  CREATE TABLE demo_seed.owner AS
    SELECT id FROM public.user_profiles WHERE role = 'owner' ORDER BY created_at LIMIT 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.demo_reset(p_owner uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r record;
  c record;
  v_tables text;
  v_columns text;
  v_old uuid := (SELECT id FROM demo_seed.owner LIMIT 1);
BEGIN
  -- Reload as is: no triggers, no foreign-key checks, the copy is already consistent.
  SET LOCAL session_replication_role = replica;
  SELECT string_agg(format('public.%I', t.table_name), ', ') INTO v_tables
  FROM information_schema.tables t
  WHERE t.table_schema = 'demo_seed' AND t.table_name <> 'owner'
    AND to_regclass(format('public.%I', t.table_name)) IS NOT NULL;
  -- One statement for all of them: a table someone else references can't be emptied alone.
  EXECUTE format('TRUNCATE %s RESTART IDENTITY CASCADE', v_tables);
  FOR r IN SELECT t.table_name FROM information_schema.tables t
           WHERE t.table_schema = 'demo_seed' AND t.table_name <> 'owner'
             AND to_regclass(format('public.%I', t.table_name)) IS NOT NULL LOOP
    -- Generated columns compute themselves, and one added since the copy was taken keeps its
    -- default; every other column comes from the copy.
    SELECT string_agg(format('%I', col.column_name), ', ' ORDER BY col.ordinal_position) INTO v_columns
    FROM information_schema.columns col
    WHERE col.table_schema = 'public' AND col.table_name = r.table_name AND col.is_generated = 'NEVER'
      AND EXISTS (SELECT 1 FROM information_schema.columns kept
        WHERE kept.table_schema = 'demo_seed' AND kept.table_name = r.table_name
          AND kept.column_name = col.column_name);
    EXECUTE format('INSERT INTO public.%I (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM demo_seed.%I',
      r.table_name, v_columns, v_columns, r.table_name);
    IF p_owner IS NOT NULL AND v_old IS NOT NULL AND p_owner <> v_old THEN
      FOR c IN SELECT column_name FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = r.table_name AND data_type = 'uuid' LOOP
        EXECUTE format('UPDATE public.%I SET %I = $1 WHERE %I = $2', r.table_name, c.column_name, c.column_name)
          USING p_owner, v_old;
      END LOOP;
    END IF;
  END LOOP;
END;
$$;

-- Only the server, with the service key, may call these: a visitor must never wipe the demo.
REVOKE ALL ON FUNCTION public.demo_snapshot() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.demo_reset(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demo_snapshot() TO service_role;
GRANT EXECUTE ON FUNCTION public.demo_reset(uuid) TO service_role;

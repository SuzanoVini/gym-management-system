-- Keeps members and cancellations in step with Zen Planner's people feed.
--   * zenplanner_people: the latest state of each person, folded from the raw deliveries
--   * members: status, contact details and new members follow that state
--   * cancellations: what happened, when notice was given, and an automatic undo
-- Zen Planner emails a cancellation but never its reversal, so the undo is inferred from what
-- the person does afterwards, and it is itself reversed if Zen Planner later drops them.

CREATE TABLE IF NOT EXISTS public.zenplanner_people (
  person_id text PRIMARY KEY,
  family_id text,
  name text NOT NULL,
  name_normalized text GENERATED ALWAYS AS (lower(trim(both from name))) STORED,
  birth_date date,
  email text,
  phone text,
  status text NOT NULL,             -- STUDENT, ALUMNI or PROSPECT
  status_since timestamptz NOT NULL,
  student_seen_at timestamptz,      -- latest delivery that called them a student
  left_at timestamptz,              -- latest move from student to alumni
  returned_at timestamptz,          -- latest move from alumni to student
  last_event_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS zenplanner_people_name_idx ON public.zenplanner_people (name_normalized);
-- Service role only, like the other zenplanner tables.
ALTER TABLE public.zenplanner_people ENABLE ROW LEVEL SECURITY;

-- Every cancellation email is read once. Without this a cancellation that staff deleted or
-- re-dated came back on the next run.
CREATE TABLE IF NOT EXISTS public.zenplanner_cancellation_emails (
  message_id text PRIMARY KEY,
  processed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.zenplanner_cancellation_emails ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS zp_person_id text UNIQUE,
  ADD COLUMN IF NOT EXISTS zp_family_id text,
  -- When the plan was last read from a roster upload. The people feed never carries the plan.
  ADD COLUMN IF NOT EXISTS plan_synced_at timestamptz;
UPDATE public.members SET plan_synced_at = last_sync_at WHERE plan_synced_at IS NULL;

ALTER TABLE public.cancellations
  ADD COLUMN IF NOT EXISTS zp_person_id text,
  ADD COLUMN IF NOT EXISTS received_on date,
  ADD COLUMN IF NOT EXISTS kind text
    CHECK (kind IN ('left', 'asp_ended', 'regular_ended', 'plan_change')),
  ADD COLUMN IF NOT EXISTS details_done_at timestamptz,
  ADD COLUMN IF NOT EXISTS undone_on date,
  ADD COLUMN IF NOT EXISTS undone_reason text CHECK (undone_reason IN ('returned', 'replaced')),
  -- Holds this cancellation cut short, with their previous end, so an undo can put them back.
  ADD COLUMN IF NOT EXISTS closed_holds jsonb NOT NULL DEFAULT '[]'::jsonb;
-- The one question every reader asks: did this person really leave the gym?
ALTER TABLE public.cancellations
  ADD COLUMN IF NOT EXISTS counts boolean
    GENERATED ALWAYS AS (undone_on IS NULL AND coalesce(kind, 'left') = 'left') STORED;

-- History needs no follow-up. Only cancellations still ahead do.
UPDATE public.cancellations SET details_done_at = now()
WHERE details_done_at IS NULL AND (date IS NULL OR date < current_date OR source IS DISTINCT FROM 'cron');

-- The gym's calendar day of a moment.
CREATE OR REPLACE FUNCTION public.gym_day(moment timestamptz)
RETURNS date
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT (moment AT TIME ZONE 'America/Vancouver')::date $$;

-- Folds deliveries into zenplanner_people. Order comes from Zen Planner's own update time, not
-- from when a delivery arrived, so a late or replayed one can't bring back an older status.
CREATE OR REPLACE FUNCTION public.record_zenplanner_people(people jsonb)
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  p record;
  applied integer := 0;
  touched integer;
BEGIN
  FOR p IN
    SELECT x.* FROM jsonb_to_recordset(people) AS x(
      person_id text, family_id text, name text, birth_date date, email text, phone text,
      status text, happened_at timestamptz)
    ORDER BY x.happened_at
  LOOP
    INSERT INTO public.zenplanner_people AS z
      (person_id, family_id, name, birth_date, email, phone, status, status_since,
       student_seen_at, last_event_at)
    VALUES
      (p.person_id, p.family_id, p.name, p.birth_date, p.email, p.phone, p.status, p.happened_at,
       CASE WHEN p.status = 'STUDENT' THEN p.happened_at END, p.happened_at)
    ON CONFLICT (person_id) DO UPDATE SET
      family_id = coalesce(excluded.family_id, z.family_id),
      name = excluded.name,
      birth_date = coalesce(excluded.birth_date, z.birth_date),
      email = coalesce(excluded.email, z.email),
      phone = coalesce(excluded.phone, z.phone),
      status = excluded.status,
      status_since = CASE WHEN z.status = excluded.status THEN z.status_since ELSE excluded.last_event_at END,
      student_seen_at = coalesce(excluded.student_seen_at, z.student_seen_at),
      left_at = CASE WHEN z.status = 'STUDENT' AND excluded.status = 'ALUMNI'
        THEN excluded.last_event_at ELSE z.left_at END,
      returned_at = CASE WHEN z.status = 'ALUMNI' AND excluded.status = 'STUDENT'
        THEN excluded.last_event_at ELSE z.returned_at END,
      last_event_at = excluded.last_event_at
    WHERE excluded.last_event_at >= z.last_event_at;
    GET DIAGNOSTICS touched = ROW_COUNT;
    applied := applied + touched;
  END LOOP;
  RETURN applied;
END;
$$;

-- Brings members and cancellations in line with zenplanner_people and the check-ins.
-- Idempotent: the webhook and the cron both call it.
CREATE OR REPLACE FUNCTION public.sync_zenplanner_members()
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  today date := public.gym_day(now());
  added integer;
  undone integer;
  reapplied integer;
BEGIN
  -- The webhook and the cron can overlap.
  PERFORM pg_advisory_xact_lock(hashtext('sync_zenplanner_members'));

  -- Link by name once, only when the name points at one person and birth dates don't disagree.
  UPDATE public.members m
  SET zp_person_id = z.person_id
  FROM public.zenplanner_people z
  WHERE m.zp_person_id IS NULL
    AND z.name_normalized = m.name_normalized
    AND z.status <> 'PROSPECT'
    AND NOT EXISTS (
      SELECT 1 FROM public.zenplanner_people o
      WHERE o.name_normalized = z.name_normalized AND o.person_id <> z.person_id AND o.status <> 'PROSPECT')
    AND NOT EXISTS (SELECT 1 FROM public.members t WHERE t.zp_person_id = z.person_id)
    AND (z.birth_date IS NULL OR m.birth_date IS NULL
      OR m.birth_date !~ '^\d{1,2}-[A-Za-z]{3}-\d{4}$' OR m.birth_date::date = z.birth_date);

  -- A student the roster has never seen is a new member.
  INSERT INTO public.members (name, birth_date, email, phone, status, last_sync_at, zp_person_id, zp_family_id)
  SELECT z.name, to_char(z.birth_date, 'FMDD-Mon-YYYY'), z.email, z.phone, 'Active',
         z.student_seen_at, z.person_id, z.family_id
  FROM public.zenplanner_people z
  WHERE z.status = 'STUDENT'
    AND NOT EXISTS (SELECT 1 FROM public.members m WHERE m.zp_person_id = z.person_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.zenplanner_people o
      WHERE o.name_normalized = z.name_normalized AND o.person_id <> z.person_id AND o.status <> 'PROSPECT')
  ON CONFLICT (name_normalized) DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;

  -- Only facts newer than the last roster upload change a status. A hold is still a student.
  UPDATE public.members m
  SET zp_family_id = coalesce(z.family_id, m.zp_family_id),
      email = coalesce(z.email, m.email),
      phone = coalesce(z.phone, m.phone),
      birth_date = coalesce(m.birth_date, to_char(z.birth_date, 'FMDD-Mon-YYYY')),
      status = CASE
        WHEN z.last_event_at <= coalesce(m.plan_synced_at, '-infinity') THEN m.status
        WHEN z.status = 'ALUMNI' THEN 'Inactive'
        WHEN z.status = 'STUDENT' AND m.status = 'Inactive' THEN 'Active'
        ELSE m.status END,
      last_sync_at = greatest(m.last_sync_at, z.student_seen_at)
  FROM public.zenplanner_people z
  WHERE z.person_id = m.zp_person_id
    AND (coalesce(z.family_id, m.zp_family_id), coalesce(z.email, m.email), coalesce(z.phone, m.phone),
         coalesce(m.birth_date, to_char(z.birth_date, 'FMDD-Mon-YYYY')),
         greatest(m.last_sync_at, z.student_seen_at),
         CASE
           WHEN z.last_event_at <= coalesce(m.plan_synced_at, '-infinity') THEN m.status
           WHEN z.status = 'ALUMNI' THEN 'Inactive'
           WHEN z.status = 'STUDENT' AND m.status = 'Inactive' THEN 'Active'
           ELSE m.status END)
      IS DISTINCT FROM (m.zp_family_id, m.email, m.phone, m.birth_date, m.last_sync_at, m.status);

  -- Recent ones only: an old cancellation may belong to someone else with the same name.
  UPDATE public.cancellations c
  SET zp_person_id = m.zp_person_id
  FROM public.members m
  WHERE c.zp_person_id IS NULL AND m.zp_person_id IS NOT NULL AND c.date > today - 90
    AND m.name_normalized = c.name_normalized;

  -- A newer email that arrived before this one took effect replaces it (a moved last day).
  -- The holds the first one cut short pass to the newer one.
  WITH pair AS (
    SELECT DISTINCT ON (c.id) c.id, n.id AS newer, c.closed_holds
    FROM public.cancellations c JOIN public.cancellations n
      ON n.zp_person_id = c.zp_person_id AND n.id <> c.id AND n.source = 'cron'
      AND n.undone_on IS NULL AND n.received_on > c.received_on AND n.received_on <= c.date
    WHERE c.undone_on IS NULL AND c.source = 'cron'
    ORDER BY c.id, n.received_on DESC
  ), passed AS (
    UPDATE public.cancellations n SET closed_holds = n.closed_holds || pair.closed_holds
    FROM pair WHERE n.id = pair.newer AND pair.closed_holds <> '[]'::jsonb
      AND NOT EXISTS (SELECT 1 FROM pair p WHERE p.id = n.id)
  )
  UPDATE public.cancellations c
  SET undone_on = today, undone_reason = 'replaced'
  FROM pair WHERE c.id = pair.id;

  -- Undone: still a student and training again after the last day. Being listed as a student is
  -- not enough, because Zen Planner sometimes drops people weeks late. Coming back within a week
  -- of being dropped is an undo too; later than that is a new start and the exit stands.
  UPDATE public.cancellations c
  SET undone_on = today, undone_reason = 'returned'
  FROM public.zenplanner_people z
  WHERE z.person_id = c.zp_person_id
    AND c.undone_on IS NULL AND c.source = 'cron' AND coalesce(c.kind, 'left') = 'left'
    AND c.date < today
    AND z.status = 'STUDENT'
    AND (
      (public.gym_day(z.returned_at) BETWEEN c.date AND c.date + 14 AND z.left_at > z.returned_at - interval '7 days')
      OR (coalesce(public.gym_day(z.left_at) < c.received_on, true) AND EXISTS (
        SELECT 1 FROM public.zenplanner_checkins ch
        WHERE ch.person_id = z.person_id AND ch.class_date > c.date AND ch.class_date <= c.date + 30
          AND NOT ch.is_drop_in AND NOT ch.is_free_trial))
    );
  GET DIAGNOSTICS undone = ROW_COUNT;

  -- They were dropped after all: the cancellation stands again.
  UPDATE public.cancellations c
  SET undone_on = NULL, undone_reason = NULL
  FROM public.zenplanner_people z
  WHERE z.person_id = c.zp_person_id AND c.undone_reason = 'returned'
    AND z.status = 'ALUMNI' AND public.gym_day(z.left_at) >= c.undone_on AND public.gym_day(z.left_at) <= c.date + 45
    AND NOT EXISTS (
      SELECT 1 FROM public.cancellations n
      WHERE n.zp_person_id = c.zp_person_id AND n.id <> c.id AND n.date > c.date);
  GET DIAGNOSTICS reapplied = ROW_COUNT;

  -- An undone exit gives back the holds it cut short, unless someone changed them since.
  UPDATE public.holds h
  SET "end" = (x ->> 'end')::date
  FROM public.cancellations c, jsonb_array_elements(c.closed_holds) x
  WHERE c.undone_on IS NOT NULL AND h.id = (x ->> 'id')::uuid AND h."end" = c.date;
  -- And closes them once more when the cancellation stands after all.
  UPDATE public.holds h
  SET "end" = c.date
  FROM public.cancellations c, jsonb_array_elements(c.closed_holds) x
  WHERE c.undone_on IS NULL AND c.zp_person_id IS NOT NULL AND h.id = (x ->> 'id')::uuid
    AND h."end" IS NOT DISTINCT FROM (x ->> 'end')::date AND coalesce(h."end", 'infinity') > c.date;

  RETURN jsonb_build_object('members_added', added, 'undone', undone, 'reapplied', reapplied);
END;
$$;

-- Everything the cancellation alert shows, in one read. Raw Zen Planner tables stay private.
CREATE OR REPLACE FUNCTION public.cancellation_alerts()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH t AS (SELECT public.gym_day(now()) AS today)
  SELECT jsonb_build_object(
    'needs_details', (
      SELECT coalesce(jsonb_agg(c.id ORDER BY c.date), '[]') FROM public.cancellations c
      WHERE c.details_done_at IS NULL AND c.undone_on IS NULL AND c.source = 'cron'),
    'undone', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'date', c.date)
        ORDER BY c.undone_on DESC), '[]') FROM public.cancellations c, t
      WHERE c.undone_reason = 'returned' AND c.undone_on > t.today - 14),
    'still_student', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'date', c.date)
        ORDER BY c.date), '[]')
      FROM public.cancellations c JOIN public.zenplanner_people z ON z.person_id = c.zp_person_id, t
      WHERE c.counts AND c.date < t.today - 1 AND c.date > t.today - 45 AND z.status = 'STUDENT'
        AND coalesce(public.gym_day(z.left_at) < c.received_on, true)),
    'left_without_email', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', z.person_id, 'name', z.name,
        'date', public.gym_day(z.left_at)) ORDER BY z.left_at), '[]')
      FROM public.zenplanner_people z, t
      WHERE z.status = 'ALUMNI' AND public.gym_day(z.left_at) > t.today - 14
        AND NOT EXISTS (
          SELECT 1 FROM public.cancellations c
          WHERE (c.zp_person_id = z.person_id OR c.name_normalized = z.name_normalized)
            AND c.date > public.gym_day(z.left_at) - 60)),
    'people_feed_at', (
      SELECT max(received_at) FROM public.zenplanner_webhook_events WHERE feed = 'people')
  );
$$;

REVOKE EXECUTE ON FUNCTION public.record_zenplanner_people(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_zenplanner_members() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cancellation_alerts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_zenplanner_people(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_zenplanner_members() TO service_role;
GRANT EXECUTE ON FUNCTION public.cancellation_alerts() TO authenticated, service_role;

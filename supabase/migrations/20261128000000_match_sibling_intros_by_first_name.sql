-- Siblings booked into the same class share a parent's email/phone, so each check-in
-- matched every sibling's intro and the one-to-one rule skipped them all. When the
-- contact match is ambiguous, fall back to the pairs whose first names also match,
-- still one-to-one. Only the intro half of apply_zenplanner_checkins changes.

CREATE OR REPLACE FUNCTION public.apply_zenplanner_checkins(since date)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  intros_marked integer;
  members_updated integer;
BEGIN
  -- Intros: same date, same time, compatible class, same email or phone, and the
  -- pairing must be one-to-one, either on contact alone or, for siblings sharing a
  -- contact, among the pairs whose first names also match. Anything else stays for a
  -- human to decide.
  WITH c AS (
    SELECT ch.attendance_id, ch.email, ch.phone, ch.class_date, ch.class_time,
           ch.class_name, ch.first_name, cm.system_name
    FROM public.zenplanner_checkins ch
    LEFT JOIN public.class_mappings cm ON cm.zenplanner_name = ch.class_name
    WHERE ch.class_date >= since
  ),
  pairs AS (
    SELECT c.attendance_id, i.id AS intro_id,
           (coalesce(c.first_name, '') <> ''
            AND left(lower(btrim(i.name)), length(c.first_name)) = lower(c.first_name))
             AS name_match
    FROM c
    JOIN public.intros i
      ON i.date = to_char(c.class_date, 'YYYY-MM-DD')
     AND upper(btrim(i.time)) = c.class_time
     AND (i.class = c.system_name OR i.class = c.class_name)
     AND ((c.email IS NOT NULL AND i.email_normalized = c.email)
       OR (c.phone IS NOT NULL AND i.phone_normalized = c.phone))
    WHERE i.status IS DISTINCT FROM 'Cancelled'
      AND i.is_spam IS NOT TRUE
  ),
  ranked AS (
    SELECT intro_id, name_match,
           count(*) OVER (PARTITION BY attendance_id) AS per_checkin,
           count(*) OVER (PARTITION BY intro_id) AS per_intro,
           count(*) FILTER (WHERE name_match) OVER (PARTITION BY attendance_id) AS named_per_checkin,
           count(*) FILTER (WHERE name_match) OVER (PARTITION BY intro_id) AS named_per_intro
    FROM pairs
  )
  UPDATE public.intros i
  SET attended = 'Yes'
  FROM ranked r
  WHERE i.id = r.intro_id
    AND ((r.per_checkin = 1 AND r.per_intro = 1)
      OR (r.name_match AND r.named_per_checkin = 1 AND r.named_per_intro = 1))
    AND coalesce(i.attended::text, '') = '';
  GET DIAGNOSTICS intros_marked = ROW_COUNT;

  -- Members: same email or phone AND same first name (families share contacts),
  -- one member per check-in. The date only ever moves forward.
  WITH m AS (
    SELECT id, name,
           nullif(lower(btrim(email, ' ')), '') AS email,
           nullif(
             CASE
               WHEN length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) = 11
                AND left(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 1) = '1'
               THEN substr(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 2)
               ELSE regexp_replace(coalesce(phone, ''), '\D', '', 'g')
             END, '') AS phone
    FROM public.members
  ),
  pairs AS (
    SELECT ch.attendance_id, ch.class_date, m.id AS member_id
    FROM public.zenplanner_checkins ch
    JOIN m
      ON ((ch.email IS NOT NULL AND m.email = ch.email)
       OR (ch.phone IS NOT NULL AND m.phone = ch.phone))
     AND coalesce(ch.first_name, '') <> ''
     AND left(lower(m.name), length(ch.first_name)) = lower(ch.first_name)
    WHERE ch.class_date >= since
  ),
  latest AS (
    SELECT member_id, max(class_date) AS d
    FROM (
      SELECT member_id, class_date, count(*) OVER (PARTITION BY attendance_id) AS n
      FROM pairs
    ) x
    WHERE n = 1
    GROUP BY member_id
  )
  UPDATE public.members mem
  SET last_checkin_date = latest.d
  FROM latest
  WHERE mem.id = latest.member_id
    AND (mem.last_checkin_date IS NULL OR mem.last_checkin_date < latest.d);
  GET DIAGNOSTICS members_updated = ROW_COUNT;

  RETURN jsonb_build_object('intros_marked', intros_marked, 'members_updated', members_updated);
END;
$$;

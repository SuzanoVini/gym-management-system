-- The same record can't be saved twice, whether it is typed, imported or comes from an email.
-- Holds and cancellations already had this (20260729210000 and later).

CREATE UNIQUE INDEX IF NOT EXISTS idx_signups_once
  ON public.signups (lower(trim(name)), membership, membership_date);
-- The same person can book two times on one day, but not two classes at once.
CREATE UNIQUE INDEX IF NOT EXISTS idx_intros_once
  ON public.intros (lower(trim(name)), date, time);
CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_members_once
  ON public.staff_members (lower(trim(full_name))) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_periods_once
  ON public.payroll_periods (start_date, end_date);
-- The same line pasted into payroll's quick import again: the note holds its class time.
CREATE UNIQUE INDEX IF NOT EXISTS idx_time_entries_quick_import_once
  ON public.time_entries (staff_hours_id, entry_date, entry_type, hours, is_after_school_program, notes)
  WHERE notes LIKE 'Quick import %';

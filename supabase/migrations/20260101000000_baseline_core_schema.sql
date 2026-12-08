-- ============================================
-- BASELINE: CORE SCHEMA THAT PREDATES THE MIGRATIONS
-- ============================================
-- The intros/sign-ups/holds/cancellations tables were first created by hand in
-- the Supabase dashboard, so no migration ever created them, and a fresh
-- project could not run `supabase db push`. This file recreates them as
-- they stood before 20260110000000, so every later migration (renames, type
-- changes, added columns) applies on top unchanged.
--
-- A database that already has these objects does not need this file. Mark it as
-- applied instead of running it:
--   supabase migration repair --status applied 20260101000000

-- ---------- API access ----------
-- Newer Supabase projects no longer grant the API roles access to new tables.
-- Signed-in users need it for the app to work; Row Level Security still decides
-- which rows they see. Logged-out visitors (anon) are deliberately left out.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO authenticated, service_role;

-- ---------- Enums ----------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'attendance_status') THEN
    CREATE TYPE public.attendance_status AS ENUM ('', 'Yes', 'No', 'Partial');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'signup_status') THEN
    CREATE TYPE public.signup_status AS ENUM ('', 'Yes', 'No', 'Pending');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'intro_status') THEN
    CREATE TYPE public.intro_status AS ENUM ('Active', 'Cancelled', 'Completed');
  END IF;
  -- 'Flex 10' / 'Flex 20' are added by 20260715010000.
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'membership_type') THEN
    CREATE TYPE public.membership_type AS ENUM ('Integrity', 'Legacy', 'Special', 'ASP');
  END IF;
END;
$$;

-- ---------- Helper functions ----------
CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_user_id() RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  AS $$
BEGIN
  RETURN auth.uid()::TEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_authenticated() RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER
  AS $$
BEGIN
  RETURN auth.role() = 'authenticated';
END;
$$;

CREATE OR REPLACE FUNCTION public.set_created_by() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  AS $$
BEGIN
  NEW.created_by = current_user_id();
  RETURN NEW;
END;
$$;

-- ---------- Tables ----------
-- intros.date starts as the day-of-month integer; 20260423000001 turns it into text.
CREATE TABLE IF NOT EXISTS public.intros (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  month varchar NOT NULL,
  date integer NOT NULL,
  time varchar,
  class varchar,
  name varchar NOT NULL,
  email varchar,
  phone varchar,
  staff varchar,
  attended public.attendance_status DEFAULT '',
  signed_up public.signup_status DEFAULT '',
  follow_up_status varchar,
  last_follow_up timestamptz,
  created_by uuid REFERENCES auth.users(id),
  status public.intro_status DEFAULT 'Active'
);

CREATE TABLE IF NOT EXISTS public.signups (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  month varchar NOT NULL,
  name varchar NOT NULL,
  membership public.membership_type NOT NULL,
  membership_date date,
  first_payment_date date,
  signup_package boolean DEFAULT false,
  notes text,
  created_by uuid REFERENCES auth.users(id)
);

CREATE TABLE IF NOT EXISTS public.cancellations (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  month varchar NOT NULL,
  name varchar NOT NULL,
  date date,
  reason varchar,
  age_category varchar,
  age_group text,
  notes text,
  created_by uuid REFERENCES auth.users(id)
);

-- holds.start_date / end_date are renamed to "start" / "end" by 20260521000001.
CREATE TABLE IF NOT EXISTS public.holds (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  month varchar NOT NULL,
  name varchar NOT NULL,
  start_date date,
  end_date date,
  reason varchar,
  fee varchar,
  created_by uuid REFERENCES auth.users(id)
);

CREATE TABLE IF NOT EXISTS public.follow_ups (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  month text,
  name text,
  class text,
  contact_info text,
  last_contact_date date,
  next_followup_date date,
  status text DEFAULT 'Pending',
  priority text DEFAULT 'Medium',
  notes text,
  intro_id uuid REFERENCES public.intros(id),
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.follow_up_notes (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  intro_id uuid REFERENCES public.intros(id),
  note text NOT NULL,
  created_by uuid REFERENCES auth.users(id),
  staff_name varchar
);

CREATE TABLE IF NOT EXISTS public.intro_class_history (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  intro_id uuid NOT NULL REFERENCES public.intros(id),
  month varchar NOT NULL,
  date integer NOT NULL,
  time varchar,
  class varchar,
  staff varchar,
  attended public.attendance_status DEFAULT '',
  notes text
);

CREATE TABLE IF NOT EXISTS public.settings (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  key varchar NOT NULL UNIQUE,
  value jsonb NOT NULL,
  description text
);

-- ---------- Triggers ----------
CREATE OR REPLACE TRIGGER set_intros_created_by BEFORE INSERT ON public.intros
  FOR EACH ROW EXECUTE FUNCTION public.set_created_by();
CREATE OR REPLACE TRIGGER set_intros_updated_at BEFORE UPDATE ON public.intros
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER set_signups_created_by BEFORE INSERT ON public.signups
  FOR EACH ROW EXECUTE FUNCTION public.set_created_by();
CREATE OR REPLACE TRIGGER set_signups_updated_at BEFORE UPDATE ON public.signups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER set_cancellations_created_by BEFORE INSERT ON public.cancellations
  FOR EACH ROW EXECUTE FUNCTION public.set_created_by();
CREATE OR REPLACE TRIGGER set_cancellations_updated_at BEFORE UPDATE ON public.cancellations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE OR REPLACE TRIGGER set_holds_created_by BEFORE INSERT ON public.holds
  FOR EACH ROW EXECUTE FUNCTION public.set_created_by();
CREATE OR REPLACE TRIGGER set_holds_updated_at BEFORE UPDATE ON public.holds
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------- Indexes ----------
CREATE INDEX IF NOT EXISTS idx_cancellations_age_category ON public.cancellations (age_category);
CREATE INDEX IF NOT EXISTS idx_cancellations_created_at ON public.cancellations (created_at);
CREATE INDEX IF NOT EXISTS idx_cancellations_date ON public.cancellations (date);
CREATE INDEX IF NOT EXISTS idx_cancellations_month ON public.cancellations (month);
CREATE INDEX IF NOT EXISTS idx_cancellations_reason ON public.cancellations (reason);
CREATE INDEX IF NOT EXISTS idx_follow_up_notes_created_at ON public.follow_up_notes (created_at);
CREATE INDEX IF NOT EXISTS idx_follow_up_notes_intro_created ON public.follow_up_notes (intro_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_follow_up_notes_intro_id ON public.follow_up_notes (intro_id);
CREATE INDEX IF NOT EXISTS idx_holds_created_at ON public.holds (created_at);
CREATE INDEX IF NOT EXISTS idx_holds_month ON public.holds (month);
CREATE INDEX IF NOT EXISTS idx_intro_class_history_created_at ON public.intro_class_history (created_at);
CREATE INDEX IF NOT EXISTS idx_intro_class_history_intro_created ON public.intro_class_history (intro_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_intro_class_history_intro_id ON public.intro_class_history (intro_id);
CREATE INDEX IF NOT EXISTS idx_intro_class_history_month ON public.intro_class_history (month);
CREATE INDEX IF NOT EXISTS idx_intros_active_unsigned ON public.intros (status, attended, signed_up) WHERE (status = 'Active'::public.intro_status);
CREATE INDEX IF NOT EXISTS idx_intros_attended ON public.intros (attended);
CREATE INDEX IF NOT EXISTS idx_intros_attended_signed_up ON public.intros (attended, signed_up);
CREATE INDEX IF NOT EXISTS idx_intros_class ON public.intros (class);
CREATE INDEX IF NOT EXISTS idx_intros_created_at ON public.intros (created_at);
CREATE INDEX IF NOT EXISTS idx_intros_month ON public.intros (month);
CREATE INDEX IF NOT EXISTS idx_intros_month_staff ON public.intros (month, staff);
CREATE INDEX IF NOT EXISTS idx_intros_signed_up ON public.intros (signed_up);
CREATE INDEX IF NOT EXISTS idx_intros_staff ON public.intros (staff);
CREATE INDEX IF NOT EXISTS idx_intros_status ON public.intros (status);
CREATE INDEX IF NOT EXISTS idx_signups_created_at ON public.signups (created_at);
CREATE INDEX IF NOT EXISTS idx_signups_membership ON public.signups (membership);
CREATE INDEX IF NOT EXISTS idx_signups_membership_date ON public.signups (membership_date);
CREATE INDEX IF NOT EXISTS idx_signups_month ON public.signups (month);
CREATE INDEX IF NOT EXISTS idx_signups_package ON public.signups (signup_package);

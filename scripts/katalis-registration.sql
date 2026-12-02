BEGIN;
SET LOCAL lock_timeout = '5s';

-- Payload fields on the live catalog and its draft/version history. Existing
-- rows remain unchanged (NULL settings mean closed, including legacy rows).
ALTER TABLE public.katalis_lomba
  ADD COLUMN application_deadline varchar,
  ADD COLUMN application_reviewer_id integer REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public._katalis_lomba_v
  ADD COLUMN version_application_deadline varchar,
  ADD COLUMN version_application_reviewer_id integer REFERENCES public.users(id) ON DELETE SET NULL;
CREATE INDEX katalis_lomba_application_reviewer_idx ON public.katalis_lomba(application_reviewer_id);
CREATE INDEX _katalis_lomba_v_application_reviewer_idx ON public._katalis_lomba_v(version_application_reviewer_id);

-- Serialize stage-array writes (including stage-only Payload updates) with
-- the registration transaction's parent row lock, without locking other contests.
CREATE FUNCTION katalis_private.lock_registration_contest_for_stage()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM id FROM public.katalis_lomba WHERE id = NEW._parent_id FOR NO KEY UPDATE;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM id FROM public.katalis_lomba WHERE id = OLD._parent_id FOR NO KEY UPDATE;
  ELSE
    PERFORM id FROM public.katalis_lomba WHERE id IN (OLD._parent_id, NEW._parent_id) ORDER BY id FOR NO KEY UPDATE;
  END IF;
  RETURN NULL; -- AFTER trigger; the modified row is already written.
END $$;
REVOKE ALL ON FUNCTION katalis_private.lock_registration_contest_for_stage() FROM PUBLIC;
CREATE TRIGGER katalis_registration_stage_write
AFTER INSERT OR UPDATE OR DELETE ON public.katalis_lomba_attendance_stages
FOR EACH ROW EXECUTE FUNCTION katalis_private.lock_registration_contest_for_stage();

-- Never register this table in Payload or expose the schema to the Data API.
CREATE TABLE katalis_private.registration_receipt (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES katalis_private.student(id) ON DELETE CASCADE,
  contest_id integer NOT NULL REFERENCES public.katalis_lomba(id) ON DELETE RESTRICT,
  full_name text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 120),
  class_group text NOT NULL CHECK (class_group ~ '^(X-[A-G]|XI-[A-F]|XII-[A-G]|XIII-[A-E])[12]$'),
  result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  schedule_revision text CHECK (char_length(schedule_revision) BETWEEN 1 AND 120),
  contest_revision timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (student_id, contest_id)
);
CREATE INDEX katalis_registration_receipt_review_idx ON katalis_private.registration_receipt(contest_id, received_at DESC, id DESC);
ALTER TABLE katalis_private.registration_receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON katalis_private.registration_receipt FROM PUBLIC;
-- Supabase may have configured default grants to individual Data API roles.
DO $$
DECLARE role_name text;
BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
    EXECUTE format('REVOKE ALL ON katalis_private.registration_receipt FROM %I', role_name);
  END LOOP;
END $$;
COMMIT;

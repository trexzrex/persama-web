BEGIN;

DO $$ BEGIN
  IF current_database() <> 'katalis_application_test'
      OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
      OR inet_server_port() IS DISTINCT FROM 55431 THEN
    RAISE EXCEPTION 'Wrong database for the local KATALIS application fixture';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS katalis_private.application_fixture (
  contest_slug text PRIMARY KEY CHECK (contest_slug = 'uji-pengajuan-sekolah'),
  internal_deadline date NOT NULL,
  reviewer_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS katalis_private.application_receipt (
  student_id uuid NOT NULL REFERENCES katalis_private.student(id) ON DELETE CASCADE,
  contest_slug text NOT NULL CHECK (contest_slug = 'uji-pengajuan-sekolah'),
  class_group text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('conflict', 'unknown', 'clear')),
  stages jsonb NOT NULL CHECK (jsonb_typeof(stages) = 'array'),
  contest_revision timestamptz NOT NULL,
  schedule_revision text NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (student_id, contest_slug)
);

-- Upgrade the first synthetic revision without clearing any receipts.
ALTER TABLE katalis_private.application_receipt DROP CONSTRAINT IF EXISTS application_receipt_class_group_check;
UPDATE katalis_private.application_receipt
SET class_group = CASE class_group WHEN 'X-A1' THEN 'uji-a' WHEN 'X-A2' THEN 'uji-b' WHEN 'X-F1' THEN 'uji-c' END
WHERE class_group IN ('X-A1', 'X-A2', 'X-F1');
ALTER TABLE katalis_private.application_receipt ADD CONSTRAINT application_receipt_class_group_check
  CHECK (class_group IN ('uji-a', 'uji-b', 'uji-c'));

ALTER TABLE katalis_private.application_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE katalis_private.application_receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA katalis_private FROM PUBLIC;

COMMIT;

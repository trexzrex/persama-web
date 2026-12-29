BEGIN;

CREATE SCHEMA IF NOT EXISTS katalis_private;
REVOKE ALL ON SCHEMA katalis_private FROM PUBLIC;

CREATE TABLE IF NOT EXISTS katalis_private.student (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nis_digest text NOT NULL UNIQUE CHECK (nis_digest ~ '^[0-9a-f]{64}$'),
  password_hash text,
  enabled boolean NOT NULL DEFAULT true
);

-- Roster name shown back to the signed-in student. Older databases gain the
-- column by running this script again; it never stores the raw NIS.
ALTER TABLE katalis_private.student ADD COLUMN IF NOT EXISTS official_name text;
ALTER TABLE katalis_private.student ADD COLUMN IF NOT EXISTS school_class text CHECK (school_class ~ '^XI{0,3} [A-G]$');
ALTER TABLE katalis_private.student ADD COLUMN IF NOT EXISTS nis_encrypted text;

CREATE TABLE IF NOT EXISTS katalis_private.session (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  student_id uuid NOT NULL REFERENCES katalis_private.student(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '8 hours'
);

CREATE TABLE IF NOT EXISTS katalis_private.throttle (
  bucket text NOT NULL,
  time_window bigint NOT NULL,
  attempts integer NOT NULL,
  PRIMARY KEY (bucket, time_window)
);

ALTER TABLE katalis_private.student ENABLE ROW LEVEL SECURITY;
ALTER TABLE katalis_private.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE katalis_private.throttle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA katalis_private FROM PUBLIC;

COMMIT;

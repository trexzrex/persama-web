BEGIN;

CREATE SCHEMA IF NOT EXISTS katalis_private;
REVOKE ALL ON SCHEMA katalis_private FROM PUBLIC;

CREATE TABLE IF NOT EXISTS katalis_private.student (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nis_digest text NOT NULL UNIQUE CHECK (nis_digest ~ '^[0-9a-f]{64}$'),
  password_hash text,
  enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS katalis_private.approval (
  reference text PRIMARY KEY CHECK (reference ~ '^[0-9a-f]{16}$'),
  student_id uuid NOT NULL REFERENCES katalis_private.student(id) ON DELETE CASCADE,
  approved_by text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
  UNIQUE (student_id)
);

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
ALTER TABLE katalis_private.approval ENABLE ROW LEVEL SECURITY;
ALTER TABLE katalis_private.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE katalis_private.throttle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA katalis_private FROM PUBLIC;

COMMIT;

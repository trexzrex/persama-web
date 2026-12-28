CREATE TABLE katalis_private.calendar (
  id smallint PRIMARY KEY CHECK (id = 1),
  revision integer NOT NULL DEFAULT 1,
  version integer NOT NULL DEFAULT 1,
  draft jsonb NOT NULL,
  published jsonb NOT NULL,
  originals jsonb NOT NULL,
  fingerprints jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE katalis_private.calendar ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON katalis_private.calendar FROM PUBLIC;

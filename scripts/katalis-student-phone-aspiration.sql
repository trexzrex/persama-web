BEGIN;
SET LOCAL lock_timeout = '5s';

-- Optional contact number for a student. Ciphertext only.
ALTER TABLE katalis_private.student ADD COLUMN IF NOT EXISTS phone_encrypted text;

-- One-way messages from signed-in students. Anonymous rows never keep a name.
CREATE TABLE IF NOT EXISTS katalis_private.aspiration (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid REFERENCES katalis_private.student(id) ON DELETE SET NULL,
  identity text NOT NULL CHECK (identity IN ('anonymous', 'named')),
  official_name text,
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aspiration_received_idx ON katalis_private.aspiration (received_at DESC, id DESC);
ALTER TABLE katalis_private.aspiration ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON katalis_private.aspiration FROM PUBLIC;

COMMIT;

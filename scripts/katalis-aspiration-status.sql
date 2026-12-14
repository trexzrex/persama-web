BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE katalis_private.aspiration ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'baru'
  CHECK (status IN ('baru', 'dibaca', 'ditindak'));
CREATE INDEX IF NOT EXISTS aspiration_status_idx ON katalis_private.aspiration(status, received_at DESC, id DESC);
COMMIT;

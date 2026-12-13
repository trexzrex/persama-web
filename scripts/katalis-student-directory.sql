BEGIN;

ALTER TABLE katalis_private.student ADD COLUMN IF NOT EXISTS nis_encrypted text;

COMMIT;

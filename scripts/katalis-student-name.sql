BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE katalis_private.student
  ADD COLUMN IF NOT EXISTS official_name text CHECK (
    char_length(official_name) BETWEEN 1 AND 120 AND btrim(official_name) = official_name
    AND official_name !~ '[[:cntrl:]]'
  );

COMMIT;

BEGIN;

-- Accounts are active from the start: the NIS is the initial password and the
-- first sign-in has to replace it. Existing accounts that already replaced
-- their password keep their normal change flow.
ALTER TABLE katalis_private.student
  ADD COLUMN IF NOT EXISTS must_change boolean NOT NULL DEFAULT true;

UPDATE katalis_private.student SET must_change = false WHERE password_hash IS NOT NULL;

-- Activation by an officer is no longer part of the account flow.
DROP TABLE IF EXISTS katalis_private.approval;

COMMIT;

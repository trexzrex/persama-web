BEGIN;

-- Accounts log in directly with the NIS as the initial password. There is no
-- forced password change, so the must_change marker is no longer used.
ALTER TABLE katalis_private.student DROP COLUMN IF EXISTS must_change;

COMMIT;

BEGIN;
SET LOCAL lock_timeout = '5s';

-- A receipt with no approval timestamp is still waiting for a decision.
ALTER TABLE katalis_private.registration_receipt
  ADD COLUMN approved_at timestamptz,
  ADD COLUMN approved_by integer REFERENCES public.users(id) ON DELETE SET NULL;

COMMIT;

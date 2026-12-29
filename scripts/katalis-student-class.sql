ALTER TABLE katalis_private.student ADD COLUMN IF NOT EXISTS school_class text
  CHECK (school_class ~ '^XI{0,3} [A-G]$');

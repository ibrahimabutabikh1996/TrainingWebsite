-- Courses and diet plans can be pinned to the top of their library.
--
-- `pinned_at` is empty for a card that is not pinned. Pinning writes nothing
-- else, so it does not move a card's "last edited" time. A general template or
-- a trainee's diet is pinned as one card: every row of it carries the mark.
--
-- Run this BEFORE deploying the code that reads `pinned_at`: both libraries
-- ask for it, and so does every save of a course or a diet plan.
--
-- Re-running it is harmless, and no existing data changes.
--
-- Rollback (only after the code that reads it is gone):
--   ALTER TABLE public.courses DROP COLUMN IF EXISTS pinned_at;
--   ALTER TABLE public.diet_plans DROP COLUMN IF EXISTS pinned_at;

BEGIN;

ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
ALTER TABLE public.diet_plans ADD COLUMN IF NOT EXISTS pinned_at timestamptz;

COMMIT;

-- Courses get an "edited at" column, so the course library can list the one
-- the coach last saved first.
--
-- Existing courses take their creation time, so the library's order does not
-- change until a course is saved again. The builder's save writes the column;
-- nothing else does (see the comment on `updated_at` in schema.prisma).
--
-- Run this BEFORE deploying the code that reads `updated_at`: the course
-- library asks for it.
--
-- Re-running it is harmless.
--
-- Rollback (only after the code that reads it is gone):
--   ALTER TABLE public.courses DROP COLUMN IF EXISTS updated_at;

BEGIN;

ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS updated_at timestamptz;

UPDATE public.courses
SET updated_at = created_at
WHERE updated_at IS NULL;

ALTER TABLE public.courses ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.courses ALTER COLUMN updated_at SET NOT NULL;

COMMIT;

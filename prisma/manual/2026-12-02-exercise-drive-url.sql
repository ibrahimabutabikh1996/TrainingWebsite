-- Exercise videos play from R2 (exercises.video_url); Google Drive is kept only
-- as the link printed in the PDF. This column holds that Drive link.
--
-- The data move that followed (Drive links -> drive_url, R2 links -> video_url,
-- and the same swap inside courses.days_data and training_cycles.plan_data) was
-- run once by script on 2026-12-02, with a JSON backup of every old value.

ALTER TABLE public.exercises ADD COLUMN IF NOT EXISTS drive_url text;

-- Sessions ended by signing out: one row per session token that pressed
-- "تسجيل الخروج". See `sessionRefusal` in src/lib/authGuard.ts.
--
-- A session is a signed token, not a row, so clearing the cookie used to be all
-- that signing out did: a copy of the cookie taken earlier stayed good for its
-- whole life. Its id is written here instead, and a token whose id is here is
-- refused.
--
-- `id` is the random id inside the token, not a credential. A row is useless
-- once `expires_at` has passed, since the token is refused for its age anyway;
-- the logout route clears those as it goes.
--
-- Run this BEFORE deploying the code that reads it: the guards query this
-- table on every signed-in request.
--
-- Additive only: one new table. Re-running it is harmless.
--
-- Rollback (only after the code that reads it is gone):
--   DROP TABLE IF EXISTS public.revoked_sessions;

CREATE TABLE IF NOT EXISTS public.revoked_sessions (
  id          uuid        PRIMARY KEY,
  account_id  uuid        NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_revoked_sessions_account
  ON public.revoked_sessions (account_id);
CREATE INDEX IF NOT EXISTS idx_revoked_sessions_expires
  ON public.revoked_sessions (expires_at);

-- Row level security with no policies keeps the anon key out, like every other
-- table here.
ALTER TABLE public.revoked_sessions ENABLE ROW LEVEL SECURITY;

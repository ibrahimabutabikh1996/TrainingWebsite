-- Claude connections: one row per Claude account the coach has linked to the
-- site from /connect-claude. See src/lib/mcp/oauth.ts.
--
-- Nothing here is usable as a credential. Every token is stored as a SHA-256
-- hash, so reading this table does not let anyone connect.
--
-- Deleting a row disconnects that Claude at once; the "إلغاء الربط" button does
-- exactly that. Changing the account's password disconnects it too.
--
-- Until this file is run the site works as before and only connecting Claude
-- is refused.
--
-- Additive only: one new table. Re-running it is harmless.
--
-- Rollback:  DROP TABLE IF EXISTS public.mcp_connections;

CREATE TABLE IF NOT EXISTS public.mcp_connections (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id            uuid        NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  -- The one-time code handed to Claude on approval; cleared when it is used.
  code_hash             text        UNIQUE,
  code_challenge        text,
  redirect_uri          text,
  code_expires_at       timestamptz,
  access_hash           text        UNIQUE,
  access_expires_at     timestamptz,
  refresh_hash          text        UNIQUE,
  -- The refresh token before this one, honoured for a minute so that two
  -- refreshes sent at once do not disconnect Claude.
  previous_refresh_hash text,
  refreshed_at          timestamptz,
  last_used_at          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mcp_connections_account
  ON public.mcp_connections (account_id);
CREATE INDEX IF NOT EXISTS idx_mcp_connections_previous_refresh
  ON public.mcp_connections (previous_refresh_hash);

-- Row level security with no policies keeps the anon key out, like every other
-- table here.
ALTER TABLE public.mcp_connections ENABLE ROW LEVEL SECURITY;

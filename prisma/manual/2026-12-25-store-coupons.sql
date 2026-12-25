-- Discount coupons for the store.
--
-- One code for everybody, once per customer. A customer is their phone number,
-- as in store_customers, and every number that used a code is kept in
-- store_coupon_uses. The UNIQUE there is what makes "once" true: two orders
-- sent at the same moment cannot both take it.
--
-- Run this BEFORE deploying the code that reads `discount`: every query on
-- store_orders asks for it.
--
-- Re-running it is harmless.
--
-- Rollback (only after the code that reads them is gone):
--   ALTER TABLE public.store_orders DROP COLUMN IF EXISTS discount, DROP COLUMN IF EXISTS coupon_code;
--   DROP TABLE IF EXISTS public.store_coupon_uses;
--   DROP TABLE IF EXISTS public.store_coupons;

BEGIN;

CREATE TABLE IF NOT EXISTS public.store_coupons (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text        NOT NULL UNIQUE,
  kind       text        NOT NULL CHECK (kind IN ('percent', 'fixed')),
  value      integer     NOT NULL CHECK (value > 0 AND (kind <> 'percent' OR value <= 100)),
  is_active  boolean     NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.store_coupon_uses (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id       uuid        NOT NULL REFERENCES public.store_coupons (id) ON DELETE CASCADE,
  phone           text        NOT NULL,
  order_reference text        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_coupon_uses_coupon_id_phone_key UNIQUE (coupon_id, phone)
);

ALTER TABLE public.store_orders ADD COLUMN IF NOT EXISTS discount    integer NOT NULL DEFAULT 0;
ALTER TABLE public.store_orders ADD COLUMN IF NOT EXISTS coupon_code text;

-- Server-only, like the rest of the store.
ALTER TABLE public.store_coupons     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_coupon_uses ENABLE ROW LEVEL SECURITY;

COMMIT;

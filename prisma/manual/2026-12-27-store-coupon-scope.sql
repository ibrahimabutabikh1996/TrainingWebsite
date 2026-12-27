-- What a coupon comes off: the order's total, or each product.
--
-- 'order' takes it once from the products' total. 'item' takes it from every
-- piece in the cart: a percentage of its price, or a fixed amount up to it.
-- The coupons already there stay on the total, which is how they worked.
--
-- Run this AFTER 2026-12-25-store-coupons.sql and BEFORE deploying the code
-- that reads `applies_to`: every query on store_coupons asks for it.
--
-- Re-running it is harmless.
--
-- Rollback (only after the code that reads it is gone):
--   ALTER TABLE public.store_coupons DROP COLUMN IF EXISTS applies_to;

BEGIN;

ALTER TABLE public.store_coupons
  ADD COLUMN IF NOT EXISTS applies_to text NOT NULL DEFAULT 'order' CHECK (applies_to IN ('order', 'item'));

COMMIT;

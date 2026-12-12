-- Orders have two statuses now: delivered and cancelled.
--
-- An order is a sale the moment it arrives, so it is written as delivered.
-- "New" is no longer a status but a notice: `seen_at` stays empty until the
-- coach opens the order (or changes its status) in the panel.
--
-- The orders already recorded become delivered and are marked seen, so the
-- panel does not light up with every old order. Their stock is left as it
-- was: the counts already reflect the owner's own stock-taking. The one old
-- order owed points, ST-8AWYM4, gets them on the customer's balance and in the
-- points log; it is marked awarded, so a re-run does not add them twice.
--
-- Run this BEFORE deploying the code that reads `seen_at`: every query on
-- store_orders asks for it.
--
-- Re-running it is harmless.
--
-- Rollback of the column (only after the code that reads it is gone):
--   ALTER TABLE public.store_orders DROP COLUMN IF EXISTS seen_at;
--   ALTER TABLE public.store_orders ALTER COLUMN status SET DEFAULT 'new';

BEGIN;

ALTER TABLE public.store_orders ADD COLUMN IF NOT EXISTS seen_at timestamptz;
ALTER TABLE public.store_orders ALTER COLUMN status SET DEFAULT 'delivered';

UPDATE public.store_orders
SET status = 'delivered', seen_at = COALESCE(seen_at, now()), updated_at = now()
WHERE status IN ('new', 'confirmed');

UPDATE public.store_orders
SET seen_at = now()
WHERE seen_at IS NULL;

WITH target AS (
  SELECT id, customer_id, points_earned, reference
  FROM public.store_orders
  WHERE reference = 'ST-8AWYM4'
    AND NOT points_awarded
    AND points_earned > 0
    AND customer_id IS NOT NULL
),
bumped AS (
  UPDATE public.store_customers c
  SET points = c.points + t.points_earned, updated_at = now()
  FROM target t
  WHERE c.id = t.customer_id
  RETURNING c.id AS customer_id, c.points AS balance_after, t.points_earned, t.reference, t.id AS order_id
),
logged AS (
  INSERT INTO public.store_points_log (customer_id, "change", balance_after, reason, order_reference)
  SELECT customer_id, points_earned, balance_after, 'order', reference
  FROM bumped
  RETURNING 1
)
UPDATE public.store_orders o
SET points_awarded = true, updated_at = now()
FROM bumped b
WHERE o.id = b.order_id;

COMMIT;

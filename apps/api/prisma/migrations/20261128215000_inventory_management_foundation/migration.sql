-- Phase 2.8 adds low-stock thresholds and immutable on-hand snapshots.
ALTER TABLE "inventory_balances"
ADD COLUMN "low_stock_threshold" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "inventory_balances"
ADD CONSTRAINT "inventory_balances_low_stock_threshold_check"
CHECK ("low_stock_threshold" >= 0);

ALTER TABLE "inventory_movements"
ADD COLUMN "on_hand_before" INTEGER,
ADD COLUMN "on_hand_after" INTEGER;

ALTER TABLE "inventory_movements"
ADD CONSTRAINT "inventory_movements_on_hand_snapshot_check"
CHECK (
  ("on_hand_before" IS NULL AND "on_hand_after" IS NULL)
  OR (
    "on_hand_before" IS NOT NULL
    AND "on_hand_before" >= 0
    AND "on_hand_after" IS NOT NULL
    AND "on_hand_after" >= 0
  )
);

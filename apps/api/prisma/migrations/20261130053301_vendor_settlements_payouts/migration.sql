CREATE TYPE "vendor_ledger_entry_type" AS ENUM (
  'SALE_EARNINGS',
  'MARKETPLACE_COMMISSION',
  'REFUND_ADJUSTMENT',
  'SETTLEMENT',
  'ADJUSTMENT'
);

CREATE TYPE "vendor_ledger_direction" AS ENUM (
  'CREDIT',
  'DEBIT'
);

CREATE TYPE "settlement_status" AS ENUM (
  'PENDING_REVIEW',
  'APPROVED',
  'PROCESSING',
  'COMPLETED',
  'REJECTED',
  'CANCELLED'
);

CREATE TYPE "payout_status" AS ENUM (
  'PENDING_APPROVAL',
  'APPROVED',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'CANCELLED'
);

CREATE TYPE "payout_destination_status" AS ENUM (
  'PENDING_VERIFICATION',
  'VERIFIED',
  'REJECTED',
  'DISABLED'
);

ALTER TABLE "order_items"
  ADD COLUMN "commission_basis_kobo" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "commission_bps" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "commission_kobo" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "vendor_payable_kobo" BIGINT NOT NULL DEFAULT 0;

CREATE TABLE "commission_policies" (
  "id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "default_bps" INTEGER NOT NULL,
  "active_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "active_to" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "commission_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commission_policies_default_bps_check" CHECK ("default_bps" >= 0 AND "default_bps" <= 10000)
);

CREATE INDEX "commission_policies_active_idx"
  ON "commission_policies"("active_from", "active_to");

CREATE TABLE "vendor_commission_overrides" (
  "id" UUID NOT NULL,
  "policy_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "store_id" UUID,
  "bps" INTEGER NOT NULL,
  "active_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "active_to" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "vendor_commission_overrides_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "vendor_commission_overrides_bps_check" CHECK ("bps" >= 0 AND "bps" <= 10000)
);

CREATE INDEX "vendor_commission_overrides_active_idx"
  ON "vendor_commission_overrides"("vendor_id", "store_id", "active_from", "active_to");

ALTER TABLE "vendor_commission_overrides"
  ADD CONSTRAINT "vendor_commission_overrides_policy_id_fkey"
  FOREIGN KEY ("policy_id") REFERENCES "commission_policies"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_commission_overrides_vendor_id_fkey"
  FOREIGN KEY ("vendor_id") REFERENCES "vendor_profiles"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_commission_overrides_store_id_fkey"
  FOREIGN KEY ("store_id") REFERENCES "stores"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "vendor_ledger_entries" (
  "id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "order_id" UUID,
  "suborder_id" UUID,
  "order_item_id" UUID,
  "payment_attempt_id" UUID,
  "refund_id" UUID,
  "settlement_id" UUID,
  "entry_type" "vendor_ledger_entry_type" NOT NULL,
  "financial_event" VARCHAR(128) NOT NULL,
  "amount_kobo" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'NGN',
  "direction" "vendor_ledger_direction" NOT NULL,
  "source_reference" VARCHAR(128) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "metadata" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "vendor_ledger_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "vendor_ledger_entries_amount_check" CHECK ("amount_kobo" > 0),
  CONSTRAINT "vendor_ledger_entries_currency_check" CHECK ("currency" = 'NGN')
);

CREATE UNIQUE INDEX "vendor_ledger_entries_idempotency_key_key"
  ON "vendor_ledger_entries"("idempotency_key");
CREATE INDEX "vendor_ledger_store_created_idx"
  ON "vendor_ledger_entries"("store_id", "created_at");
CREATE INDEX "vendor_ledger_vendor_created_idx"
  ON "vendor_ledger_entries"("vendor_id", "created_at");
CREATE INDEX "vendor_ledger_order_suborder_idx"
  ON "vendor_ledger_entries"("order_id", "suborder_id");

ALTER TABLE "vendor_ledger_entries"
  ADD CONSTRAINT "vendor_ledger_entries_vendor_id_fkey"
  FOREIGN KEY ("vendor_id") REFERENCES "vendor_profiles"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_ledger_entries_store_id_fkey"
  FOREIGN KEY ("store_id") REFERENCES "stores"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_ledger_entries_order_id_fkey"
  FOREIGN KEY ("order_id") REFERENCES "marketplace_orders"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_ledger_entries_suborder_id_fkey"
  FOREIGN KEY ("suborder_id") REFERENCES "vendor_suborders"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_ledger_entries_order_item_id_fkey"
  FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_ledger_entries_payment_attempt_id_fkey"
  FOREIGN KEY ("payment_attempt_id") REFERENCES "payment_attempts"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_ledger_entries_refund_id_fkey"
  FOREIGN KEY ("refund_id") REFERENCES "refunds"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "vendor_payout_destinations" (
  "id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "bank_code" VARCHAR(32) NOT NULL,
  "bank_name" VARCHAR(160) NOT NULL,
  "account_number_masked" VARCHAR(16) NOT NULL,
  "account_number_ciphertext" TEXT NOT NULL,
  "account_name" VARCHAR(255) NOT NULL,
  "status" "payout_destination_status" NOT NULL DEFAULT 'PENDING_VERIFICATION',
  "verification_reference" VARCHAR(128),
  "verified_at" TIMESTAMPTZ(6),
  "disabled_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "vendor_payout_destinations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vendor_payout_destinations_store_status_idx"
  ON "vendor_payout_destinations"("store_id", "status", "created_at");

ALTER TABLE "vendor_payout_destinations"
  ADD CONSTRAINT "vendor_payout_destinations_store_id_fkey"
  FOREIGN KEY ("store_id") REFERENCES "stores"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "vendor_settlements" (
  "id" UUID NOT NULL,
  "settlement_number" VARCHAR(32) NOT NULL,
  "store_id" UUID NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'NGN',
  "amount_kobo" BIGINT NOT NULL,
  "status" "settlement_status" NOT NULL DEFAULT 'PENDING_REVIEW',
  "idempotency_key" VARCHAR(128) NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "approved_by_user_id" UUID,
  "rejected_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "approved_at" TIMESTAMPTZ(6),
  "rejected_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "processed_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  CONSTRAINT "vendor_settlements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "vendor_settlements_amount_check" CHECK ("amount_kobo" >= 0),
  CONSTRAINT "vendor_settlements_currency_check" CHECK ("currency" = 'NGN')
);

CREATE UNIQUE INDEX "vendor_settlements_number_key"
  ON "vendor_settlements"("settlement_number");
CREATE UNIQUE INDEX "vendor_settlements_idempotency_key_key"
  ON "vendor_settlements"("idempotency_key");
CREATE INDEX "vendor_settlements_store_status_created_idx"
  ON "vendor_settlements"("store_id", "status", "created_at");

ALTER TABLE "vendor_settlements"
  ADD CONSTRAINT "vendor_settlements_store_id_fkey"
  FOREIGN KEY ("store_id") REFERENCES "stores"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_settlements_created_by_user_id_fkey"
  FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_settlements_approved_by_user_id_fkey"
  FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_settlements_rejected_by_user_id_fkey"
  FOREIGN KEY ("rejected_by_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "vendor_settlement_entries" (
  "settlement_id" UUID NOT NULL,
  "ledger_entry_id" UUID NOT NULL,
  "amount_kobo" BIGINT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "vendor_settlement_entries_pkey" PRIMARY KEY ("settlement_id", "ledger_entry_id")
);

CREATE UNIQUE INDEX "vendor_settlement_entries_ledger_unique"
  ON "vendor_settlement_entries"("ledger_entry_id");

ALTER TABLE "vendor_settlement_entries"
  ADD CONSTRAINT "vendor_settlement_entries_settlement_id_fkey"
  FOREIGN KEY ("settlement_id") REFERENCES "vendor_settlements"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_settlement_entries_ledger_entry_id_fkey"
  FOREIGN KEY ("ledger_entry_id") REFERENCES "vendor_ledger_entries"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vendor_ledger_entries"
  ADD CONSTRAINT "vendor_ledger_entries_settlement_id_fkey"
  FOREIGN KEY ("settlement_id") REFERENCES "vendor_settlements"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "vendor_payouts" (
  "id" UUID NOT NULL,
  "payout_number" VARCHAR(32) NOT NULL,
  "settlement_id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "destination_id" UUID NOT NULL,
  "amount_kobo" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'NGN',
  "status" "payout_status" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "provider" VARCHAR(32) NOT NULL DEFAULT 'MOCK',
  "provider_reference" VARCHAR(128),
  "idempotency_key" VARCHAR(128) NOT NULL,
  "failure_reason" VARCHAR(2000),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "approved_at" TIMESTAMPTZ(6),
  "processing_started_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "failed_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "vendor_payouts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "vendor_payouts_amount_check" CHECK ("amount_kobo" > 0),
  CONSTRAINT "vendor_payouts_currency_check" CHECK ("currency" = 'NGN')
);

CREATE UNIQUE INDEX "vendor_payouts_number_key"
  ON "vendor_payouts"("payout_number");
CREATE UNIQUE INDEX "vendor_payouts_settlement_key"
  ON "vendor_payouts"("settlement_id");
CREATE UNIQUE INDEX "vendor_payouts_provider_reference_key"
  ON "vendor_payouts"("provider_reference");
CREATE UNIQUE INDEX "vendor_payouts_idempotency_key_key"
  ON "vendor_payouts"("idempotency_key");
CREATE INDEX "vendor_payouts_store_status_created_idx"
  ON "vendor_payouts"("store_id", "status", "created_at");

ALTER TABLE "vendor_payouts"
  ADD CONSTRAINT "vendor_payouts_settlement_id_fkey"
  FOREIGN KEY ("settlement_id") REFERENCES "vendor_settlements"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_payouts_store_id_fkey"
  FOREIGN KEY ("store_id") REFERENCES "stores"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "vendor_payouts_destination_id_fkey"
  FOREIGN KEY ("destination_id") REFERENCES "vendor_payout_destinations"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "code", "description", "is_system", "created_at", "updated_at")
VALUES
  ('10000000-0000-4000-8000-000000000013', 'SETTLEMENT_VIEW', 'View vendor settlements and payout records', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000014', 'SETTLEMENT_MANAGE', 'Create, approve, reject and process vendor settlements', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000015', 'PAYOUT_MANAGE', 'Manage mock vendor payout initiation and reconciliation', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE SET
  "description" = EXCLUDED."description",
  "is_system" = EXCLUDED."is_system",
  "updated_at" = CURRENT_TIMESTAMP;

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" IN ('SUPER_ADMIN', 'ADMIN')
  AND p."code" IN ('SETTLEMENT_VIEW', 'SETTLEMENT_MANAGE', 'PAYOUT_MANAGE')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

INSERT INTO "commission_policies" ("id", "name", "default_bps", "active_from", "active_to", "created_at", "updated_at")
VALUES (
  '10000000-0000-4000-8000-000000000100',
  'Provisioning default commission policy',
  500,
  CURRENT_TIMESTAMP,
  NULL,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

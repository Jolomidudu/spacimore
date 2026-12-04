CREATE TYPE "refund_status" AS ENUM (
  'REQUESTED',
  'UNDER_REVIEW',
  'APPROVED',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'REJECTED',
  'CANCELLED'
);

CREATE TYPE "refund_event_type" AS ENUM (
  'REQUESTED',
  'REVIEW_STARTED',
  'APPROVED',
  'REJECTED',
  'PROCESSING_STARTED',
  'PROVIDER_CONFIRMED',
  'PROVIDER_FAILED',
  'COMPLETED',
  'CANCELLED'
);

CREATE TYPE "reconciliation_run_status" AS ENUM (
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'CANCELLED'
);

CREATE TYPE "reconciliation_source" AS ENUM (
  'MANUAL',
  'SCHEDULED',
  'PAYMENT_WEBHOOK',
  'PAYMENT_VERIFICATION'
);

CREATE TABLE "reconciliation_runs" (
  "id" UUID NOT NULL,
  "run_number" VARCHAR(32) NOT NULL,
  "initiated_by_user_id" UUID,
  "status" "reconciliation_run_status" NOT NULL DEFAULT 'RUNNING',
  "source" "reconciliation_source" NOT NULL,
  "records_examined" INTEGER NOT NULL DEFAULT 0,
  "matched_records" INTEGER NOT NULL DEFAULT 0,
  "unmatched_records" INTEGER NOT NULL DEFAULT 0,
  "discrepancies_found" INTEGER NOT NULL DEFAULT 0,
  "amount_difference_kobo" BIGINT NOT NULL DEFAULT 0,
  "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMPTZ(6),
  "failure_reason" VARCHAR(2000),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "reconciliation_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reconciliation_runs_run_number_key" ON "reconciliation_runs"("run_number");
CREATE INDEX "reconciliation_runs_status_started_idx" ON "reconciliation_runs"("status", "started_at");
CREATE INDEX "reconciliation_runs_source_started_idx" ON "reconciliation_runs"("source", "started_at");

ALTER TABLE "reconciliation_runs"
  ADD CONSTRAINT "reconciliation_runs_initiated_by_user_id_fkey"
  FOREIGN KEY ("initiated_by_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_discrepancies"
  ADD COLUMN "reconciliation_run_id" UUID,
  ADD COLUMN "resolution_notes" VARCHAR(2000),
  ADD COLUMN "resolved_by_user_id" UUID;

ALTER TABLE "payment_discrepancies"
  ADD CONSTRAINT "payment_discrepancies_reconciliation_run_id_fkey"
  FOREIGN KEY ("reconciliation_run_id") REFERENCES "reconciliation_runs"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "payment_discrepancies_resolved_by_user_id_fkey"
  FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "payment_discrepancies_run_status_idx"
  ON "payment_discrepancies"("reconciliation_run_id", "status");

CREATE TABLE "refunds" (
  "id" UUID NOT NULL,
  "refund_number" VARCHAR(32) NOT NULL,
  "payment_attempt_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "suborder_id" UUID,
  "order_item_id" UUID,
  "amount_kobo" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'NGN',
  "reason_code" VARCHAR(128) NOT NULL,
  "reason" VARCHAR(2000) NOT NULL,
  "status" "refund_status" NOT NULL DEFAULT 'REQUESTED',
  "internal_reference" VARCHAR(128) NOT NULL,
  "provider_reference" VARCHAR(128),
  "idempotency_key_hash" CHAR(64) NOT NULL,
  "provider_transaction_id" VARCHAR(128),
  "provider_metadata" JSONB,
  "initiator_user_id" UUID NOT NULL,
  "reviewer_user_id" UUID,
  "approver_user_id" UUID,
  "processor_user_id" UUID,
  "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewed_at" TIMESTAMPTZ(6),
  "approved_at" TIMESTAMPTZ(6),
  "processing_started_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "failed_at" TIMESTAMPTZ(6),
  "rejected_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "failure_reason" VARCHAR(2000),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "refunds_refund_number_key" ON "refunds"("refund_number");
CREATE UNIQUE INDEX "refunds_internal_reference_key" ON "refunds"("internal_reference");
CREATE UNIQUE INDEX "refunds_provider_reference_key" ON "refunds"("provider_reference");
CREATE UNIQUE INDEX "refunds_idempotency_key_hash_key" ON "refunds"("idempotency_key_hash");
CREATE INDEX "refunds_order_status_requested_idx" ON "refunds"("order_id", "status", "requested_at");
CREATE INDEX "refunds_payment_status_idx" ON "refunds"("payment_attempt_id", "status");
CREATE INDEX "refunds_suborder_status_idx" ON "refunds"("suborder_id", "status");
CREATE INDEX "refunds_status_requested_idx" ON "refunds"("status", "requested_at");

ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_payment_attempt_id_fkey"
  FOREIGN KEY ("payment_attempt_id") REFERENCES "payment_attempts"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "refunds_order_id_fkey"
  FOREIGN KEY ("order_id") REFERENCES "marketplace_orders"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "refunds_suborder_id_fkey"
  FOREIGN KEY ("suborder_id") REFERENCES "vendor_suborders"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "refunds_order_item_id_fkey"
  FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "refunds_initiator_user_id_fkey"
  FOREIGN KEY ("initiator_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "refunds_reviewer_user_id_fkey"
  FOREIGN KEY ("reviewer_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "refunds_approver_user_id_fkey"
  FOREIGN KEY ("approver_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "refunds_processor_user_id_fkey"
  FOREIGN KEY ("processor_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "refund_events" (
  "id" UUID NOT NULL,
  "refund_id" UUID NOT NULL,
  "event_type" "refund_event_type" NOT NULL,
  "from_status" "refund_status",
  "to_status" "refund_status" NOT NULL,
  "actor_user_id" UUID,
  "actor_type" "audit_actor_type" NOT NULL,
  "provider_event_key" VARCHAR(255),
  "payload_hash" CHAR(64),
  "metadata" JSONB,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "refund_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "refund_events_refund_occurred_idx" ON "refund_events"("refund_id", "occurred_at");
CREATE INDEX "refund_events_provider_event_key_idx" ON "refund_events"("provider_event_key");

ALTER TABLE "refund_events"
  ADD CONSTRAINT "refund_events_refund_id_fkey"
  FOREIGN KEY ("refund_id") REFERENCES "refunds"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "code", "description", "is_system", "created_at", "updated_at")
VALUES
  ('10000000-0000-4000-8000-000000000007', 'FINANCE_VIEW', 'View finance refunds and reconciliation records', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000008', 'REFUND_REQUEST', 'Create refund requests', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000009', 'REFUND_REVIEW', 'Review refund requests', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000010', 'REFUND_APPROVE', 'Approve refund requests', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000011', 'REFUND_PROCESS', 'Process approved refunds', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000012', 'RECONCILIATION_MANAGE', 'Run and resolve reconciliation records', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE SET
  "description" = EXCLUDED."description",
  "is_system" = EXCLUDED."is_system",
  "updated_at" = CURRENT_TIMESTAMP;

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" IN ('SUPER_ADMIN', 'ADMIN')
  AND p."code" IN (
    'FINANCE_VIEW',
    'REFUND_REQUEST',
    'REFUND_REVIEW',
    'REFUND_APPROVE',
    'REFUND_PROCESS',
    'RECONCILIATION_MANAGE'
  )
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" = 'OPERATIONS'
  AND p."code" IN ('FINANCE_VIEW', 'REFUND_REQUEST', 'REFUND_REVIEW')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

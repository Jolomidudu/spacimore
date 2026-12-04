CREATE TYPE "payment_provider" AS ENUM ('PAYSTACK');
CREATE TYPE "payment_attempt_status" AS ENUM (
  'INITIATED',
  'PENDING',
  'SUCCESS',
  'FAILED',
  'ABANDONED',
  'EXPIRED',
  'REVERSED'
);
CREATE TYPE "payment_webhook_status" AS ENUM (
  'RECEIVED',
  'PROCESSING',
  'PROCESSED',
  'FAILED',
  'IGNORED'
);
CREATE TYPE "payment_discrepancy_status" AS ENUM (
  'OPEN',
  'RESOLVED',
  'IGNORED'
);

CREATE TABLE "payment_attempts" (
  "id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "provider" "payment_provider" NOT NULL DEFAULT 'PAYSTACK',
  "provider_reference" VARCHAR(128) NOT NULL,
  "internal_reference" VARCHAR(128) NOT NULL,
  "provider_transaction_id" VARCHAR(128),
  "amount_kobo" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'NGN',
  "status" "payment_attempt_status" NOT NULL DEFAULT 'INITIATED',
  "authorization_url" VARCHAR(2048),
  "initiated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "verified_at" TIMESTAMPTZ(6),
  "failed_at" TIMESTAMPTZ(6),
  "metadata" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_attempts_amount_check" CHECK ("amount_kobo" >= 0),
  CONSTRAINT "payment_attempts_currency_check" CHECK ("currency" = 'NGN')
);

CREATE TABLE "payment_webhook_events" (
  "id" UUID NOT NULL,
  "event_key" VARCHAR(255) NOT NULL,
  "provider" "payment_provider" NOT NULL DEFAULT 'PAYSTACK',
  "payment_attempt_id" UUID,
  "provider_reference" VARCHAR(128),
  "payload_hash" CHAR(64) NOT NULL,
  "signature_valid" BOOLEAN NOT NULL,
  "status" "payment_webhook_status" NOT NULL DEFAULT 'RECEIVED',
  "event_type" VARCHAR(128),
  "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processed_at" TIMESTAMPTZ(6),
  "error_code" VARCHAR(128),

  CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payment_discrepancies" (
  "id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "payment_attempt_id" UUID,
  "reason_code" VARCHAR(128) NOT NULL,
  "status" "payment_discrepancy_status" NOT NULL DEFAULT 'OPEN',
  "details" JSONB,
  "detected_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMPTZ(6),

  CONSTRAINT "payment_discrepancies_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_attempts_provider_reference_key" ON "payment_attempts"("provider_reference");
CREATE UNIQUE INDEX "payment_attempts_internal_reference_key" ON "payment_attempts"("internal_reference");
CREATE INDEX "payment_attempts_order_status_initiated_idx" ON "payment_attempts"("order_id", "status", "initiated_at");
CREATE INDEX "payment_attempts_customer_initiated_idx" ON "payment_attempts"("customer_id", "initiated_at");
CREATE UNIQUE INDEX "payment_webhook_events_event_key_key" ON "payment_webhook_events"("event_key");
CREATE INDEX "payment_webhook_events_reference_received_idx" ON "payment_webhook_events"("provider_reference", "received_at");
CREATE INDEX "payment_webhook_events_status_received_idx" ON "payment_webhook_events"("status", "received_at");
CREATE INDEX "payment_discrepancies_status_detected_idx" ON "payment_discrepancies"("status", "detected_at");
CREATE INDEX "payment_discrepancies_order_status_idx" ON "payment_discrepancies"("order_id", "status");

ALTER TABLE "payment_attempts"
ADD CONSTRAINT "payment_attempts_order_id_fkey"
FOREIGN KEY ("order_id") REFERENCES "marketplace_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "payment_attempts_customer_id_fkey"
FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_webhook_events"
ADD CONSTRAINT "payment_webhook_events_payment_attempt_id_fkey"
FOREIGN KEY ("payment_attempt_id") REFERENCES "payment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_discrepancies"
ADD CONSTRAINT "payment_discrepancies_order_id_fkey"
FOREIGN KEY ("order_id") REFERENCES "marketplace_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "payment_discrepancies_customer_id_fkey"
FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "payment_discrepancies_payment_attempt_id_fkey"
FOREIGN KEY ("payment_attempt_id") REFERENCES "payment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

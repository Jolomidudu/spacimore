CREATE TYPE "logistics_shipment_status" AS ENUM (
  'AWAITING_PICKUP',
  'PICKUP_SCHEDULED',
  'PICKED_UP',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'DELIVERY_FAILED',
  'RETURN_PENDING',
  'RETURNED'
);

CREATE TYPE "logistics_pickup_status" AS ENUM (
  'NOT_SCHEDULED',
  'SCHEDULED',
  'CONFIRMED',
  'FAILED'
);

CREATE TYPE "logistics_delivery_status" AS ENUM (
  'PENDING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'FAILED',
  'EXCEPTION'
);

CREATE TYPE "logistics_event_type" AS ENUM (
  'PICKUP_SCHEDULED',
  'PICKUP_RESCHEDULED',
  'PICKUP_CONFIRMED',
  'PICKUP_FAILED',
  'SHIPMENT_ASSIGNED',
  'SHIPMENT_REASSIGNED',
  'SHIPMENT_DISPATCHED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERY_ATTEMPTED',
  'DELIVERY_COMPLETED',
  'DELIVERY_FAILED',
  'EXCEPTION_REPORTED',
  'SHIPMENT_RETURNED'
);

CREATE TABLE "logistics_shipments" (
  "id" UUID NOT NULL,
  "shipment_number" VARCHAR(40) NOT NULL,
  "suborder_id" UUID NOT NULL,
  "status" "logistics_shipment_status" NOT NULL DEFAULT 'AWAITING_PICKUP',
  "pickup_status" "logistics_pickup_status" NOT NULL DEFAULT 'NOT_SCHEDULED',
  "delivery_status" "logistics_delivery_status" NOT NULL DEFAULT 'PENDING',
  "tracking_reference" VARCHAR(128),
  "logistics_provider_name" VARCHAR(160),
  "assigned_to_user_id" UUID,
  "assigned_at" TIMESTAMPTZ(6),
  "pickup_scheduled_at" TIMESTAMPTZ(6),
  "pickup_confirmed_at" TIMESTAMPTZ(6),
  "pickup_failed_at" TIMESTAMPTZ(6),
  "pickup_notes" TEXT,
  "dispatched_at" TIMESTAMPTZ(6),
  "in_transit_at" TIMESTAMPTZ(6),
  "out_for_delivery_at" TIMESTAMPTZ(6),
  "delivered_at" TIMESTAMPTZ(6),
  "delivery_failed_at" TIMESTAMPTZ(6),
  "delivery_failure_reason" VARCHAR(128),
  "exception_note" TEXT,
  "recipient_name" VARCHAR(150),
  "delivery_confirmation_ref" VARCHAR(128),
  "proof_of_delivery_object_key" VARCHAR(1024),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "logistics_shipments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "logistics_shipment_events" (
  "id" UUID NOT NULL,
  "shipment_id" UUID NOT NULL,
  "suborder_id" UUID NOT NULL,
  "event_type" "logistics_event_type" NOT NULL,
  "actor_user_id" UUID,
  "tracking_reference" VARCHAR(128),
  "notes" TEXT,
  "metadata" JSONB,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "logistics_shipment_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "logistics_shipments_shipment_number_key" ON "logistics_shipments"("shipment_number");
CREATE UNIQUE INDEX "logistics_shipments_suborder_key" ON "logistics_shipments"("suborder_id");
CREATE UNIQUE INDEX "logistics_shipments_tracking_reference_key" ON "logistics_shipments"("tracking_reference");
CREATE INDEX "logistics_shipments_status_pickup_delivery_created_idx" ON "logistics_shipments"("status", "pickup_status", "delivery_status", "created_at");
CREATE INDEX "logistics_shipments_assigned_status_created_idx" ON "logistics_shipments"("assigned_to_user_id", "status", "created_at");
CREATE INDEX "logistics_shipments_pickup_scheduled_idx" ON "logistics_shipments"("pickup_scheduled_at");
CREATE INDEX "logistics_shipment_events_shipment_occurred_idx" ON "logistics_shipment_events"("shipment_id", "occurred_at");
CREATE INDEX "logistics_shipment_events_suborder_occurred_idx" ON "logistics_shipment_events"("suborder_id", "occurred_at");

ALTER TABLE "logistics_shipments"
  ADD CONSTRAINT "logistics_shipments_suborder_id_fkey"
  FOREIGN KEY ("suborder_id") REFERENCES "vendor_suborders"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "logistics_shipments_assigned_to_user_id_fkey"
  FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "logistics_shipment_events"
  ADD CONSTRAINT "logistics_shipment_events_shipment_id_fkey"
  FOREIGN KEY ("shipment_id") REFERENCES "logistics_shipments"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "logistics_shipment_events_suborder_id_fkey"
  FOREIGN KEY ("suborder_id") REFERENCES "vendor_suborders"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "logistics_shipment_events_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "code", "description", "is_system", "created_at", "updated_at")
VALUES
  ('10000000-0000-4000-8000-000000000016', 'LOGISTICS_VIEW', 'View marketplace logistics shipments', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000007', 'LOGISTICS_MANAGE', 'Manage marketplace logistics shipments', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE SET
  "description" = EXCLUDED."description",
  "is_system" = EXCLUDED."is_system",
  "updated_at" = CURRENT_TIMESTAMP;

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" IN ('SUPER_ADMIN', 'ADMIN')
  AND p."code" IN ('LOGISTICS_VIEW', 'LOGISTICS_MANAGE')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" = 'OPERATIONS'
  AND p."code" IN ('LOGISTICS_VIEW', 'LOGISTICS_MANAGE')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

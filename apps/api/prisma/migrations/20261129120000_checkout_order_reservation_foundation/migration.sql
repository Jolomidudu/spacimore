CREATE TYPE "order_status" AS ENUM (
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'PARTIALLY_FULFILLED',
  'FULFILLED',
  'COMPLETED',
  'CANCELLED'
);

CREATE TYPE "payment_status" AS ENUM (
  'UNPAID',
  'PENDING',
  'PAID',
  'FAILED',
  'REFUNDED',
  'PARTIALLY_REFUNDED'
);

CREATE TYPE "vendor_suborder_status" AS ENUM (
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'FULFILLED',
  'CANCELLED'
);

CREATE TYPE "inventory_reservation_status" AS ENUM (
  'ACTIVE',
  'RELEASED',
  'EXPIRED',
  'CONSUMED'
);

CREATE TABLE "marketplace_orders" (
  "id" UUID NOT NULL,
  "order_number" VARCHAR(32) NOT NULL,
  "customer_id" UUID NOT NULL,
  "status" "order_status" NOT NULL DEFAULT 'PENDING_PAYMENT',
  "payment_status" "payment_status" NOT NULL DEFAULT 'UNPAID',
  "currency" CHAR(3) NOT NULL DEFAULT 'NGN',
  "subtotal_kobo" BIGINT NOT NULL,
  "delivery_fee_kobo" BIGINT NOT NULL DEFAULT 0,
  "total_payable_kobo" BIGINT NOT NULL,
  "address_recipient_name" VARCHAR(150) NOT NULL,
  "address_recipient_phone" VARCHAR(16) NOT NULL,
  "address_label" "address_label" NOT NULL,
  "address_custom_label" VARCHAR(80),
  "address_state" VARCHAR(100) NOT NULL,
  "address_city" VARCHAR(100) NOT NULL,
  "address_lga" VARCHAR(100) NOT NULL,
  "address_neighborhood" VARCHAR(120),
  "address_street" VARCHAR(255) NOT NULL,
  "address_building" VARCHAR(255),
  "address_landmark" VARCHAR(255),
  "address_instructions" VARCHAR(500),
  "reservation_expires_at" TIMESTAMPTZ(6),
  "confirmed_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "marketplace_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketplace_orders_currency_check" CHECK ("currency" = 'NGN'),
  CONSTRAINT "marketplace_orders_subtotal_check" CHECK ("subtotal_kobo" >= 0),
  CONSTRAINT "marketplace_orders_delivery_check" CHECK ("delivery_fee_kobo" >= 0),
  CONSTRAINT "marketplace_orders_total_check" CHECK ("total_payable_kobo" >= 0)
);

CREATE TABLE "vendor_suborders" (
  "id" UUID NOT NULL,
  "suborder_number" VARCHAR(40) NOT NULL,
  "order_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "status" "vendor_suborder_status" NOT NULL DEFAULT 'PENDING_PAYMENT',
  "subtotal_kobo" BIGINT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "vendor_suborders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "vendor_suborders_subtotal_check" CHECK ("subtotal_kobo" >= 0)
);

CREATE TABLE "order_items" (
  "id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "suborder_id" UUID NOT NULL,
  "listing_variant_id" UUID NOT NULL,
  "listing_id" UUID NOT NULL,
  "catalog_product_id" UUID NOT NULL,
  "catalog_variant_id" UUID,
  "store_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "product_name" VARCHAR(255) NOT NULL,
  "product_slug" VARCHAR(255) NOT NULL,
  "listing_title" VARCHAR(255),
  "variant_description" JSONB,
  "vendor_sku" VARCHAR(128),
  "image_object_key" VARCHAR(1024),
  "quantity" INTEGER NOT NULL,
  "unit_price_kobo" BIGINT NOT NULL,
  "line_total_kobo" BIGINT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_items_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "order_items_unit_price_check" CHECK ("unit_price_kobo" >= 0),
  CONSTRAINT "order_items_line_total_check" CHECK ("line_total_kobo" >= 0)
);

CREATE TABLE "checkout_idempotency" (
  "id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "key_hash" CHAR(64) NOT NULL,
  "request_hash" CHAR(64) NOT NULL,
  "address_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "checkout_idempotency_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_reservations" (
  "id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "order_item_id" UUID NOT NULL,
  "inventory_balance_id" UUID NOT NULL,
  "inventory_location_id" UUID NOT NULL,
  "listing_variant_id" UUID NOT NULL,
  "quantity" INTEGER NOT NULL,
  "status" "inventory_reservation_status" NOT NULL DEFAULT 'ACTIVE',
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "released_at" TIMESTAMPTZ(6),
  "consumed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "inventory_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_reservations_quantity_check" CHECK ("quantity" > 0)
);

CREATE UNIQUE INDEX "marketplace_orders_order_number_key" ON "marketplace_orders"("order_number");
CREATE INDEX "marketplace_orders_customer_created_idx" ON "marketplace_orders"("customer_id", "created_at");
CREATE INDEX "marketplace_orders_status_payment_created_idx" ON "marketplace_orders"("status", "payment_status", "created_at");

CREATE UNIQUE INDEX "vendor_suborders_suborder_number_key" ON "vendor_suborders"("suborder_number");
CREATE UNIQUE INDEX "vendor_suborders_order_store_key" ON "vendor_suborders"("order_id", "store_id");
CREATE INDEX "vendor_suborders_vendor_status_created_idx" ON "vendor_suborders"("vendor_id", "status", "created_at");
CREATE INDEX "vendor_suborders_store_status_created_idx" ON "vendor_suborders"("store_id", "status", "created_at");

CREATE UNIQUE INDEX "order_items_order_listing_variant_key" ON "order_items"("order_id", "listing_variant_id");
CREATE INDEX "order_items_suborder_idx" ON "order_items"("suborder_id");
CREATE INDEX "order_items_listing_variant_created_idx" ON "order_items"("listing_variant_id", "created_at");

CREATE UNIQUE INDEX "checkout_idempotency_order_id_key" ON "checkout_idempotency"("order_id");
CREATE UNIQUE INDEX "checkout_idempotency_customer_key_key" ON "checkout_idempotency"("customer_id", "key_hash");
CREATE INDEX "checkout_idempotency_customer_created_idx" ON "checkout_idempotency"("customer_id", "created_at");

CREATE UNIQUE INDEX "inventory_reservations_order_item_id_key" ON "inventory_reservations"("order_item_id");
CREATE INDEX "inventory_reservations_status_expires_idx" ON "inventory_reservations"("status", "expires_at");
CREATE INDEX "inventory_reservations_order_status_idx" ON "inventory_reservations"("order_id", "status");
CREATE INDEX "inventory_reservations_balance_status_idx" ON "inventory_reservations"("inventory_balance_id", "status");

ALTER TABLE "marketplace_orders"
ADD CONSTRAINT "marketplace_orders_customer_id_fkey"
FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vendor_suborders"
ADD CONSTRAINT "vendor_suborders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "marketplace_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "vendor_suborders_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "vendor_suborders_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "order_items"
ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "marketplace_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "order_items_suborder_id_fkey" FOREIGN KEY ("suborder_id") REFERENCES "vendor_suborders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "order_items_listing_variant_id_fkey" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "checkout_idempotency"
ADD CONSTRAINT "checkout_idempotency_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "checkout_idempotency_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "marketplace_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_reservations"
ADD CONSTRAINT "inventory_reservations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "marketplace_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "inventory_reservations_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "inventory_reservations_inventory_balance_id_fkey" FOREIGN KEY ("inventory_balance_id") REFERENCES "inventory_balances"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "inventory_reservations_inventory_location_id_fkey" FOREIGN KEY ("inventory_location_id") REFERENCES "inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
ADD CONSTRAINT "inventory_reservations_listing_variant_id_fkey" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

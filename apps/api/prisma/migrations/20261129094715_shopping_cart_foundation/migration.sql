-- Phase 3.1 adds persistent customer carts and cart lines.
CREATE TABLE "carts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "carts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "cart_items" (
    "id" UUID NOT NULL,
    "cart_id" UUID NOT NULL,
    "listing_variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "price_snapshot_kobo" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "carts_user_id_key" ON "carts"("user_id");
CREATE UNIQUE INDEX "cart_items_cart_listing_variant_key"
ON "cart_items"("cart_id", "listing_variant_id");
CREATE INDEX "cart_items_listing_variant_idx" ON "cart_items"("listing_variant_id");

ALTER TABLE "carts"
ADD CONSTRAINT "carts_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cart_items"
ADD CONSTRAINT "cart_items_cart_id_fkey"
FOREIGN KEY ("cart_id") REFERENCES "carts"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "cart_items"
ADD CONSTRAINT "cart_items_listing_variant_id_fkey"
FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "carts"
ADD CONSTRAINT "carts_user_id_check"
CHECK ("user_id" IS NOT NULL);

ALTER TABLE "cart_items"
ADD CONSTRAINT "cart_items_quantity_check"
CHECK ("quantity" > 0),
ADD CONSTRAINT "cart_items_price_snapshot_kobo_check"
CHECK ("price_snapshot_kobo" >= 0);

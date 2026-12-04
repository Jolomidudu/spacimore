-- Additive catalogue, listing, inventory, and media data foundation.

CREATE TYPE "category_status" AS ENUM ('ACTIVE', 'INACTIVE', 'HIDDEN', 'ARCHIVED');
CREATE TYPE "brand_status" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'ARCHIVED');
CREATE TYPE "catalog_moderation_status" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUSPENDED', 'ARCHIVED');
CREATE TYPE "listing_moderation_status" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUSPENDED', 'ARCHIVED');
CREATE TYPE "entity_status" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'ARCHIVED');
CREATE TYPE "attribute_data_type" AS ENUM ('TEXT', 'NUMBER', 'BOOLEAN', 'SINGLE_SELECT', 'MULTI_SELECT');
CREATE TYPE "attribute_status" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');
CREATE TYPE "media_type" AS ENUM ('IMAGE', 'DOCUMENT');
CREATE TYPE "media_moderation_status" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED');
CREATE TYPE "inventory_movement_type" AS ENUM ('RECEIPT', 'SALE', 'CANCELLATION', 'RETURN', 'DAMAGE', 'LOSS', 'MANUAL_CORRECTION', 'CYCLE_COUNT', 'RESERVATION', 'RELEASE');
CREATE TYPE "inventory_movement_source_type" AS ENUM ('MANUAL', 'ORDER', 'CART', 'PURCHASE', 'CYCLE_COUNT', 'CANCELLATION', 'DAMAGE_REPORT', 'SYSTEM');

CREATE TABLE "categories" (
  "id" UUID NOT NULL,
  "parent_id" UUID,
  "name" VARCHAR(255) NOT NULL,
  "slug" VARCHAR(255) NOT NULL,
  "description" TEXT,
  "status" "category_status" NOT NULL DEFAULT 'ACTIVE',
  "is_visible" BOOLEAN NOT NULL DEFAULT true,
  "searchable" BOOLEAN NOT NULL DEFAULT true,
  "depth" INTEGER NOT NULL DEFAULT 0,
  "full_path" TEXT NOT NULL DEFAULT '',
  "position" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "categories_depth_check" CHECK ("depth" >= 0),
  CONSTRAINT "categories_position_check" CHECK ("position" >= 0)
);

CREATE TABLE "brands" (
  "id" UUID NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "slug" VARCHAR(255) NOT NULL,
  "description" TEXT,
  "status" "brand_status" NOT NULL DEFAULT 'ACTIVE',
  "logo_object_key" VARCHAR(1024),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "archived_at" TIMESTAMPTZ(6),
  CONSTRAINT "brands_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "attribute_definitions" (
  "id" UUID NOT NULL,
  "code" VARCHAR(128) NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "description" TEXT,
  "data_type" "attribute_data_type" NOT NULL,
  "unit_code" VARCHAR(32),
  "status" "attribute_status" NOT NULL DEFAULT 'ACTIVE',
  "validation_metadata" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "attribute_definitions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "attribute_options" (
  "id" UUID NOT NULL,
  "attribute_id" UUID NOT NULL,
  "code" VARCHAR(128) NOT NULL,
  "label" VARCHAR(255) NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "attribute_options_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attribute_options_position_check" CHECK ("position" >= 0)
);

CREATE TABLE "category_attributes" (
  "category_id" UUID NOT NULL,
  "attribute_id" UUID NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT false,
  "searchable" BOOLEAN NOT NULL DEFAULT true,
  "inherited" BOOLEAN NOT NULL DEFAULT false,
  "position" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "category_attributes_pkey" PRIMARY KEY ("category_id", "attribute_id")
);

CREATE TABLE "variation_definitions" (
  "id" UUID NOT NULL,
  "code" VARCHAR(128) NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "status" "attribute_status" NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "variation_definitions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "variation_options" (
  "id" UUID NOT NULL,
  "variation_id" UUID NOT NULL,
  "code" VARCHAR(128) NOT NULL,
  "label" VARCHAR(255) NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "variation_options_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "variation_options_position_check" CHECK ("position" >= 0)
);

CREATE TABLE "category_variation_rules" (
  "category_id" UUID NOT NULL,
  "variation_id" UUID NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT false,
  "position" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "category_variation_rules_pkey" PRIMARY KEY ("category_id", "variation_id")
);

CREATE TABLE "catalog_products" (
  "id" UUID NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "slug" VARCHAR(255) NOT NULL,
  "short_description" VARCHAR(500),
  "description" TEXT,
  "category_id" UUID NOT NULL,
  "brand_id" UUID,
  "moderation_status" "catalog_moderation_status" NOT NULL DEFAULT 'DRAFT',
  "publication_status" "entity_status" NOT NULL DEFAULT 'INACTIVE',
  "is_searchable" BOOLEAN NOT NULL DEFAULT false,
  "published_at" TIMESTAMPTZ(6),
  "gtin" VARCHAR(14),
  "mpn" VARCHAR(128),
  "created_by_user_id" UUID,
  "submitted_at" TIMESTAMPTZ(6),
  "reviewed_by_user_id" UUID,
  "reviewed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  "archived_at" TIMESTAMPTZ(6),
  CONSTRAINT "catalog_products_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "catalog_product_variants" (
  "id" UUID NOT NULL,
  "catalog_product_id" UUID NOT NULL,
  "status" "entity_status" NOT NULL DEFAULT 'ACTIVE',
  "option_signature" VARCHAR(128) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "catalog_product_variants_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "catalog_product_variant_options" (
  "variant_id" UUID NOT NULL,
  "variation_id" UUID NOT NULL,
  "option_id" UUID NOT NULL,
  CONSTRAINT "catalog_product_variant_options_pkey" PRIMARY KEY ("variant_id", "variation_id")
);

CREATE TABLE "catalog_product_attribute_values" (
  "id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "attribute_id" UUID NOT NULL,
  "text_value" TEXT,
  "number_value" DECIMAL(20,6),
  "boolean_value" BOOLEAN,
  "single_option_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "catalog_product_attribute_values_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "catalog_product_multi_options" (
  "value_id" UUID NOT NULL,
  "option_id" UUID NOT NULL,
  CONSTRAINT "catalog_product_multi_options_pkey" PRIMARY KEY ("value_id", "option_id")
);

CREATE TABLE "product_listings" (
  "id" UUID NOT NULL,
  "catalog_product_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "title_override" VARCHAR(255),
  "short_description" VARCHAR(500),
  "description" TEXT,
  "moderation_status" "listing_moderation_status" NOT NULL DEFAULT 'DRAFT',
  "publication_status" "entity_status" NOT NULL DEFAULT 'INACTIVE',
  "is_active" BOOLEAN NOT NULL DEFAULT false,
  "published_at" TIMESTAMPTZ(6),
  "suspended_at" TIMESTAMPTZ(6),
  "archived_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "product_listings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "listing_variants" (
  "id" UUID NOT NULL,
  "listing_id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "catalog_variant_id" UUID,
  "vendor_sku" VARCHAR(128) NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'NGN',
  "base_price_kobo" BIGINT NOT NULL,
  "sale_price_kobo" BIGINT,
  "status" "entity_status" NOT NULL DEFAULT 'ACTIVE',
  "published_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "listing_variants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "listing_variants_base_price_check" CHECK ("base_price_kobo" >= 0),
  CONSTRAINT "listing_variants_sale_price_check" CHECK ("sale_price_kobo" IS NULL OR ("sale_price_kobo" >= 0 AND "sale_price_kobo" <= "base_price_kobo"))
);

CREATE TABLE "inventory_locations" (
  "id" UUID NOT NULL,
  "store_id" UUID NOT NULL,
  "name" VARCHAR(255) NOT NULL,
  "status" "entity_status" NOT NULL DEFAULT 'ACTIVE',
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "inventory_locations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_balances" (
  "id" UUID NOT NULL,
  "inventory_location_id" UUID NOT NULL,
  "listing_variant_id" UUID NOT NULL,
  "on_hand_quantity" INTEGER NOT NULL DEFAULT 0,
  "reserved_quantity" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "inventory_balances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_balances_quantities_check" CHECK (
    "on_hand_quantity" >= 0
    AND "reserved_quantity" >= 0
    AND "reserved_quantity" <= "on_hand_quantity"
  )
);

CREATE TABLE "inventory_movements" (
  "id" UUID NOT NULL,
  "inventory_location_id" UUID NOT NULL,
  "listing_variant_id" UUID NOT NULL,
  "movement_type" "inventory_movement_type" NOT NULL,
  "quantity_delta" INTEGER NOT NULL,
  "reason" VARCHAR(255) NOT NULL,
  "source_type" "inventory_movement_source_type" NOT NULL,
  "source_id" UUID,
  "actor_user_id" UUID,
  "request_id" VARCHAR(128),
  "idempotency_key" VARCHAR(128),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_movements_quantity_check" CHECK ("quantity_delta" <> 0)
);

CREATE TABLE "catalog_product_media" (
  "id" UUID NOT NULL,
  "catalog_product_id" UUID NOT NULL,
  "variant_id" UUID,
  "media_type" "media_type" NOT NULL DEFAULT 'IMAGE',
  "object_key" VARCHAR(1024) NOT NULL,
  "content_type" VARCHAR(128),
  "byte_size" INTEGER,
  "width" INTEGER,
  "height" INTEGER,
  "checksum" VARCHAR(128),
  "alt_text" VARCHAR(255),
  "position" INTEGER NOT NULL DEFAULT 0,
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "moderation_status" "media_moderation_status" NOT NULL DEFAULT 'PENDING',
  "uploaded_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "catalog_product_media_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "catalog_product_media_size_check" CHECK ("byte_size" IS NULL OR "byte_size" >= 0),
  CONSTRAINT "catalog_product_media_dimensions_check" CHECK (
    ("width" IS NULL OR "width" > 0)
    AND ("height" IS NULL OR "height" > 0)
  )
);

CREATE TABLE "listing_media" (
  "id" UUID NOT NULL,
  "listing_id" UUID NOT NULL,
  "media_type" "media_type" NOT NULL DEFAULT 'IMAGE',
  "object_key" VARCHAR(1024) NOT NULL,
  "content_type" VARCHAR(128),
  "byte_size" INTEGER,
  "width" INTEGER,
  "height" INTEGER,
  "checksum" VARCHAR(128),
  "alt_text" VARCHAR(255),
  "position" INTEGER NOT NULL DEFAULT 0,
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "moderation_status" "media_moderation_status" NOT NULL DEFAULT 'PENDING',
  "uploaded_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "listing_media_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "brand_media" (
  "id" UUID NOT NULL,
  "brand_id" UUID NOT NULL,
  "media_type" "media_type" NOT NULL DEFAULT 'IMAGE',
  "object_key" VARCHAR(1024) NOT NULL,
  "content_type" VARCHAR(128),
  "alt_text" VARCHAR(255),
  "position" INTEGER NOT NULL DEFAULT 0,
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "moderation_status" "media_moderation_status" NOT NULL DEFAULT 'PENDING',
  "uploaded_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "brand_media_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "category_media" (
  "id" UUID NOT NULL,
  "category_id" UUID NOT NULL,
  "media_type" "media_type" NOT NULL DEFAULT 'IMAGE',
  "object_key" VARCHAR(1024) NOT NULL,
  "content_type" VARCHAR(128),
  "alt_text" VARCHAR(255),
  "position" INTEGER NOT NULL DEFAULT 0,
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "moderation_status" "media_moderation_status" NOT NULL DEFAULT 'PENDING',
  "uploaded_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "category_media_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");
CREATE INDEX "categories_parent_status_position_idx" ON "categories"("parent_id", "status", "position");
CREATE INDEX "categories_status_visibility_search_idx" ON "categories"("status", "is_visible", "searchable");

CREATE UNIQUE INDEX "brands_name_key" ON "brands"("name");
CREATE UNIQUE INDEX "brands_slug_key" ON "brands"("slug");
CREATE INDEX "brands_status_created_at_idx" ON "brands"("status", "created_at");

CREATE UNIQUE INDEX "attribute_definitions_code_key" ON "attribute_definitions"("code");
CREATE INDEX "attribute_definitions_status_type_idx" ON "attribute_definitions"("status", "data_type");
CREATE UNIQUE INDEX "attribute_options_attribute_code_key" ON "attribute_options"("attribute_id", "code");
CREATE INDEX "attribute_options_attribute_active_position_idx" ON "attribute_options"("attribute_id", "is_active", "position");
CREATE INDEX "category_attributes_attribute_id_idx" ON "category_attributes"("attribute_id");

CREATE UNIQUE INDEX "variation_definitions_code_key" ON "variation_definitions"("code");
CREATE UNIQUE INDEX "variation_options_variation_code_key" ON "variation_options"("variation_id", "code");
CREATE INDEX "variation_options_variation_active_position_idx" ON "variation_options"("variation_id", "is_active", "position");

CREATE UNIQUE INDEX "catalog_products_slug_key" ON "catalog_products"("slug");
CREATE INDEX "catalog_products_category_moderation_publication_idx" ON "catalog_products"("category_id", "moderation_status", "publication_status");
CREATE INDEX "catalog_products_brand_moderation_idx" ON "catalog_products"("brand_id", "moderation_status");
CREATE INDEX "catalog_products_moderation_search_published_idx" ON "catalog_products"("moderation_status", "is_searchable", "published_at");
CREATE UNIQUE INDEX "catalog_product_variants_option_signature_key" ON "catalog_product_variants"("option_signature");
CREATE INDEX "catalog_product_variants_product_status_idx" ON "catalog_product_variants"("catalog_product_id", "status");
CREATE UNIQUE INDEX "catalog_variant_options_variant_option_key" ON "catalog_product_variant_options"("variant_id", "option_id");

CREATE UNIQUE INDEX "catalog_product_attribute_values_product_attribute_key" ON "catalog_product_attribute_values"("product_id", "attribute_id");
CREATE INDEX "catalog_product_attribute_values_attribute_number_idx" ON "catalog_product_attribute_values"("attribute_id", "number_value");

CREATE UNIQUE INDEX "product_listings_store_catalog_product_key" ON "product_listings"("store_id", "catalog_product_id");
CREATE UNIQUE INDEX "product_listings_id_store_vendor_key" ON "product_listings"("id", "store_id", "vendor_id");
CREATE INDEX "product_listings_vendor_moderation_publication_idx" ON "product_listings"("vendor_id", "moderation_status", "publication_status");
CREATE INDEX "product_listings_product_active_publication_idx" ON "product_listings"("catalog_product_id", "is_active", "publication_status");

CREATE UNIQUE INDEX "listing_variants_listing_catalog_variant_key" ON "listing_variants"("listing_id", "catalog_variant_id");
CREATE UNIQUE INDEX "listing_variants_store_vendor_sku_key" ON "listing_variants"("store_id", "vendor_sku");
CREATE UNIQUE INDEX "listing_variants_one_no_variant_per_listing_key" ON "listing_variants"("listing_id") WHERE "catalog_variant_id" IS NULL;
CREATE INDEX "listing_variants_status_published_idx" ON "listing_variants"("status", "published_at");

CREATE INDEX "inventory_locations_store_status_primary_idx" ON "inventory_locations"("store_id", "status", "is_primary");
CREATE UNIQUE INDEX "inventory_locations_one_primary_per_store_key" ON "inventory_locations"("store_id") WHERE "is_primary";
CREATE UNIQUE INDEX "inventory_balances_location_variant_key" ON "inventory_balances"("inventory_location_id", "listing_variant_id");
CREATE UNIQUE INDEX "inventory_movements_idempotency_key_key" ON "inventory_movements"("idempotency_key");
CREATE INDEX "inventory_movements_location_variant_created_idx" ON "inventory_movements"("inventory_location_id", "listing_variant_id", "created_at");
CREATE INDEX "inventory_movements_source_idx" ON "inventory_movements"("source_type", "source_id");
CREATE INDEX "inventory_movements_actor_created_idx" ON "inventory_movements"("actor_user_id", "created_at");

CREATE UNIQUE INDEX "catalog_product_media_product_position_key" ON "catalog_product_media"("catalog_product_id", "position");
CREATE INDEX "catalog_product_media_variant_position_idx" ON "catalog_product_media"("variant_id", "position");
CREATE UNIQUE INDEX "listing_media_listing_position_key" ON "listing_media"("listing_id", "position");
CREATE UNIQUE INDEX "brand_media_brand_position_key" ON "brand_media"("brand_id", "position");
CREATE UNIQUE INDEX "category_media_category_position_key" ON "category_media"("category_id", "position");
CREATE UNIQUE INDEX "catalog_product_media_one_primary_key" ON "catalog_product_media"("catalog_product_id") WHERE "is_primary";
CREATE UNIQUE INDEX "listing_media_one_primary_key" ON "listing_media"("listing_id") WHERE "is_primary";
CREATE UNIQUE INDEX "brand_media_one_primary_key" ON "brand_media"("brand_id") WHERE "is_primary";
CREATE UNIQUE INDEX "category_media_one_primary_key" ON "category_media"("category_id") WHERE "is_primary";

ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attribute_options" ADD CONSTRAINT "attribute_options_attribute_id_fkey" FOREIGN KEY ("attribute_id") REFERENCES "attribute_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "category_attributes" ADD CONSTRAINT "category_attributes_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "category_attributes" ADD CONSTRAINT "category_attributes_attribute_id_fkey" FOREIGN KEY ("attribute_id") REFERENCES "attribute_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "variation_options" ADD CONSTRAINT "variation_options_variation_id_fkey" FOREIGN KEY ("variation_id") REFERENCES "variation_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "category_variation_rules" ADD CONSTRAINT "category_variation_rules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "category_variation_rules" ADD CONSTRAINT "category_variation_rules_variation_id_fkey" FOREIGN KEY ("variation_id") REFERENCES "variation_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "catalog_products" ADD CONSTRAINT "catalog_products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_products" ADD CONSTRAINT "catalog_products_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_products" ADD CONSTRAINT "catalog_products_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_products" ADD CONSTRAINT "catalog_products_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_product_variants" ADD CONSTRAINT "catalog_product_variants_catalog_product_id_fkey" FOREIGN KEY ("catalog_product_id") REFERENCES "catalog_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "catalog_product_variant_options" ADD CONSTRAINT "catalog_product_variant_options_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "catalog_product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "catalog_product_variant_options" ADD CONSTRAINT "catalog_product_variant_options_variation_id_fkey" FOREIGN KEY ("variation_id") REFERENCES "variation_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_product_variant_options" ADD CONSTRAINT "catalog_product_variant_options_option_id_fkey" FOREIGN KEY ("option_id") REFERENCES "variation_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_product_attribute_values" ADD CONSTRAINT "catalog_product_attribute_values_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "catalog_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "catalog_product_attribute_values" ADD CONSTRAINT "catalog_product_attribute_values_attribute_id_fkey" FOREIGN KEY ("attribute_id") REFERENCES "attribute_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_product_attribute_values" ADD CONSTRAINT "catalog_product_attribute_values_single_option_id_fkey" FOREIGN KEY ("single_option_id") REFERENCES "attribute_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_product_multi_options" ADD CONSTRAINT "catalog_product_multi_options_value_id_fkey" FOREIGN KEY ("value_id") REFERENCES "catalog_product_attribute_values"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "catalog_product_multi_options" ADD CONSTRAINT "catalog_product_multi_options_option_id_fkey" FOREIGN KEY ("option_id") REFERENCES "attribute_options"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_listings" ADD CONSTRAINT "product_listings_catalog_product_id_fkey" FOREIGN KEY ("catalog_product_id") REFERENCES "catalog_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_listings" ADD CONSTRAINT "product_listings_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "product_listings" ADD CONSTRAINT "product_listings_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "listing_variants" ADD CONSTRAINT "listing_variants_listing_store_vendor_fkey" FOREIGN KEY ("listing_id", "store_id", "vendor_id") REFERENCES "product_listings"("id", "store_id", "vendor_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "listing_variants" ADD CONSTRAINT "listing_variants_catalog_variant_id_fkey" FOREIGN KEY ("catalog_variant_id") REFERENCES "catalog_product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_locations" ADD CONSTRAINT "inventory_locations_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_location_id_fkey" FOREIGN KEY ("inventory_location_id") REFERENCES "inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_listing_variant_id_fkey" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_location_id_fkey" FOREIGN KEY ("inventory_location_id") REFERENCES "inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_listing_variant_id_fkey" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "catalog_product_media" ADD CONSTRAINT "catalog_product_media_product_id_fkey" FOREIGN KEY ("catalog_product_id") REFERENCES "catalog_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "catalog_product_media" ADD CONSTRAINT "catalog_product_media_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "catalog_product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "catalog_product_media" ADD CONSTRAINT "catalog_product_media_uploaded_by_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "listing_media" ADD CONSTRAINT "listing_media_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "product_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "listing_media" ADD CONSTRAINT "listing_media_uploaded_by_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "brand_media" ADD CONSTRAINT "brand_media_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "brand_media" ADD CONSTRAINT "brand_media_uploaded_by_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "category_media" ADD CONSTRAINT "category_media_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "category_media" ADD CONSTRAINT "category_media_uploaded_by_fkey" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION "prevent_inventory_movement_mutation"()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'inventory_movements are append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "inventory_movements_append_only_update"
BEFORE UPDATE ON "inventory_movements"
FOR EACH ROW EXECUTE FUNCTION "prevent_inventory_movement_mutation"();

CREATE TRIGGER "inventory_movements_append_only_delete"
BEFORE DELETE ON "inventory_movements"
FOR EACH ROW EXECUTE FUNCTION "prevent_inventory_movement_mutation"();

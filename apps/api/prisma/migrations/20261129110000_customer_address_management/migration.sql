CREATE TYPE "address_label" AS ENUM ('HOME', 'WORK', 'OTHER');

CREATE TABLE "user_addresses" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "recipient_name" VARCHAR(150) NOT NULL,
    "recipient_phone" VARCHAR(16) NOT NULL,
    "label" "address_label" NOT NULL,
    "custom_label" VARCHAR(80),
    "state" VARCHAR(100) NOT NULL,
    "city" VARCHAR(100) NOT NULL,
    "lga" VARCHAR(100) NOT NULL,
    "neighborhood" VARCHAR(120),
    "street_address" VARCHAR(255) NOT NULL,
    "building_details" VARCHAR(255),
    "landmark" VARCHAR(255),
    "delivery_instructions" VARCHAR(500),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_addresses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_addresses_recipient_name_check" CHECK (length(btrim("recipient_name")) > 0),
    CONSTRAINT "user_addresses_recipient_phone_check" CHECK (length("recipient_phone") BETWEEN 8 AND 16),
    CONSTRAINT "user_addresses_state_check" CHECK (length(btrim("state")) > 0),
    CONSTRAINT "user_addresses_city_check" CHECK (length(btrim("city")) > 0),
    CONSTRAINT "user_addresses_lga_check" CHECK (length(btrim("lga")) > 0),
    CONSTRAINT "user_addresses_street_address_check" CHECK (length(btrim("street_address")) > 0)
);

CREATE INDEX "user_addresses_user_default_created_idx"
ON "user_addresses"("user_id", "is_default", "created_at");

CREATE UNIQUE INDEX "user_addresses_one_default_per_user_key"
ON "user_addresses"("user_id")
WHERE "is_default" = true;

ALTER TABLE "user_addresses"
ADD CONSTRAINT "user_addresses_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

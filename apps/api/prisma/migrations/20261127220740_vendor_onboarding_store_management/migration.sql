-- CreateEnum
CREATE TYPE "vendor_type" AS ENUM ('INDIVIDUAL', 'REGISTERED_BUSINESS');

-- CreateEnum
CREATE TYPE "vendor_application_status" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "vendor_application_review_action" AS ENUM ('SUBMITTED', 'REVIEW_STARTED', 'INFORMATION_REQUESTED', 'APPROVED', 'REJECTED', 'RESUBMITTED');

-- CreateEnum
CREATE TYPE "vendor_status" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'SUSPENDED', 'REJECTED');

-- CreateEnum
CREATE TYPE "store_status" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "store_membership_role" AS ENUM ('OWNER', 'MANAGER', 'MEMBER');

-- CreateEnum
CREATE TYPE "store_membership_status" AS ENUM ('INVITED', 'ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateTable
CREATE TABLE "vendor_applications" (
    "id" UUID NOT NULL,
    "applicant_user_id" UUID NOT NULL,
    "vendor_type" "vendor_type" NOT NULL,
    "status" "vendor_application_status" NOT NULL DEFAULT 'DRAFT',
    "display_name" VARCHAR(255) NOT NULL,
    "contact_phone" VARCHAR(32) NOT NULL,
    "business_description" TEXT NOT NULL,
    "proposed_store_name" VARCHAR(255) NOT NULL,
    "business_address" TEXT NOT NULL,
    "operating_location" VARCHAR(255) NOT NULL,
    "product_categories" TEXT[] NOT NULL,
    "legal_name" VARCHAR(255),
    "registration_number" VARCHAR(100),
    "contact_person" VARCHAR(255),
    "business_email" VARCHAR(320),
    "submitted_at" TIMESTAMPTZ(6),
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "vendor_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendor_application_reviews" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "action" "vendor_application_review_action" NOT NULL,
    "note" TEXT,
    "from_status" "vendor_application_status",
    "to_status" "vendor_application_status" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_application_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendor_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "business_id" UUID,
    "vendor_type" "vendor_type" NOT NULL,
    "display_name" VARCHAR(255) NOT NULL,
    "description" TEXT NOT NULL,
    "contact_phone" VARCHAR(32) NOT NULL,
    "status" "vendor_status" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "suspended_at" TIMESTAMPTZ(6),

    CONSTRAINT "vendor_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stores" (
    "id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "slug" VARCHAR(255) NOT NULL,
    "description" TEXT NOT NULL,
    "logo_metadata" JSONB,
    "banner_metadata" JSONB,
    "contact_phone" VARCHAR(32),
    "contact_email" VARCHAR(320),
    "address" TEXT NOT NULL,
    "status" "store_status" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "suspended_at" TIMESTAMPTZ(6),

    CONSTRAINT "stores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_memberships" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "store_membership_role" NOT NULL,
    "status" "store_membership_status" NOT NULL DEFAULT 'INVITED',
    "invited_by_user_id" UUID,
    "revoked_by_user_id" UUID,
    "accepted_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "store_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vendor_applications_applicant_status_created_at_idx" ON "vendor_applications"("applicant_user_id", "status", "created_at");
CREATE INDEX "vendor_applications_status_submitted_at_idx" ON "vendor_applications"("status", "submitted_at");
CREATE INDEX "vendor_applications_reviewer_reviewed_at_idx" ON "vendor_applications"("reviewed_by_user_id", "reviewed_at");
CREATE UNIQUE INDEX "vendor_applications_active_applicant_key" ON "vendor_applications"("applicant_user_id") WHERE "status" IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ACTION_REQUIRED');

CREATE INDEX "vendor_application_reviews_application_created_at_idx" ON "vendor_application_reviews"("application_id", "created_at");
CREATE INDEX "vendor_application_reviews_actor_created_at_idx" ON "vendor_application_reviews"("actor_user_id", "created_at");

CREATE UNIQUE INDEX "vendor_profiles_user_id_key" ON "vendor_profiles"("user_id");
CREATE UNIQUE INDEX "vendor_profiles_application_id_key" ON "vendor_profiles"("application_id");
CREATE UNIQUE INDEX "vendor_profiles_business_id_key" ON "vendor_profiles"("business_id");
CREATE INDEX "vendor_profiles_status_created_at_idx" ON "vendor_profiles"("status", "created_at");

CREATE UNIQUE INDEX "stores_slug_key" ON "stores"("slug");
CREATE INDEX "stores_vendor_status_created_at_idx" ON "stores"("vendor_id", "status", "created_at");
CREATE INDEX "stores_owner_status_created_at_idx" ON "stores"("owner_user_id", "status", "created_at");

CREATE UNIQUE INDEX "store_memberships_store_user_key" ON "store_memberships"("store_id", "user_id");
CREATE INDEX "store_memberships_user_status_created_at_idx" ON "store_memberships"("user_id", "status", "created_at");

-- AddForeignKey
ALTER TABLE "vendor_applications" ADD CONSTRAINT "vendor_applications_applicant_user_id_fkey" FOREIGN KEY ("applicant_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vendor_applications" ADD CONSTRAINT "vendor_applications_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vendor_application_reviews" ADD CONSTRAINT "vendor_application_reviews_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "vendor_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vendor_application_reviews" ADD CONSTRAINT "vendor_application_reviews_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vendor_profiles" ADD CONSTRAINT "vendor_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vendor_profiles" ADD CONSTRAINT "vendor_profiles_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "vendor_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vendor_profiles" ADD CONSTRAINT "vendor_profiles_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stores" ADD CONSTRAINT "stores_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stores" ADD CONSTRAINT "stores_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "store_memberships" ADD CONSTRAINT "store_memberships_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "store_memberships" ADD CONSTRAINT "store_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "store_memberships" ADD CONSTRAINT "store_memberships_invited_by_user_id_fkey" FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "store_memberships" ADD CONSTRAINT "store_memberships_revoked_by_user_id_fkey" FOREIGN KEY ("revoked_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

import { jest } from "@jest/globals";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { CatalogueMediaService } from "../src/catalogue/media.service.js";
import { R2StorageService } from "../src/storage/r2-storage.service.js";
import { StoreMembershipRole, StoreMembershipStatus, VendorStatus } from "../src/generated/prisma/client.js";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
const PRODUCT_ID = "123e4567-e89b-42d3-a456-426614174001";
const VARIANT_ID = "123e4567-e89b-42d3-a456-426614174002";
const LISTING_ID = "123e4567-e89b-42d3-a456-426614174003";
const STORE_ID = "123e4567-e89b-42d3-a456-426614174004";
const VENDOR_ID = "123e4567-e89b-42d3-a456-426614174005";

function asyncMock() {
  return jest.fn<(...args: unknown[]) => Promise<unknown>>();
}

describe("Phase 2.6 product and listing media", () => {
  it("initializes a canonical product upload with a server-generated key", async () => {
    const prisma = {
      catalogProduct: { findUnique: asyncMock().mockResolvedValue({ id: PRODUCT_ID }) },
      catalogProductVariant: { findFirst: asyncMock().mockResolvedValue({ id: VARIANT_ID, catalogProductId: PRODUCT_ID }) },
    };
    const storage = {
      getMaxUploadBytes: () => 10 * 1024 * 1024,
      createPresignedUploadUrl: asyncMock().mockResolvedValue({ uploadUrl: "https://storage.example/upload", expiresIn: 900 }),
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const service = new CatalogueMediaService(prisma as unknown as PrismaService, audit as unknown as AuditLogService, storage as unknown as R2StorageService);

    await expect(service.initializeProductUpload(USER_ID, PRODUCT_ID, {
      contentType: "image/jpeg",
      byteSize: 1024,
      variantId: VARIANT_ID,
    })).resolves.toEqual(expect.objectContaining({
      objectKey: expect.stringMatching(/^catalog-products\/[^/]+\/[^/]+\.jpg$/),
      uploadUrl: "https://storage.example/upload",
      expiresIn: 900,
    }));
  });

  it("finalizes an upload idempotently and persists metadata", async () => {
    const objectKey = `catalog-products/${PRODUCT_ID}/existing.jpg`;
    const existing = { id: "123e4567-e89b-42d3-a456-426614174010", objectKey };
    const transaction = {
      catalogProductMedia: {
        updateMany: asyncMock(),
        create: asyncMock().mockResolvedValue(existing),
      },
    };
    const prisma = {
      catalogProductMedia: { findFirst: asyncMock().mockResolvedValue(existing) },
      catalogProductVariant: { findFirst: asyncMock().mockResolvedValue(null) },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const storage = { getMaxUploadBytes: () => 10 * 1024 * 1024, getPublicUrl: () => null };
    const service = new CatalogueMediaService(prisma as unknown as PrismaService, audit as unknown as AuditLogService, storage as unknown as R2StorageService);

    await expect(service.finalizeProductUpload(USER_ID, PRODUCT_ID, { objectKey }))
      .resolves.toEqual(existing);
  });

  it("rejects a listing media request from another store", async () => {
    const prisma = {
      store: {
        findUnique: asyncMock().mockResolvedValue({
          id: STORE_ID,
          vendorId: VENDOR_ID,
          ownerUserId: "123e4567-e89b-42d3-a456-426614174099",
          vendor: { status: VendorStatus.APPROVED },
        }),
      },
      storeMembership: {
        findUnique: asyncMock().mockResolvedValue({
          status: StoreMembershipStatus.ACTIVE,
          role: StoreMembershipRole.MEMBER,
        }),
      },
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const storage = { getMaxUploadBytes: () => 10 * 1024 * 1024 };
    const service = new CatalogueMediaService(prisma as unknown as PrismaService, audit as unknown as AuditLogService, storage as unknown as R2StorageService);

    await expect(service.initializeListingUpload(USER_ID, STORE_ID, LISTING_ID, {
      contentType: "image/png",
      byteSize: 1024,
    })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects unsupported MIME types", async () => {
    const service = new CatalogueMediaService({} as PrismaService, {} as AuditLogService, {
      getMaxUploadBytes: () => 10 * 1024 * 1024,
    } as R2StorageService);

    await expect(service.initializeProductUpload(USER_ID, PRODUCT_ID, {
      contentType: "image/gif" as "image/jpeg",
      byteSize: 1024,
    })).rejects.toBeInstanceOf(BadRequestException);
  });
});

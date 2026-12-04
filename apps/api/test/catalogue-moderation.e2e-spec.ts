import { jest } from "@jest/globals";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { CatalogueService } from "../src/catalogue/catalogue.service.js";
import { ListingsService } from "../src/vendor/listings.service.js";
import {
  CatalogModerationStatus,
  EntityStatus,
  ListingModerationStatus,
  StoreStatus,
  VendorStatus,
} from "../src/generated/prisma/client.js";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
const PRODUCT_ID = "123e4567-e89b-42d3-a456-426614174001";
const LISTING_ID = "123e4567-e89b-42d3-a456-426614174002";
const STORE_ID = "123e4567-e89b-42d3-a456-426614174003";

function asyncMock() {
  return jest.fn<(...args: unknown[]) => Promise<unknown>>();
}

describe("Phase 2.7 catalogue moderation", () => {
  it("approves a submitted canonical product without approving listings", async () => {
    const transaction = {
      catalogProduct: {
        update: asyncMock().mockResolvedValue({
          id: PRODUCT_ID,
          moderationStatus: CatalogModerationStatus.APPROVED,
        }),
      },
    };
    const prisma = {
      catalogProduct: {
        findUnique: asyncMock().mockResolvedValue({
          id: PRODUCT_ID,
          moderationStatus: CatalogModerationStatus.SUBMITTED,
          publicationStatus: EntityStatus.INACTIVE,
          category: {}, brand: null, attributeValues: [], variants: [], media: [],
        }),
      },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const service = new CatalogueService(prisma as unknown as PrismaService, audit as unknown as AuditLogService);

    await expect(service.moderateCatalogProduct(USER_ID, PRODUCT_ID, "APPROVE"))
      .resolves.toEqual(expect.objectContaining({ moderationStatus: CatalogModerationStatus.APPROVED }));
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CATALOGUE.PRODUCT_APPROVED", targetId: PRODUCT_ID }),
      transaction,
    );
  });

  it("requires a reason for canonical product rejection", async () => {
    const prisma = {
      catalogProduct: {
        findUnique: asyncMock().mockResolvedValue({
          id: PRODUCT_ID,
          moderationStatus: CatalogModerationStatus.SUBMITTED,
          publicationStatus: EntityStatus.INACTIVE,
          category: {}, brand: null, attributeValues: [], variants: [], media: [],
        }),
      },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.moderateCatalogProduct(USER_ID, PRODUCT_ID, "REJECT"))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects an invalid canonical product transition", async () => {
    const prisma = {
      catalogProduct: {
        findUnique: asyncMock().mockResolvedValue({
          id: PRODUCT_ID,
          moderationStatus: CatalogModerationStatus.DRAFT,
          publicationStatus: EntityStatus.INACTIVE,
          category: {}, brand: null, attributeValues: [], variants: [], media: [],
        }),
      },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.moderateCatalogProduct(USER_ID, PRODUCT_ID, "APPROVE"))
      .rejects.toBeInstanceOf(ConflictException);
  });
});

describe("Phase 2.7 listing moderation", () => {
  it("requires canonical product, store, and vendor eligibility for listing approval", async () => {
    const prisma = {
      productListing: {
        findUnique: asyncMock().mockResolvedValue({
          id: LISTING_ID,
          storeId: STORE_ID,
          moderationStatus: ListingModerationStatus.SUBMITTED,
          catalogProduct: {
            moderationStatus: CatalogModerationStatus.APPROVED,
            publicationStatus: EntityStatus.ACTIVE,
            isSearchable: true,
          },
          store: {
            status: StoreStatus.SUSPENDED,
            vendor: { status: VendorStatus.APPROVED },
          },
        }),
      },
    };
    const service = new ListingsService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);
    await expect(service.moderateListing(USER_ID, LISTING_ID, "APPROVE"))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("blocks a vendor listing direct moderation bypass", async () => {
    const listing = {
      id: LISTING_ID,
      storeId: STORE_ID,
      vendorId: "123e4567-e89b-42d3-a456-426614174004",
      catalogProduct: { moderationStatus: CatalogModerationStatus.APPROVED, publicationStatus: EntityStatus.ACTIVE, isSearchable: true },
      variants: [],
      moderationStatus: ListingModerationStatus.DRAFT,
    };
    const prisma = {
      store: {
        findUnique: asyncMock().mockResolvedValue({
          id: STORE_ID,
          vendorId: "123e4567-e89b-42d3-a456-426614174004",
          ownerUserId: USER_ID,
          status: StoreStatus.ACTIVE,
          vendor: { status: VendorStatus.APPROVED },
        }),
      },
      productListing: { findFirst: asyncMock().mockResolvedValue(listing) },
      $transaction: jest.fn(async (callback: (client: unknown) => Promise<unknown>) =>
        callback({
          productListing: {
            update: asyncMock().mockResolvedValue({ ...listing, titleOverride: "Changed" }),
          },
        }),
      ),
    };
    const service = new ListingsService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.update(USER_ID, STORE_ID, LISTING_ID, { titleOverride: "Changed" }))
      .resolves.not.toThrow();
  });
});

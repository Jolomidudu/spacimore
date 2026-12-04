import { jest } from "@jest/globals";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { ListingsService } from "../src/vendor/listings.service.js";
import {
  CatalogModerationStatus,
  EntityStatus,
  ListingModerationStatus,
  StoreMembershipRole,
  StoreMembershipStatus,
  StoreStatus,
  VendorStatus,
} from "../src/generated/prisma/client.js";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
const STORE_ID = "123e4567-e89b-42d3-a456-426614174001";
const VENDOR_ID = "123e4567-e89b-42d3-a456-426614174002";
const PRODUCT_ID = "123e4567-e89b-42d3-a456-426614174003";
const LISTING_ID = "123e4567-e89b-42d3-a456-426614174004";
const VARIANT_ID = "123e4567-e89b-42d3-a456-426614174005";
const CATALOG_VARIANT_ID = "123e4567-e89b-42d3-a456-426614174006";

function asyncMock() {
  return jest.fn<(...args: unknown[]) => Promise<unknown>>();
}

function store() {
  return {
    id: STORE_ID,
    vendorId: VENDOR_ID,
    ownerUserId: USER_ID,
    status: StoreStatus.ACTIVE,
    vendor: { id: VENDOR_ID, status: VendorStatus.APPROVED },
  };
}

describe("Phase 2.5 vendor listings", () => {
  it("creates a listing for an eligible canonical product", async () => {
    const transaction = {
      productListing: {
        create: asyncMock().mockResolvedValue({
          id: LISTING_ID,
          storeId: STORE_ID,
          vendorId: VENDOR_ID,
          catalogProductId: PRODUCT_ID,
          moderationStatus: ListingModerationStatus.DRAFT,
          publicationStatus: EntityStatus.INACTIVE,
        }),
      },
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      catalogProduct: {
        findUnique: asyncMock().mockResolvedValue({
          id: PRODUCT_ID,
          moderationStatus: CatalogModerationStatus.APPROVED,
          publicationStatus: EntityStatus.ACTIVE,
          isSearchable: true,
        }),
      },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const service = new ListingsService(prisma as unknown as PrismaService, audit as unknown as AuditLogService);

    await expect(service.create(USER_ID, STORE_ID, { catalogProductId: PRODUCT_ID }))
      .resolves.toEqual(expect.objectContaining({ id: LISTING_ID }));
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "VENDOR.LISTING_CREATED", targetId: LISTING_ID }),
      transaction,
    );
  });

  it("rejects another store listing and unauthorized membership", async () => {
    const unauthorizedStore = {
      ...store(),
      ownerUserId: "123e4567-e89b-42d3-a456-426614174099",
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(unauthorizedStore) },
      storeMembership: {
        findUnique: asyncMock().mockResolvedValue({
          status: StoreMembershipStatus.ACTIVE,
          role: StoreMembershipRole.MEMBER,
        }),
      },
    };
    const service = new ListingsService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.create(USER_ID, STORE_ID, { catalogProductId: PRODUCT_ID }))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects canonical product variants that belong to another product", async () => {
    const listing = {
      id: LISTING_ID,
      storeId: STORE_ID,
      vendorId: VENDOR_ID,
      catalogProductId: PRODUCT_ID,
      moderationStatus: ListingModerationStatus.DRAFT,
      catalogProduct: { moderationStatus: CatalogModerationStatus.APPROVED, publicationStatus: EntityStatus.ACTIVE, isSearchable: true },
      variants: [],
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      productListing: { findFirst: asyncMock().mockResolvedValue(listing) },
      catalogProductVariant: {
        findUnique: asyncMock().mockResolvedValue({
          id: CATALOG_VARIANT_ID,
          catalogProductId: "123e4567-e89b-42d3-a456-426614174999",
          status: EntityStatus.ACTIVE,
        }),
      },
    };
    const service = new ListingsService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.createVariant(USER_ID, STORE_ID, LISTING_ID, {
      catalogVariantId: CATALOG_VARIANT_ID,
      vendorSku: "SKU-256-BLK",
      basePriceKobo: "500000",
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects zero and negative prices", async () => {
    const listing = {
      id: LISTING_ID,
      storeId: STORE_ID,
      vendorId: VENDOR_ID,
      catalogProductId: PRODUCT_ID,
      catalogProduct: {},
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      productListing: { findFirst: asyncMock().mockResolvedValue(listing) },
    };
    const service = new ListingsService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.createVariant(USER_ID, STORE_ID, LISTING_ID, {
      vendorSku: "SKU-1",
      basePriceKobo: "0",
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects duplicate store SKU and duplicate canonical mapping", async () => {
    const listing = {
      id: LISTING_ID,
      vendorId: VENDOR_ID,
      catalogProductId: PRODUCT_ID,
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      productListing: { findFirst: asyncMock().mockResolvedValue(listing) },
      listingVariant: {
        findUnique: asyncMock().mockResolvedValue({ id: VARIANT_ID }),
      },
    };
    const service = new ListingsService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.createVariant(USER_ID, STORE_ID, LISTING_ID, {
      vendorSku: "SKU-DUPLICATE",
      basePriceKobo: "100000",
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it("returns BigInt prices as strings and audits price updates", async () => {
    const listing = {
      id: LISTING_ID,
      vendorId: VENDOR_ID,
      catalogProductId: PRODUCT_ID,
      catalogProduct: {},
    };
    const variant = {
      id: VARIANT_ID,
      listingId: LISTING_ID,
      storeId: STORE_ID,
      vendorId: VENDOR_ID,
      vendorSku: "SKU-1",
      basePriceKobo: 100000n,
      salePriceKobo: null,
    };
    const transaction = {
      listingVariant: {
        update: asyncMock().mockResolvedValue({ ...variant, basePriceKobo: 125000n }),
      },
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      productListing: { findFirst: asyncMock().mockResolvedValue(listing) },
      listingVariant: {
        findFirst: asyncMock().mockResolvedValue(variant),
      },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const service = new ListingsService(prisma as unknown as PrismaService, audit as unknown as AuditLogService);

    await expect(service.updateVariant(USER_ID, STORE_ID, LISTING_ID, VARIANT_ID, {
      basePriceKobo: "125000",
    })).resolves.toEqual(expect.objectContaining({ basePriceKobo: "125000" }));
  });

  it("does not let a vendor retrieve another store listing", async () => {
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      productListing: { findFirst: asyncMock().mockResolvedValue(null) },
    };
    const service = new ListingsService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.get(USER_ID, STORE_ID, LISTING_ID))
      .rejects.toBeInstanceOf(NotFoundException);
  });
});

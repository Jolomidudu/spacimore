import { jest } from "@jest/globals";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { PrismaService } from "../src/database/prisma.service.js";
import { R2StorageService } from "../src/storage/r2-storage.service.js";
import { CartService } from "../src/cart/cart.service.js";
import { AddCartItemDto } from "../src/cart/dto/cart.dto.js";
import {
  CatalogModerationStatus,
  EntityStatus,
  ListingModerationStatus,
  StoreStatus,
  VendorStatus,
} from "../src/generated/prisma/client.js";

const VARIANT_ID = "123e4567-e89b-42d3-a456-426614174100";

function makeVariant() {
  return {
    id: VARIANT_ID,
    storeId: "123e4567-e89b-42d3-a456-426614174101",
    vendorId: "123e4567-e89b-42d3-a456-426614174102",
    basePriceKobo: 125000n,
    salePriceKobo: 120000n,
    status: EntityStatus.ACTIVE,
    currency: "NGN",
    catalogVariantId: null,
    listing: {
      id: "123e4567-e89b-42d3-a456-426614174103",
      titleOverride: "Phone",
      moderationStatus: ListingModerationStatus.APPROVED,
      publicationStatus: EntityStatus.ACTIVE,
      isActive: true,
      catalogProduct: {
        id: "123e4567-e89b-42d3-a456-426614174104",
        name: "Phone",
        slug: "phone",
        moderationStatus: CatalogModerationStatus.APPROVED,
        publicationStatus: EntityStatus.ACTIVE,
        isSearchable: true,
        media: [],
      },
      store: {
        id: "123e4567-e89b-42d3-a456-426614174101",
        name: "Test Store",
        slug: "test-store",
        status: StoreStatus.ACTIVE,
        vendorId: "123e4567-e89b-42d3-a456-426614174102",
        vendor: { status: VendorStatus.APPROVED },
      },
      vendor: { status: VendorStatus.APPROVED },
      media: [],
    },
    catalogVariant: null,
  };
}

describe("Cart service", () => {
  it("validates quantities and listing variant UUIDs", async () => {
    const dto = plainToInstance(AddCartItemDto, {
      listingVariantId: "not-a-uuid",
      quantity: 0,
    });
    expect(await validate(dto)).not.toHaveLength(0);
  });

  it("returns integer-kobo guest cart totals and availability", async () => {
    const prisma = {
      listingVariant: {
        findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValue(makeVariant()),
      },
      $queryRaw: jest.fn<(...args: unknown[]) => Promise<unknown>>()
        .mockResolvedValue([{ availableQuantity: 5n }]),
    };
    const storage = { getPublicUrl: jest.fn((key: string) => key) };
    const service = new CartService(
      prisma as unknown as PrismaService,
      storage as unknown as R2StorageService,
    );

    const cart = await service.validateGuestCart({
      items: [{ listingVariantId: VARIANT_ID, quantity: 2 }],
    });

    expect(cart.subtotalKobo).toBe("240000");
    expect(cart.itemCount).toBe(2);
    expect(cart.items[0]).toMatchObject({
      listingVariantId: VARIANT_ID,
      currentUnitPriceKobo: "120000",
      lineTotalKobo: "240000",
      availabilityStatus: "AVAILABLE",
    });
  });
});

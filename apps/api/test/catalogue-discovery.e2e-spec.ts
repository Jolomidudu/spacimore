import { jest } from "@jest/globals";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../src/database/prisma.service.js";
import { R2StorageService } from "../src/storage/r2-storage.service.js";
import { PublicCatalogueService } from "../src/catalogue/public-catalogue.service.js";
import { ProductDiscoveryQueryDto } from "../src/catalogue/dto/discovery.dto.js";
import {
  AttributeDataType,
  AttributeStatus,
  BrandStatus,
  CatalogModerationStatus,
  CategoryStatus,
  EntityStatus,
  ListingModerationStatus,
  MediaModerationStatus,
  StoreStatus,
  VendorStatus,
} from "../src/generated/prisma/client.js";

const PRODUCT_ID = "123e4567-e89b-42d3-a456-426614174000";
const CATEGORY_ID = "123e4567-e89b-42d3-a456-426614174001";
const BRAND_ID = "123e4567-e89b-42d3-a456-426614174002";
const OFFER_ID = "123e4567-e89b-42d3-a456-426614174003";
const VARIANT_ID = "123e4567-e89b-42d3-a456-426614174004";

function makeService(overrides: Record<string, unknown> = {}) {
  const prisma = {
    $queryRaw: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    catalogProduct: {
      findMany: jest.fn<(...args: unknown[]) => Promise<unknown[]>>(),
      findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    category: {
      findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      findMany: jest.fn<(...args: unknown[]) => Promise<unknown[]>>(),
    },
    brand: { findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>() },
    attributeDefinition: {
      findMany: jest.fn<(...args: unknown[]) => Promise<unknown[]>>(),
    },
    listingVariant: {
      findMany: jest.fn<(...args: unknown[]) => Promise<unknown[]>>(),
    },
    inventoryBalance: {
      groupBy: jest.fn<(...args: unknown[]) => Promise<unknown[]>>(),
    },
    ...overrides,
  };
  const storage = {
    getPublicUrl: jest.fn((key: string) => `https://assets.example/${key}`),
  };
  return {
    service: new PublicCatalogueService(
      prisma as unknown as PrismaService,
      storage as unknown as R2StorageService,
    ),
    prisma,
    storage,
  };
}

describe("Public marketplace catalogue", () => {
  it("returns paginated product cards with integer-kobo strings and public media URLs", async () => {
    const { service, prisma, storage } = makeService();
    prisma.$queryRaw
      .mockResolvedValueOnce([{
        id: PRODUCT_ID,
        minimumPriceKobo: 135000n,
        maximumPriceKobo: 210000n,
        hasStock: true,
        variantCount: 2,
        thumbnailObjectKey: "catalog-products/phone/front.webp",
      }])
      .mockResolvedValueOnce([{ total: 15n }]);
    prisma.catalogProduct.findMany.mockResolvedValue([{
      id: PRODUCT_ID,
      name: "Phone",
      slug: "phone",
      shortDescription: "A phone",
      category: { name: "Electronics", slug: "electronics" },
      brand: { name: "Acme", slug: "acme" },
    }]);

    await expect(service.listProducts({
      page: 2,
      limit: 1,
      search: undefined,
      q: undefined,
      category: undefined,
      brand: undefined,
      minPriceKobo: undefined,
      maxPriceKobo: undefined,
      availability: undefined,
      attribute: undefined,
      sort: "price_asc",
      includeDescendants: true,
    })).resolves.toEqual({
      items: [{
        id: PRODUCT_ID,
        name: "Phone",
        slug: "phone",
        shortDescription: "A phone",
        category: { name: "Electronics", slug: "electronics" },
        brand: { name: "Acme", slug: "acme" },
        imageUrl: "https://assets.example/catalog-products/phone/front.webp",
        price: { minimumKobo: "135000", maximumKobo: "210000", currency: "NGN" },
        availability: { inStock: true },
        purchasable: true,
        variants: { count: 2 },
      }],
      page: 2,
      limit: 1,
      total: 15,
    });
    expect(storage.getPublicUrl).toHaveBeenCalledWith("catalog-products/phone/front.webp");
    expect(prisma.catalogProduct.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: [PRODUCT_ID] } },
      select: expect.not.objectContaining({ gtin: true, mpn: true }),
    }));
  });

  it("requires a search term and builds bounded PostgreSQL search", async () => {
    const { service, prisma } = makeService();
    await expect(service.searchProducts({
      page: 1,
      limit: 20,
      q: "   ",
      sort: "newest",
      includeDescendants: true,
    })).rejects.toThrow("The q search parameter is required.");

    prisma.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ total: 0n }]);
    await service.searchProducts({
      page: 1,
      limit: 20,
      q: " phone ",
      sort: "newest",
      includeDescendants: true,
    });
    const sql = (prisma.$queryRaw.mock.calls[0][0] as { sql: string }).sql;
    expect(sql).toContain("POSITION");
    expect(sql).toContain("cp.description");
    expect(sql).not.toContain("vendor_sku");
  });

  it("limits offer and stock aggregation to the bounded product page", async () => {
    const { service, prisma } = makeService();
    prisma.$queryRaw
      .mockResolvedValueOnce([{
        id: PRODUCT_ID,
        minimumPriceKobo: null,
        maximumPriceKobo: null,
        hasStock: null,
        variantCount: 0,
        thumbnailObjectKey: null,
      }])
      .mockResolvedValueOnce([{ total: 1n }])
      .mockResolvedValueOnce([{
        id: PRODUCT_ID,
        minimumPriceKobo: 2500n,
        maximumPriceKobo: 2500n,
        hasStock: true,
        variantCount: 0,
        thumbnailObjectKey: "listing-media/item.webp",
      }]);
    prisma.catalogProduct.findMany.mockResolvedValue([{
      id: PRODUCT_ID,
      name: "Item",
      slug: "item",
      shortDescription: null,
      category: { name: "Home", slug: "home" },
      brand: null,
    }]);

    const result = await service.listProducts({
      page: 1,
      limit: 5,
      sort: "name_asc",
      includeDescendants: true,
    });

    expect(result.items[0].price).toEqual({
      minimumKobo: "2500",
      maximumKobo: "2500",
      currency: "NGN",
    });
    const pageSql = (prisma.$queryRaw.mock.calls[0][0] as { sql: string }).sql;
    const summarySql = (prisma.$queryRaw.mock.calls[2][0] as { sql: string }).sql;
    expect(pageSql).not.toContain("public_offer_rows");
    expect(summarySql).toContain("pl.catalog_product_id IN");
    expect(summarySql).toContain("inventory_balances");
  });

  it("combines category descendants, brand, price, stock and normalized attributes", async () => {
    const { service, prisma } = makeService();
    prisma.category.findFirst.mockResolvedValue({ id: CATEGORY_ID });
    prisma.category.findMany.mockResolvedValue([
      { id: CATEGORY_ID, parentId: null },
      { id: "123e4567-e89b-42d3-a456-426614174005", parentId: CATEGORY_ID },
    ]);
    prisma.brand.findFirst.mockResolvedValue({ id: BRAND_ID });
    prisma.attributeDefinition.findMany.mockResolvedValue([{
      code: "colour",
      dataType: AttributeDataType.TEXT,
    }]);
    prisma.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ total: 0n }]);

    await service.listProducts({
      page: 1,
      limit: 10,
      category: "electronics",
      brand: "acme",
      minPriceKobo: "100",
      maxPriceKobo: "500",
      availability: "IN_STOCK",
      attribute: ["colour=blue"],
      sort: "price_desc",
      includeDescendants: true,
    });

    expect(prisma.category.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { slug: "electronics", status: CategoryStatus.ACTIVE, isVisible: true },
    }));
    expect(prisma.brand.findFirst).toHaveBeenCalledWith({
      where: { slug: "acme", status: BrandStatus.ACTIVE },
      select: { id: true },
    });
    const sql = (prisma.$queryRaw.mock.calls[0][0] as { sql: string }).sql;
    expect(sql).toContain("cp.category_id IN");
    expect(sql).toContain("cp.brand_id =");
    expect(sql).toContain("base_price_kobo >=");
    expect(sql).toContain("COALESCE(os.has_stock, FALSE) = TRUE");
    expect(sql).toContain("os.minimum_price_kobo DESC NULLS LAST");
    expect(sql).toContain("category_attributes");
    expect(sql).toContain("pl.moderation_status = 'APPROVED'");
    expect(sql).toContain("pl.publication_status = 'ACTIVE'");
    expect(sql).toContain("s.vendor_id = pl.vendor_id");
    expect(sql).toContain("v.status = 'APPROVED'");
    expect(prisma.attributeDefinition.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: AttributeStatus.ACTIVE }),
    }));
  });

  it("rejects inverted and out-of-range price filters before querying", async () => {
    const { service, prisma } = makeService();
    await expect(service.listProducts({
      page: 1,
      limit: 20,
      minPriceKobo: "200",
      maxPriceKobo: "100",
      sort: "newest",
      includeDescendants: true,
    })).rejects.toThrow("minPriceKobo cannot exceed maxPriceKobo.");

    await expect(service.listProducts({
      page: 1,
      limit: 20,
      maxPriceKobo: "9999999999999999999",
      sort: "newest",
      includeDescendants: true,
    })).rejects.toThrow("maxPriceKobo exceeds the supported range.");
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it("returns only eligible offers, safe store fields and availability without exact stock", async () => {
    const { service, prisma, storage } = makeService();
    prisma.catalogProduct.findFirst.mockResolvedValue({
      id: PRODUCT_ID,
      name: "Phone",
      slug: "phone",
      shortDescription: "A phone",
      description: "Product description",
      category: { id: CATEGORY_ID, name: "Electronics", slug: "electronics", description: null },
      brand: { id: BRAND_ID, name: "Acme", slug: "acme", description: null },
      media: [{
        id: "canonical-media",
        variantId: null,
        objectKey: "catalog-products/phone/front.webp",
        altText: "Front",
        position: 0,
        isPrimary: true,
      }],
      attributeValues: [{
        textValue: "Black",
        numberValue: null,
        booleanValue: null,
        singleOption: null,
        multiOptions: [],
        attribute: {
          code: "colour",
          name: "Colour",
          dataType: AttributeDataType.TEXT,
          unitCode: null,
          categoryLinks: [{ categoryId: CATEGORY_ID, searchable: true }],
        },
      }],
      variants: [{
        id: VARIANT_ID,
        optionValues: [{
          variation: { code: "colour", name: "Colour" },
          option: { code: "black", label: "Black" },
        }],
      }],
    });
    prisma.listingVariant.findMany.mockResolvedValue([{
      id: OFFER_ID,
      storeId: "store-id",
      vendorId: "vendor-id",
      basePriceKobo: 135000n,
      salePriceKobo: 100n,
      catalogVariant: {
        id: VARIANT_ID,
        optionValues: [{
          variation: { code: "colour", name: "Colour" },
          option: { code: "black", label: "Black" },
        }],
      },
      listing: {
        titleOverride: "Phone black",
        media: [{ objectKey: "listing-media/phone.webp", altText: "Phone" }],
        store: {
          id: "store-id",
          vendorId: "vendor-id",
          name: "Acme Store",
          slug: "acme-store",
          description: "Official shop",
        },
      },
    }]);
    prisma.$queryRaw
      .mockResolvedValueOnce([{
        minimumPriceKobo: 135000n,
        maximumPriceKobo: 135000n,
        hasStock: false,
      }])
      .mockResolvedValueOnce([{ listingVariantId: OFFER_ID, availableQuantity: 0n }]);

    const result = await service.getProductBySlug("phone");
    expect(result.price).toEqual({
      minimumKobo: "135000",
      maximumKobo: "135000",
      currency: "NGN",
    });
    expect(result.purchasable).toBe(false);
    expect(result.media[0]).toEqual(expect.objectContaining({
      url: "https://assets.example/catalog-products/phone/front.webp",
    }));
    expect(result.media[0]).not.toHaveProperty("objectKey");
    expect(result.variants[0].options[0].option.label).toBe("Black");
    expect(result.attributes[0].value).toBe("Black");
    expect(result.offers[0]).toEqual(expect.objectContaining({
      id: OFFER_ID,
      price: { amountKobo: "135000", currency: "NGN" },
      purchasable: false,
      store: { id: "store-id", name: "Acme Store", slug: "acme-store", description: "Official shop" },
    }));
    expect(result.offers[0].image).not.toHaveProperty("objectKey");
    const serialized = JSON.stringify(result);
    for (const privateField of [
      "vendorSku",
      "salePrice",
      "availableQuantity",
      "moderationStatus",
      "uploadedByUserId",
      "vendorId",
      "contactPhone",
      "address",
      "audit",
      "payout",
    ]) {
      expect(serialized).not.toContain(privateField);
    }
    const stockSql = prisma.$queryRaw.mock.calls
      .map((call) => (call[0] as { sql: string }).sql)
      .find((sql) => sql.includes("inventory_balances"));
    expect(stockSql).toBeDefined();
    expect(stockSql).toContain("il.store_id = lv.store_id");

    const offerWhere = prisma.listingVariant.findMany.mock.calls[0][0] as {
      where: {
        status: EntityStatus;
        listing: {
          moderationStatus: ListingModerationStatus;
          publicationStatus: EntityStatus;
          isActive: boolean;
          vendor: { status: VendorStatus };
          store: { status: StoreStatus; vendor: { status: VendorStatus } };
          catalogProduct: {
            moderationStatus: CatalogModerationStatus;
            publicationStatus: EntityStatus;
            category: { status: CategoryStatus };
          };
        };
      };
    };
    expect(offerWhere.where).toEqual(expect.objectContaining({
      status: EntityStatus.ACTIVE,
      listing: expect.objectContaining({
        moderationStatus: ListingModerationStatus.APPROVED,
        publicationStatus: EntityStatus.ACTIVE,
        isActive: true,
        vendor: { status: VendorStatus.APPROVED },
        store: { status: StoreStatus.ACTIVE, vendor: { status: VendorStatus.APPROVED } },
        catalogProduct: expect.objectContaining({
          moderationStatus: CatalogModerationStatus.APPROVED,
          publicationStatus: EntityStatus.ACTIVE,
          category: { status: CategoryStatus.ACTIVE, isVisible: true },
        }),
      }),
    }));
    expect(storage.getPublicUrl).toHaveBeenCalledWith("listing-media/phone.webp");
  });

  it("does not make a product purchasable when it has no eligible offers", async () => {
    const { service, prisma } = makeService();
    prisma.catalogProduct.findFirst.mockResolvedValue({
      id: PRODUCT_ID,
      name: "No offer",
      slug: "no-offer",
      shortDescription: null,
      description: null,
      category: { id: CATEGORY_ID, name: "Category", slug: "category", description: null },
      brand: null,
      media: [],
      attributeValues: [],
      variants: [],
    });
    prisma.listingVariant.findMany.mockResolvedValue([]);
    prisma.$queryRaw.mockResolvedValue([{
      minimumPriceKobo: null,
      maximumPriceKobo: null,
      hasStock: null,
    }]);

    const result = await service.getProductBySlug("no-offer");
    expect(result.price).toBeNull();
    expect(result.purchasable).toBe(false);
    expect(result.offers).toEqual([]);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it("hides ineligible canonical products and rejects invalid discovery parameters", async () => {
    const { service, prisma } = makeService();
    prisma.catalogProduct.findFirst.mockResolvedValue(null);
    await expect(service.getProductBySlug("suspended-product")).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.catalogProduct.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        moderationStatus: CatalogModerationStatus.APPROVED,
        publicationStatus: EntityStatus.ACTIVE,
        isSearchable: true,
      }),
    }));

    const invalid = plainToInstance(ProductDiscoveryQueryDto, {
      page: "0",
      limit: "101",
      minPriceKobo: "-1",
      sort: "random",
    });
    const errors = await validate(invalid);
    expect(errors.map((error) => error.property)).toEqual(expect.arrayContaining([
      "page",
      "limit",
      "minPriceKobo",
      "sort",
    ]));
  });

  it("selects only approved images and the fields needed to construct public URLs", async () => {
    const { service, prisma } = makeService();
    prisma.catalogProduct.findFirst.mockResolvedValue(null);
    await expect(service.getProductBySlug("hidden")).rejects.toBeInstanceOf(NotFoundException);
    const args = prisma.catalogProduct.findFirst.mock.calls[0][0] as {
      select: { media: { where: Record<string, unknown>; select: Record<string, unknown> } };
    };
    expect(args.select.media.where).toEqual({
      mediaType: "IMAGE",
      moderationStatus: MediaModerationStatus.APPROVED,
    });
    expect(Object.keys(args.select.media.select)).toEqual([
      "id",
      "variantId",
      "objectKey",
      "altText",
      "position",
      "isPrimary",
    ]);
  });
});

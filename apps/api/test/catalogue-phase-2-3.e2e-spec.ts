import { jest } from "@jest/globals";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { CatalogueService } from "../src/catalogue/catalogue.service.js";
import {
  AttributeDataType,
  AttributeStatus,
  BrandStatus,
  CategoryStatus,
} from "../src/generated/prisma/client.js";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
const CATEGORY_ID = "123e4567-e89b-42d3-a456-426614174001";
const PARENT_ID = "123e4567-e89b-42d3-a456-426614174002";
const ATTRIBUTE_ID = "123e4567-e89b-42d3-a456-426614174003";

function asyncMock() {
  return jest.fn<(...args: unknown[]) => Promise<unknown>>();
}

describe("Phase 2.3 catalogue taxonomy", () => {
  it("creates a category transactionally and records an audit event", async () => {
    const transaction = {
      category: { create: asyncMock().mockResolvedValue({ id: CATEGORY_ID, slug: "electronics" }) },
    };
    const prisma = {
      category: {
        findUnique: asyncMock().mockResolvedValue(null),
      },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const service = new CatalogueService(prisma as unknown as PrismaService, audit as unknown as AuditLogService);

    await expect(service.createCategory(USER_ID, {
      name: "Electronics",
      slug: "electronics",
      status: CategoryStatus.ACTIVE,
    })).resolves.toEqual({ id: CATEGORY_ID, slug: "electronics" });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CATALOGUE.CATEGORY_CREATED", targetId: CATEGORY_ID }),
      transaction,
    );
  });

  it("rejects assigning a category as its own parent", async () => {
    const prisma = {
      category: { findUnique: asyncMock().mockResolvedValue({ id: CATEGORY_ID, depth: 0, fullPath: "" }) },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.updateCategory(USER_ID, CATEGORY_ID, { parentId: CATEGORY_ID }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects hierarchy cycles when a descendant is selected as parent", async () => {
    const prisma = {
      category: {
        findUnique: jest.fn(async (args: { where: { id: string } }) =>
          args.where.id === PARENT_ID
            ? { id: PARENT_ID, depth: 1, fullPath: "root/child", parentId: CATEGORY_ID }
            : { id: CATEGORY_ID, depth: 0, fullPath: "root", parentId: null },
        ),
      },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.updateCategory(USER_ID, CATEGORY_ID, { parentId: PARENT_ID }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it("blocks category deletion with child categories", async () => {
    const prisma = {
      category: {
        findUnique: asyncMock().mockResolvedValue({ id: CATEGORY_ID }),
        count: asyncMock().mockResolvedValue(1),
      },
      catalogProduct: { count: asyncMock().mockResolvedValue(0) },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.deleteCategory(USER_ID, CATEGORY_ID)).rejects.toBeInstanceOf(ConflictException);
  });

  it("creates brands and rejects duplicate slugs", async () => {
    const prisma = {
      brand: {
        findUnique: asyncMock()
          .mockResolvedValueOnce({ id: "existing-brand" })
          .mockResolvedValueOnce(null),
      },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.createBrand(USER_ID, { name: "Samsung", slug: "samsung", status: BrandStatus.ACTIVE }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("public brand retrieval hides inactive brands", async () => {
    const prisma = {
      brand: { findFirst: asyncMock().mockResolvedValue(null) },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.publicBrandBySlug("hidden-brand")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("blocks attribute data type changes after catalogue values exist", async () => {
    const prisma = {
      attributeDefinition: {
        findUnique: asyncMock().mockResolvedValue({
          id: ATTRIBUTE_ID,
          dataType: AttributeDataType.TEXT,
          unitCode: null,
          status: AttributeStatus.ACTIVE,
          options: [],
        }),
      },
      catalogProductAttributeValue: { count: asyncMock().mockResolvedValue(1) },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.updateAttribute(USER_ID, ATTRIBUTE_ID, { dataType: AttributeDataType.NUMBER }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("rejects attribute options for non-select definitions", async () => {
    const prisma = {
      attributeDefinition: {
        findUnique: asyncMock().mockResolvedValue({
          id: ATTRIBUTE_ID,
          dataType: AttributeDataType.TEXT,
          status: AttributeStatus.ACTIVE,
          options: [],
        }),
      },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.createAttributeOption(USER_ID, ATTRIBUTE_ID, { code: "red", label: "Red" }))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});

describe("Phase 2.4 canonical catalogue products", () => {
  it("rejects duplicate catalogue product slugs", async () => {
    const prisma = {
      catalogProduct: {
        findUnique: asyncMock().mockResolvedValue({ id: "existing-product" }),
      },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.createCatalogProduct(USER_ID, {
      name: "Samsung Galaxy",
      slug: "samsung-galaxy",
      categoryId: CATEGORY_ID,
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it("rejects invalid catalogue categories", async () => {
    const prisma = {
      catalogProduct: { findUnique: asyncMock().mockResolvedValue(null) },
      category: { findUnique: asyncMock().mockResolvedValue(null) },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.createCatalogProduct(USER_ID, {
      name: "Samsung Galaxy",
      slug: "samsung-galaxy",
      categoryId: CATEGORY_ID,
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects variant retrieval through another product", async () => {
    const prisma = {
      catalogProductVariant: {
        findFirst: asyncMock().mockResolvedValue(null),
      },
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.getCatalogVariant(CATEGORY_ID, ATTRIBUTE_ID))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it("rejects duplicate variant combinations", async () => {
    const transaction = {
      categoryVariationRule: {
        findMany: asyncMock().mockResolvedValue([{
          variationId: ATTRIBUTE_ID,
          required: true,
          variation: {
            status: "ACTIVE",
            options: [{ id: PARENT_ID, isActive: true }],
          },
        }]),
      },
      catalogProductVariant: {
        findFirst: asyncMock().mockResolvedValue({ id: ATTRIBUTE_ID }),
      },
    };
    const prisma = {
      catalogProduct: {
        findUnique: asyncMock().mockResolvedValue({
          id: CATEGORY_ID,
          categoryId: PARENT_ID,
          moderationStatus: "DRAFT",
          publicationStatus: "INACTIVE",
        }),
      },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const service = new CatalogueService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.createCatalogVariant(USER_ID, CATEGORY_ID, {
      options: [{ variationId: ATTRIBUTE_ID, optionId: PARENT_ID }],
    })).rejects.toBeInstanceOf(ConflictException);
  });
});

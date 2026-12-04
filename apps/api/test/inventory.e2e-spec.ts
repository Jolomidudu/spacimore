import { describe, expect, jest, test } from "@jest/globals";
import {
  CatalogModerationStatus,
  EntityStatus,
  InventoryMovementType,
  ListingModerationStatus,
  StoreMembershipRole,
  StoreMembershipStatus,
  StoreStatus,
  VendorStatus,
} from "../src/generated/prisma/client.js";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { REQUIRED_PERMISSION } from "../src/identity/security/permission.decorator.js";
import { AdminInventoryController } from "../src/inventory/inventory.controller.js";
import {
  InventoryAdjustmentType,
  InventoryStockStatus,
} from "../src/inventory/dto/inventory.dto.js";
import {
  getInventoryStockStatus,
  InventoryService,
} from "../src/inventory/inventory.service.js";

const userId = "10000000-0000-4000-8000-000000000001";
const storeId = "20000000-0000-4000-8000-000000000001";
const variantId = "30000000-0000-4000-8000-000000000001";
const locationId = "40000000-0000-4000-8000-000000000001";
const balanceId = "50000000-0000-4000-8000-000000000001";

function eligibleVariant() {
  return {
    id: variantId,
    status: EntityStatus.ACTIVE,
    catalogVariant: null,
    listing: {
      moderationStatus: ListingModerationStatus.APPROVED,
      publicationStatus: EntityStatus.ACTIVE,
      isActive: true,
      store: {
        status: StoreStatus.ACTIVE,
        vendor: { status: VendorStatus.APPROVED },
      },
      catalogProduct: {
        moderationStatus: CatalogModerationStatus.APPROVED,
        publicationStatus: EntityStatus.ACTIVE,
        isSearchable: true,
      },
    },
  };
}

function activeStore(ownerUserId = userId) {
  return {
    id: storeId,
    ownerUserId,
    status: StoreStatus.ACTIVE,
    vendor: { status: VendorStatus.APPROVED },
  };
}

function makeService(
  prisma: Record<string, unknown>,
  audit: Record<string, unknown> = {
    record: jest.fn(async () => undefined),
  },
) {
  return new InventoryService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditLogService,
  );
}

describe("InventoryService", () => {
  test("computes available, low-stock, and out-of-stock status", () => {
    expect(getInventoryStockStatus(8, 2, 5)).toEqual({
      availableQuantity: 6,
      stockStatus: InventoryStockStatus.IN_STOCK,
    });
    expect(getInventoryStockStatus(8, 3, 5).stockStatus).toBe(
      InventoryStockStatus.LOW_STOCK,
    );
    expect(getInventoryStockStatus(3, 3, 5).stockStatus).toBe(
      InventoryStockStatus.OUT_OF_STOCK,
    );
    expect(getInventoryStockStatus(2, 0, 0).stockStatus).toBe(
      InventoryStockStatus.IN_STOCK,
    );
  });

  test("denies inventory reads for a revoked cross-store member", async () => {
    const inventoryLocation = { findMany: jest.fn() };
    const service = makeService({
      store: { findUnique: jest.fn(async () => activeStore("owner")) },
      storeMembership: {
        findUnique: jest.fn(async () => ({
          status: StoreMembershipStatus.REVOKED,
        })),
      },
      inventoryLocation,
    });

    await expect(service.listLocations(userId, storeId)).rejects.toThrow(
      "You cannot access this store's inventory.",
    );
    expect(inventoryLocation.findMany).not.toHaveBeenCalled();
  });

  test("does not allow a store member to update another store's location", async () => {
    const inventoryLocation = {
      findFirst: jest.fn(async (args: unknown) => {
        void args;
        return null;
      }),
    };
    const prisma = {
      store: { findUnique: jest.fn(async () => activeStore()) },
      inventoryLocation,
      $transaction: jest.fn(),
    };
    const service = makeService(prisma);

    await expect(
      service.updateLocation(userId, storeId, locationId, "Main"),
    ).rejects.toThrow("Inventory location not found.");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  test("filters and paginates vendor inventory with computed stock status", async () => {
    const $queryRaw = jest
      .fn<(...args: unknown[]) => Promise<unknown[]>>()
      .mockResolvedValueOnce([{ id: balanceId }])
      .mockResolvedValueOnce([{ total: 1n }]);
    const balance = {
      id: balanceId,
      onHandQuantity: 8,
      reservedQuantity: 3,
      lowStockThreshold: 5,
    };
    const inventoryBalance = {
      findMany: jest.fn(async (args: unknown) => {
        void args;
        return [balance];
      }),
    };
    const service = makeService({
      store: { findUnique: jest.fn(async () => activeStore()) },
      $queryRaw,
      inventoryBalance,
    });

    const result = await service.listInventory(userId, storeId, {
      page: 2,
      limit: 1,
      stockStatus: InventoryStockStatus.LOW_STOCK,
    });

    expect(result).toMatchObject({
      total: 1,
      page: 2,
      limit: 1,
      items: [
        {
          availableQuantity: 5,
          stockStatus: InventoryStockStatus.LOW_STOCK,
        },
      ],
    });
    expect($queryRaw).toHaveBeenCalledTimes(2);
    expect(inventoryBalance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: [balanceId] } } }),
    );
  });

  test("initializes zero stock with a movement and audit in one transaction", async () => {
    const balance = {
      id: balanceId,
      inventoryLocationId: locationId,
      listingVariantId: variantId,
      onHandQuantity: 0,
      reservedQuantity: 0,
      lowStockThreshold: 0,
    };
    const movement = {
      id: "60000000-0000-4000-8000-000000000001",
      inventoryLocationId: locationId,
      listingVariantId: variantId,
      movementType: InventoryMovementType.RECEIPT,
      quantityDelta: 0,
      onHandBefore: 0,
      onHandAfter: 0,
      reason: "Opening count",
    };
    const tx = {
      $queryRaw: jest.fn(async (query: { sql: string }) => {
        void query;
        return [];
      }),
      inventoryLocation: {
        findFirst: jest.fn(async () => ({ id: locationId, status: EntityStatus.ACTIVE })),
      },
      listingVariant: {
        findFirst: jest.fn(async () => eligibleVariant()),
      },
      inventoryBalance: {
        findUnique: jest.fn(async () => null),
        create: jest.fn(async (args: unknown) => {
          void args;
          return balance;
        }),
      },
      inventoryMovement: {
        create: jest.fn(async (args: unknown) => {
          void args;
          return movement;
        }),
      },
    };
    const audit = {
      record: jest.fn(async (event: unknown, transaction?: unknown) => {
        void event;
        void transaction;
      }),
    };
    const prisma = {
      store: { findUnique: jest.fn(async () => activeStore()) },
      inventoryLocation: {
        findFirst: jest.fn(async () => ({ id: locationId })),
      },
      listingVariant: { findFirst: jest.fn(async () => ({ id: variantId })) },
      $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) =>
        work(tx),
      ),
    };
    const service = makeService(prisma, audit);

    const result = await service.initializeStock(
      userId,
      storeId,
      variantId,
      locationId,
      { quantity: 0, reason: "Opening count" },
    );

    expect(result).toMatchObject({ balance, movement });
    expect(tx.inventoryBalance.create).toHaveBeenCalledTimes(1);
    expect(tx.inventoryMovement.create).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "VENDOR.INVENTORY_INITIAL_STOCK_SET",
      }),
      tx,
    );
    expect(tx.inventoryBalance.create.mock.invocationCallOrder[0]).toBeLessThan(
      tx.inventoryMovement.create.mock.invocationCallOrder[0],
    );
  });

  test("records a positive adjustment atomically after locking the balance", async () => {
    const balance = {
      id: balanceId,
      inventoryLocationId: locationId,
      listingVariantId: variantId,
      onHandQuantity: 4,
      reservedQuantity: 0,
      lowStockThreshold: 0,
    };
    const updatedBalance = { ...balance, onHandQuantity: 7 };
    const movement = {
      id: "60000000-0000-4000-8000-000000000001",
      inventoryLocationId: locationId,
      listingVariantId: variantId,
      movementType: InventoryMovementType.RECEIPT,
      quantityDelta: 3,
      onHandBefore: 4,
      onHandAfter: 7,
      reason: "Restock",
    };
    const tx = {
      $queryRaw: jest.fn(async (query: { sql: string }) => {
        void query;
        return [];
      }),
      inventoryLocation: {
        findFirst: jest.fn(async () => ({ id: locationId, status: EntityStatus.ACTIVE })),
      },
      listingVariant: {
        findFirst: jest.fn(async () => eligibleVariant()),
      },
      inventoryBalance: {
        findUnique: jest.fn(async () => balance),
        update: jest.fn(async (args: unknown) => {
          void args;
          return updatedBalance;
        }),
      },
      inventoryMovement: {
        create: jest.fn(async (args: unknown) => {
          void args;
          return movement;
        }),
      },
    };
    const audit = {
      record: jest.fn(async (event: unknown, transaction?: unknown) => {
        void event;
        void transaction;
      }),
    };
    const prisma = {
      store: { findUnique: jest.fn(async () => activeStore()) },
      inventoryLocation: {
        findFirst: jest.fn(async () => ({ id: locationId })),
      },
      listingVariant: { findFirst: jest.fn(async () => ({ id: variantId })) },
      $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) =>
        work(tx),
      ),
    };
    const service = makeService(prisma, audit);

    await service.adjustStock(userId, storeId, variantId, locationId, {
      adjustmentType: InventoryAdjustmentType.INCREASE,
      quantity: 3,
      reason: "Restock",
    });

    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.$queryRaw.mock.calls[0]?.[0].sql).toContain("FOR SHARE");
    expect(tx.$queryRaw.mock.calls[1]?.[0].sql).toContain("FOR UPDATE");
    expect(tx.inventoryBalance.update).toHaveBeenCalledWith({
      where: { id: balanceId },
      data: { onHandQuantity: 7 },
    });
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          quantityDelta: 3,
          onHandBefore: 4,
          onHandAfter: 7,
        }),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "VENDOR.INVENTORY_STOCK_INCREASED",
      }),
      tx,
    );
  });

  test("scopes movement history to the store and applies pagination filters", async () => {
    const inventoryMovement = {
      findMany: jest.fn(async (args: unknown) => {
        void args;
        return [];
      }),
      count: jest.fn(async (args: unknown) => {
        void args;
        return 0;
      }),
    };
    const prisma = {
      store: { findUnique: jest.fn(async () => activeStore()) },
      inventoryMovement,
      $transaction: jest.fn(
        async (operations: Promise<unknown>[]) => Promise.all(operations),
      ),
    };
    const service = makeService(prisma);

    await service.listMovements(userId, storeId, {
      page: 3,
      limit: 10,
      listingVariantId: variantId,
    });

    expect(inventoryMovement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 20,
        take: 10,
        where: {
          inventoryLocation: { storeId },
          listingVariantId: variantId,
        },
      }),
    );
  });

  test("prevents a manager from making an absolute adjustment", async () => {
    const prisma = {
      store: { findUnique: jest.fn(async () => activeStore("owner")) },
      storeMembership: {
        findUnique: jest.fn(async () => ({
          status: StoreMembershipStatus.ACTIVE,
          role: StoreMembershipRole.MANAGER,
        })),
      },
      $transaction: jest.fn(),
    };
    const service = makeService(prisma);

    await expect(
      service.adjustStock(userId, storeId, variantId, locationId, {
        adjustmentType: InventoryAdjustmentType.SET,
        quantity: 10,
        reason: "Cycle count",
      }),
    ).rejects.toThrow("Only the store owner can set an absolute stock quantity.");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  test("rejects a decrease that would make stock negative without writing", async () => {
    const balance = {
      id: balanceId,
      inventoryLocationId: locationId,
      listingVariantId: variantId,
      onHandQuantity: 1,
      reservedQuantity: 0,
      lowStockThreshold: 0,
    };
    const tx = {
      $queryRaw: jest.fn(async () => []),
      inventoryLocation: {
        findFirst: jest.fn(async () => ({ id: locationId, status: EntityStatus.ACTIVE })),
      },
      listingVariant: {
        findFirst: jest.fn(async () => eligibleVariant()),
      },
      inventoryBalance: {
        findUnique: jest.fn(async () => balance),
        update: jest.fn(),
      },
      inventoryMovement: { create: jest.fn() },
    };
    const prisma = {
      store: { findUnique: jest.fn(async () => activeStore()) },
      inventoryLocation: {
        findFirst: jest.fn(async () => ({ id: locationId })),
      },
      listingVariant: { findFirst: jest.fn(async () => ({ id: variantId })) },
      $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) =>
        work(tx),
      ),
    };
    const service = makeService(prisma);

    await expect(
      service.adjustStock(userId, storeId, variantId, locationId, {
        adjustmentType: InventoryAdjustmentType.DECREASE,
        quantity: 2,
        reason: "Damaged stock",
      }),
    ).rejects.toThrow("Stock cannot become negative.");
    expect(tx.inventoryBalance.update).not.toHaveBeenCalled();
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
  });

  test("does not adjust inventory for an inactive listing variant", async () => {
    const tx = {
      $queryRaw: jest.fn(async () => []),
      inventoryLocation: {
        findFirst: jest.fn(async () => ({
          id: locationId,
          status: EntityStatus.ACTIVE,
        })),
      },
      listingVariant: {
        findFirst: jest.fn(async () => ({
          ...eligibleVariant(),
          status: EntityStatus.INACTIVE,
        })),
      },
      inventoryBalance: {
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      inventoryMovement: { create: jest.fn() },
    };
    const prisma = {
      store: { findUnique: jest.fn(async () => activeStore()) },
      inventoryLocation: {
        findFirst: jest.fn(async () => ({ id: locationId })),
      },
      listingVariant: { findFirst: jest.fn(async () => ({ id: variantId })) },
      $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) =>
        work(tx),
      ),
    };
    const service = makeService(prisma);

    await expect(
      service.adjustStock(userId, storeId, variantId, locationId, {
        adjustmentType: InventoryAdjustmentType.INCREASE,
        quantity: 1,
        reason: "Restock",
      }),
    ).rejects.toThrow(
      "Inventory can only be changed for an eligible active listing variant.",
    );
    expect(tx.inventoryBalance.update).not.toHaveBeenCalled();
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
  });

  test("uses the existing catalogue-management permission for admin inventory", () => {
    expect(
      Reflect.getMetadata(
        REQUIRED_PERMISSION,
        AdminInventoryController.prototype.listInventory,
      ),
    ).toBe("CATALOGUE_MANAGE");
    expect(
      Reflect.getMetadata(
        REQUIRED_PERMISSION,
        AdminInventoryController.prototype.listMovements,
      ),
    ).toBe("CATALOGUE_MANAGE");
  });
});

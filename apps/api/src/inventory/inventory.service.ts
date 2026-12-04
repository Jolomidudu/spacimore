import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  CatalogModerationStatus,
  EntityStatus,
  InventoryMovementSourceType,
  InventoryMovementType,
  ListingModerationStatus,
  Prisma,
  StoreMembershipRole,
  StoreMembershipStatus,
  StoreStatus,
  VendorStatus,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import {
  InventoryAdjustmentType,
  InventoryStockStatus,
  type AdjustStockDto,
  type InitializeStockDto,
  type InventoryListQueryDto,
  type InventoryMovementQueryDto,
} from "./dto/inventory.dto.js";

type StoreWithVendor = Prisma.StoreGetPayload<{ include: { vendor: true } }>;

export function getInventoryStockStatus(
  onHandQuantity: number,
  reservedQuantity: number,
  lowStockThreshold: number,
) {
  const availableQuantity = onHandQuantity - reservedQuantity;
  const stockStatus =
    availableQuantity <= 0
      ? InventoryStockStatus.OUT_OF_STOCK
      : availableQuantity <= lowStockThreshold
        ? InventoryStockStatus.LOW_STOCK
        : InventoryStockStatus.IN_STOCK;
  return { availableQuantity, stockStatus };
}

const BALANCE_INCLUDE = {
  inventoryLocation: {
    select: { id: true, name: true, status: true, storeId: true },
  },
  listingVariant: {
    include: {
      listing: {
        select: {
          id: true,
          titleOverride: true,
          moderationStatus: true,
          publicationStatus: true,
          isActive: true,
          catalogProduct: { select: { id: true, name: true } },
          store: { select: { id: true, name: true, vendorId: true } },
        },
      },
      catalogVariant: { select: { id: true, status: true } },
    },
  },
} satisfies Prisma.InventoryBalanceInclude;

const MOVEMENT_INCLUDE = {
  inventoryLocation: {
    select: {
      id: true,
      name: true,
      storeId: true,
      store: {
        select: {
          id: true,
          name: true,
          vendorId: true,
          vendor: { select: { id: true, displayName: true } },
        },
      },
    },
  },
  listingVariant: {
    include: {
      listing: {
        select: {
          id: true,
          titleOverride: true,
          catalogProduct: { select: { id: true, name: true } },
          store: { select: { id: true, name: true, vendorId: true } },
        },
      },
    },
  },
  actor: { select: { id: true, email: true } },
} satisfies Prisma.InventoryMovementInclude;

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  async listLocations(userId: string, storeId: string) {
    await this.requireStoreAccess(userId, storeId);
    return this.prisma.inventoryLocation.findMany({
      where: { storeId },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    });
  }

  async createLocation(userId: string, storeId: string, name: string) {
    const store = await this.requireStoreWrite(userId, storeId);
    const location = await this.prisma.$transaction(async (tx) => {
      const created = await tx.inventoryLocation.create({
        data: { storeId, name: name.trim() },
      });
      await this.audit.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "VENDOR.INVENTORY_LOCATION_CREATED",
          targetType: "InventoryLocation",
          targetId: created.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "InventoryLocation", storeId },
        },
        tx,
      );
      return created;
    });
    return { ...location, storeName: store.name };
  }

  async updateLocation(
    userId: string,
    storeId: string,
    locationId: string,
    name: string,
  ) {
    await this.requireStoreWrite(userId, storeId);
    const location = await this.prisma.inventoryLocation.findFirst({
      where: { id: locationId, storeId },
    });
    if (!location) {
      throw new NotFoundException("Inventory location not found.");
    }
    if (location.status !== EntityStatus.ACTIVE) {
      throw new ConflictException("An inactive location cannot be updated.");
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.inventoryLocation.update({
        where: { id: locationId },
        data: { name: name.trim() },
      });
      await this.audit.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "VENDOR.INVENTORY_LOCATION_UPDATED",
          targetType: "InventoryLocation",
          targetId: locationId,
          outcome: "SUCCESS",
          metadata: { resourceType: "InventoryLocation", storeId },
        },
        tx,
      );
      return updated;
    });
  }

  async deactivateLocation(
    userId: string,
    storeId: string,
    locationId: string,
  ) {
    await this.requireStoreWrite(userId, storeId);
    const location = await this.prisma.inventoryLocation.findFirst({
      where: { id: locationId, storeId },
    });
    if (!location) {
      throw new NotFoundException("Inventory location not found.");
    }
    if (location.status !== EntityStatus.ACTIVE) {
      throw new ConflictException("The inventory location is already inactive.");
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "inventory_locations"
        WHERE "id" = ${locationId}::uuid
          AND "store_id" = ${storeId}::uuid
        FOR UPDATE
      `);
      const occupied = await tx.inventoryBalance.count({
        where: {
          inventoryLocationId: locationId,
          OR: [
            { onHandQuantity: { gt: 0 } },
            { reservedQuantity: { gt: 0 } },
          ],
        },
      });
      if (occupied > 0) {
        throw new ConflictException(
          "A location with on-hand or reserved stock cannot be deactivated.",
        );
      }
      const updatedCount = await tx.inventoryLocation.updateMany({
        where: { id: locationId, storeId, status: EntityStatus.ACTIVE },
        data: { status: EntityStatus.INACTIVE },
      });
      if (updatedCount.count !== 1) {
        throw new ConflictException(
          "The inventory location changed before it could be deactivated.",
        );
      }
      const updated = await tx.inventoryLocation.findUniqueOrThrow({
        where: { id: locationId },
      });
      await this.audit.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "VENDOR.INVENTORY_LOCATION_DEACTIVATED",
          targetType: "InventoryLocation",
          targetId: locationId,
          outcome: "SUCCESS",
          metadata: { resourceType: "InventoryLocation", storeId },
        },
        tx,
      );
      return updated;
    });
  }

  async initializeStock(
    userId: string,
    storeId: string,
    listingVariantId: string,
    locationId: string,
    input: InitializeStockDto,
  ) {
    await this.requireStoreWrite(userId, storeId);
    this.validateReason(input.reason);
    await this.requireOwnedInventoryResources(
      this.prisma,
      storeId,
      listingVariantId,
      locationId,
    );

    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"
          FROM "inventory_locations"
          WHERE "id" = ${locationId}::uuid
            AND "store_id" = ${storeId}::uuid
          FOR SHARE
        `);
        await this.requireOwnedInventoryResources(
          tx,
          storeId,
          listingVariantId,
          locationId,
        );
        const replay = await this.findInitializationReplay(
          tx,
          this.scopedIdempotencyKey(input.idempotencyKey, "initialize"),
        );
        if (replay) {
          this.assertInitializationReplay(
            replay,
            listingVariantId,
            locationId,
            input,
          );
          const balance = await tx.inventoryBalance.findUniqueOrThrow({
            where: {
              inventoryLocationId_listingVariantId: {
                inventoryLocationId: locationId,
                listingVariantId,
              },
            },
          });
          return this.serialize({ balance, movement: replay });
        }

        await this.requireEligibleVariant(
          tx,
          storeId,
          listingVariantId,
          locationId,
        );
        const existing = await tx.inventoryBalance.findUnique({
          where: {
            inventoryLocationId_listingVariantId: {
              inventoryLocationId: locationId,
              listingVariantId,
            },
          },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictException(
            "Stock has already been initialized for this variant and location.",
          );
        }

        const balance = await tx.inventoryBalance.create({
          data: {
            inventoryLocationId: locationId,
            listingVariantId,
            onHandQuantity: input.quantity,
          },
        });
        const movement = await tx.inventoryMovement.create({
          data: {
            inventoryLocationId: locationId,
            listingVariantId,
            movementType: InventoryMovementType.RECEIPT,
            quantityDelta: input.quantity,
            onHandBefore: 0,
            onHandAfter: input.quantity,
            reason: input.reason.trim(),
            sourceType: InventoryMovementSourceType.MANUAL,
            sourceId: input.referenceId,
            actorUserId: userId,
            idempotencyKey: this.scopedIdempotencyKey(
              input.idempotencyKey,
              "initialize",
            ),
          },
        });
        await this.recordStockAudit(
          tx,
          userId,
          "VENDOR.INVENTORY_INITIAL_STOCK_SET",
          storeId,
          balance.id,
          movement,
        );
        return this.serialize({ balance, movement });
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        const replay = await this.findInitializationReplay(
          this.prisma,
          this.scopedIdempotencyKey(input.idempotencyKey, "initialize"),
        );
        if (replay) {
          this.assertInitializationReplay(
            replay,
            listingVariantId,
            locationId,
            input,
          );
          const balance = await this.prisma.inventoryBalance.findUniqueOrThrow({
            where: {
              inventoryLocationId_listingVariantId: {
                inventoryLocationId: locationId,
                listingVariantId,
              },
            },
          });
          return this.serialize({ balance, movement: replay });
        }
        throw new ConflictException(
          "Stock has already been initialized for this variant and location.",
        );
      }
      throw error;
    }
  }

  async adjustStock(
    userId: string,
    storeId: string,
    listingVariantId: string,
    locationId: string,
    input: AdjustStockDto,
  ) {
    const store = await this.requireStoreWrite(userId, storeId);
    this.validateReason(input.reason);
    if (
      input.adjustmentType !== InventoryAdjustmentType.SET &&
      input.quantity === 0
    ) {
      throw new BadRequestException(
        "Increase and decrease adjustments must be greater than zero.",
      );
    }
    if (
      input.adjustmentType === InventoryAdjustmentType.SET &&
      store.ownerUserId !== userId
    ) {
      throw new ForbiddenException(
        "Only the store owner can set an absolute stock quantity.",
      );
    }
    await this.requireOwnedInventoryResources(
      this.prisma,
      storeId,
      listingVariantId,
      locationId,
    );

    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"
          FROM "inventory_locations"
          WHERE "id" = ${locationId}::uuid
            AND "store_id" = ${storeId}::uuid
          FOR SHARE
        `);
        await this.requireOwnedInventoryResources(
          tx,
          storeId,
          listingVariantId,
          locationId,
        );
        const replay = await this.findAdjustmentReplay(
          tx,
          this.scopedIdempotencyKey(input.idempotencyKey, "adjust"),
        );
        if (replay) {
          this.assertAdjustmentReplay(
            replay,
            listingVariantId,
            locationId,
            input,
          );
          const balance = await tx.inventoryBalance.findUniqueOrThrow({
            where: {
              inventoryLocationId_listingVariantId: {
                inventoryLocationId: locationId,
                listingVariantId,
              },
            },
          });
          return this.serialize({ balance, movement: replay });
        }
        await this.requireEligibleVariant(
          tx,
          storeId,
          listingVariantId,
          locationId,
        );
        await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"
          FROM "inventory_balances"
          WHERE "inventory_location_id" = ${locationId}::uuid
            AND "listing_variant_id" = ${listingVariantId}::uuid
          FOR UPDATE
        `);
        const balance = await tx.inventoryBalance.findUnique({
          where: {
            inventoryLocationId_listingVariantId: {
              inventoryLocationId: locationId,
              listingVariantId,
            },
          },
        });
        if (!balance) {
          throw new NotFoundException(
            "Stock has not been initialized for this variant and location.",
          );
        }

        const onHandBefore = balance.onHandQuantity;
        const onHandAfter =
          input.adjustmentType === InventoryAdjustmentType.SET
            ? input.quantity
            : input.adjustmentType === InventoryAdjustmentType.INCREASE
              ? onHandBefore + input.quantity
              : onHandBefore - input.quantity;
        if (onHandAfter < 0) {
          throw new ConflictException("Stock cannot become negative.");
        }
        if (onHandAfter < balance.reservedQuantity) {
          throw new ConflictException(
            "Stock cannot be reduced below the reserved quantity.",
          );
        }
        if (!Number.isSafeInteger(onHandAfter) || onHandAfter > 2_147_483_647) {
          throw new BadRequestException(
            "The resulting stock quantity is outside the supported range.",
          );
        }

        const updatedBalance = await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: { onHandQuantity: onHandAfter },
        });
        const movementType =
          input.adjustmentType === InventoryAdjustmentType.INCREASE
            ? InventoryMovementType.RECEIPT
            : input.adjustmentType === InventoryAdjustmentType.DECREASE
              ? InventoryMovementType.LOSS
              : InventoryMovementType.MANUAL_CORRECTION;
        const movement = await tx.inventoryMovement.create({
          data: {
            inventoryLocationId: locationId,
            listingVariantId,
            movementType,
            quantityDelta: onHandAfter - onHandBefore,
            onHandBefore,
            onHandAfter,
            reason: input.reason.trim(),
            sourceType: InventoryMovementSourceType.MANUAL,
            sourceId: input.referenceId,
            actorUserId: userId,
            idempotencyKey: this.scopedIdempotencyKey(
              input.idempotencyKey,
              "adjust",
            ),
          },
        });
        await this.recordStockAudit(
          tx,
          userId,
          input.adjustmentType === InventoryAdjustmentType.SET
            ? "VENDOR.INVENTORY_ABSOLUTE_ADJUSTED"
            : input.adjustmentType === InventoryAdjustmentType.INCREASE
              ? "VENDOR.INVENTORY_STOCK_INCREASED"
              : "VENDOR.INVENTORY_STOCK_DECREASED",
          storeId,
          updatedBalance.id,
          movement,
        );
        return this.serialize({ balance: updatedBalance, movement });
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        const replay = await this.findAdjustmentReplay(
          this.prisma,
          this.scopedIdempotencyKey(input.idempotencyKey, "adjust"),
        );
        if (replay) {
          this.assertAdjustmentReplay(
            replay,
            listingVariantId,
            locationId,
            input,
          );
          const balance = await this.prisma.inventoryBalance.findUniqueOrThrow({
            where: {
              inventoryLocationId_listingVariantId: {
                inventoryLocationId: locationId,
                listingVariantId,
              },
            },
          });
          return this.serialize({ balance, movement: replay });
        }
      }
      throw error;
    }
  }

  async updateThreshold(
    userId: string,
    storeId: string,
    balanceId: string,
    lowStockThreshold: number,
  ) {
    await this.requireStoreWrite(userId, storeId);
    const balance = await this.prisma.inventoryBalance.findFirst({
      where: {
        id: balanceId,
        inventoryLocation: { storeId },
      },
      include: { inventoryLocation: true, listingVariant: true },
    });
    if (!balance) {
      throw new NotFoundException("Inventory balance not found.");
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.inventoryBalance.update({
        where: { id: balanceId },
        data: { lowStockThreshold },
      });
      await this.audit.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "VENDOR.INVENTORY_THRESHOLD_UPDATED",
          targetType: "InventoryBalance",
          targetId: balanceId,
          outcome: "SUCCESS",
          metadata: {
            resourceType: "InventoryBalance",
            storeId,
            listingVariantId: balance.listingVariantId,
            inventoryLocationId: balance.inventoryLocationId,
            inventoryBalanceId: balanceId,
            lowStockThreshold,
          },
        },
        tx,
      );
      return updated;
    });
  }

  async listInventory(
    userId: string,
    storeId: string,
    query: InventoryListQueryDto,
    listingId?: string,
  ) {
    await this.requireStoreAccess(userId, storeId);
    if (listingId) {
      const listing = await this.prisma.productListing.findFirst({
        where: { id: listingId, storeId },
        select: { id: true },
      });
      if (!listing) {
        throw new NotFoundException("Listing not found.");
      }
    }
    const filters = [Prisma.sql`l."store_id" = ${storeId}::uuid`];
    if (listingId) {
      filters.push(Prisma.sql`lv."listing_id" = ${listingId}::uuid`);
    }
    this.addBalanceFilters(filters, query);
    const { ids, total } = await this.findBalancePage(filters, query.page, query.limit);
    const balances = await this.prisma.inventoryBalance.findMany({
      where: { id: { in: ids } },
      include: BALANCE_INCLUDE,
      orderBy: { updatedAt: "desc" },
    });
    return {
      items: this.serialize(balances.map((balance) => this.withStatus(balance))),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async listAdminInventory(query: InventoryListQueryDto & {
    storeId?: string;
    vendorId?: string;
  }, adminId: string) {
    const filters: Prisma.Sql[] = [];
    if (query.storeId) {
      filters.push(Prisma.sql`s."id" = ${query.storeId}::uuid`);
    }
    if (query.vendorId) {
      filters.push(Prisma.sql`vp."id" = ${query.vendorId}::uuid`);
    }
    this.addBalanceFilters(filters, query);
    const { ids, total } = await this.findBalancePage(filters, query.page, query.limit);
    const balances = await this.prisma.inventoryBalance.findMany({
      where: { id: { in: ids } },
      include: {
        ...BALANCE_INCLUDE,
        inventoryLocation: {
          select: {
            id: true,
            name: true,
            status: true,
            storeId: true,
            store: {
              select: {
                id: true,
                name: true,
                vendorId: true,
                vendor: { select: { id: true, displayName: true } },
              },
            },
          },
        },
        listingVariant: {
          include: {
            ...BALANCE_INCLUDE.listingVariant.include,
            listing: {
              ...BALANCE_INCLUDE.listingVariant.include.listing,
              store: {
                select: {
                  id: true,
                  name: true,
                  vendorId: true,
                  vendor: { select: { id: true, displayName: true } },
                },
              },
            },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    });
    await this.audit.record({
      actorType: AuditActorType.USER,
      actorUserId: adminId,
      action: "ADMIN.INVENTORY_VIEWED",
      targetType: "InventoryBalance",
      outcome: "SUCCESS",
      metadata: {
        resourceType: "InventoryBalance",
        ...(query.storeId ? { storeId: query.storeId } : {}),
      },
    });
    return {
      items: this.serialize(balances.map((balance) => this.withStatus(balance))),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async listMovements(
    userId: string,
    storeId: string,
    query: InventoryMovementQueryDto,
  ) {
    await this.requireStoreAccess(userId, storeId);
    const where = this.movementWhere(query, storeId);
    return this.findMovementPage(where, query.page, query.limit);
  }

  async listAdminMovements(
    query: InventoryMovementQueryDto,
    adminId: string,
  ) {
    const where = this.movementWhere(query);
    const result = await this.findMovementPage(where, query.page, query.limit);
    await this.audit.record({
      actorType: AuditActorType.USER,
      actorUserId: adminId,
      action: "ADMIN.INVENTORY_MOVEMENTS_VIEWED",
      targetType: "InventoryMovement",
      outcome: "SUCCESS",
      metadata: {
        resourceType: "InventoryMovement",
        ...(query.storeId ? { storeId: query.storeId } : {}),
        ...(query.listingVariantId
          ? { listingVariantId: query.listingVariantId }
          : {}),
        ...(query.locationId
          ? { inventoryLocationId: query.locationId }
          : {}),
      },
    });
    return result;
  }

  async getAdminMovement(movementId: string, adminId: string) {
    const movement = await this.prisma.inventoryMovement.findUnique({
      where: { id: movementId },
      include: MOVEMENT_INCLUDE,
    });
    if (!movement) {
      throw new NotFoundException("Inventory movement not found.");
    }
    await this.audit.record({
      actorType: AuditActorType.USER,
      actorUserId: adminId,
      action: "ADMIN.INVENTORY_MOVEMENT_VIEWED",
      targetType: "InventoryMovement",
      targetId: movementId,
      outcome: "SUCCESS",
      metadata: {
        resourceType: "InventoryMovement",
        inventoryMovementId: movementId,
        storeId: movement.inventoryLocation.storeId,
        listingVariantId: movement.listingVariantId,
        inventoryLocationId: movement.inventoryLocationId,
        onHandBefore: movement.onHandBefore ?? undefined,
        onHandAfter: movement.onHandAfter ?? undefined,
        quantityDelta: movement.quantityDelta,
        reason: movement.reason,
        ...(movement.sourceId ? { sourceId: movement.sourceId } : {}),
      },
    });
    return this.serialize(movement);
  }

  private async requireStoreAccess(userId: string, storeId: string) {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
    });
    if (!store) {
      throw new NotFoundException("Store not found.");
    }
    if (store.ownerUserId === userId) {
      return store;
    }
    const membership = await this.prisma.storeMembership.findUnique({
      where: { storeId_userId: { storeId, userId } },
      select: { status: true },
    });
    if (!membership || membership.status !== StoreMembershipStatus.ACTIVE) {
      throw new ForbiddenException("You cannot access this store's inventory.");
    }
    return store;
  }

  private async requireStoreWrite(
    userId: string,
    storeId: string,
  ): Promise<StoreWithVendor> {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      include: { vendor: true },
    });
    if (!store) {
      throw new NotFoundException("Store not found.");
    }
    if (
      store.vendor.status !== VendorStatus.APPROVED ||
      store.status !== StoreStatus.ACTIVE
    ) {
      throw new ForbiddenException(
        "Only an approved vendor with an active store can manage inventory.",
      );
    }
    if (store.ownerUserId === userId) {
      return store;
    }
    const membership = await this.prisma.storeMembership.findUnique({
      where: { storeId_userId: { storeId, userId } },
      select: { status: true, role: true },
    });
    if (
      !membership ||
      membership.status !== StoreMembershipStatus.ACTIVE ||
      membership.role !== StoreMembershipRole.MANAGER
    ) {
      throw new ForbiddenException(
        "Only the store owner or an active manager can manage inventory.",
      );
    }
    return store;
  }

  private async requireEligibleVariant(
    client: Prisma.TransactionClient | PrismaService,
    storeId: string,
    listingVariantId: string,
    locationId: string,
  ) {
    const location = await client.inventoryLocation.findFirst({
      where: { id: locationId, storeId },
    });
    if (!location) {
      throw new NotFoundException("Inventory location not found.");
    }
    if (location.status !== EntityStatus.ACTIVE) {
      throw new ConflictException("The inventory location is inactive.");
    }
    const variant = await client.listingVariant.findFirst({
      where: { id: listingVariantId, storeId },
      include: {
        catalogVariant: true,
        listing: {
          include: {
            catalogProduct: true,
            store: { include: { vendor: true } },
          },
        },
      },
    });
    if (!variant) {
      throw new NotFoundException("Listing variant not found.");
    }
    const { listing } = variant;
    if (
      variant.status !== EntityStatus.ACTIVE ||
      listing.moderationStatus !== ListingModerationStatus.APPROVED ||
      listing.publicationStatus !== EntityStatus.ACTIVE ||
      !listing.isActive ||
      listing.store.status !== StoreStatus.ACTIVE ||
      listing.store.vendor.status !== VendorStatus.APPROVED ||
      listing.catalogProduct.moderationStatus !==
        CatalogModerationStatus.APPROVED ||
      listing.catalogProduct.publicationStatus !== EntityStatus.ACTIVE ||
      !listing.catalogProduct.isSearchable ||
      (variant.catalogVariant !== null &&
        variant.catalogVariant.status !== EntityStatus.ACTIVE)
    ) {
      throw new ConflictException(
        "Inventory can only be changed for an eligible active listing variant.",
      );
    }
    return { location, variant };
  }

  private async requireOwnedInventoryResources(
    client: Prisma.TransactionClient | PrismaService,
    storeId: string,
    listingVariantId: string,
    locationId: string,
  ) {
    const [location, variant] = await Promise.all([
      client.inventoryLocation.findFirst({
        where: { id: locationId, storeId },
        select: { id: true },
      }),
      client.listingVariant.findFirst({
        where: { id: listingVariantId, storeId },
        select: { id: true },
      }),
    ]);
    if (!location) {
      throw new NotFoundException("Inventory location not found.");
    }
    if (!variant) {
      throw new NotFoundException("Listing variant not found.");
    }
  }

  private async findInitializationReplay(
    client: Prisma.TransactionClient | PrismaService,
    idempotencyKey?: string,
  ) {
    if (!idempotencyKey) {
      return null;
    }
    return client.inventoryMovement.findUnique({
      where: { idempotencyKey },
    });
  }

  private assertInitializationReplay(
    movement: NonNullable<
      Awaited<ReturnType<InventoryService["findInitializationReplay"]>>
    >,
    listingVariantId: string,
    locationId: string,
    input: InitializeStockDto,
  ) {
    if (
      movement.listingVariantId !== listingVariantId ||
      movement.inventoryLocationId !== locationId ||
      movement.quantityDelta !== input.quantity ||
      movement.onHandBefore !== 0 ||
      movement.onHandAfter !== input.quantity ||
      movement.reason !== input.reason.trim() ||
      movement.sourceId !== (input.referenceId ?? null)
    ) {
      throw new ConflictException(
        "The idempotency key was already used for a different inventory operation.",
      );
    }
  }

  private async findAdjustmentReplay(
    client: Prisma.TransactionClient | PrismaService,
    idempotencyKey?: string,
  ) {
    if (!idempotencyKey) {
      return null;
    }
    return client.inventoryMovement.findUnique({
      where: { idempotencyKey },
    });
  }

  private assertAdjustmentReplay(
    movement: NonNullable<
      Awaited<ReturnType<InventoryService["findAdjustmentReplay"]>>
    >,
    listingVariantId: string,
    locationId: string,
    input: AdjustStockDto,
  ) {
    const expectedMovementType =
      input.adjustmentType === InventoryAdjustmentType.INCREASE
        ? InventoryMovementType.RECEIPT
        : input.adjustmentType === InventoryAdjustmentType.DECREASE
          ? InventoryMovementType.LOSS
          : InventoryMovementType.MANUAL_CORRECTION;
    const expectedDelta =
      input.adjustmentType === InventoryAdjustmentType.INCREASE
        ? input.quantity
        : input.adjustmentType === InventoryAdjustmentType.DECREASE
          ? -input.quantity
          : movement.onHandAfter === input.quantity
            ? movement.quantityDelta
            : Number.NaN;
    if (
      movement.listingVariantId !== listingVariantId ||
      movement.inventoryLocationId !== locationId ||
      movement.movementType !== expectedMovementType ||
      movement.quantityDelta !== expectedDelta ||
      movement.onHandAfter !==
        (input.adjustmentType === InventoryAdjustmentType.SET
          ? input.quantity
          : movement.onHandAfter) ||
      movement.reason !== input.reason.trim() ||
      movement.sourceId !== (input.referenceId ?? null)
    ) {
      throw new ConflictException(
        "The idempotency key was already used for a different inventory operation.",
      );
    }
  }

  private async recordStockAudit(
    tx: Prisma.TransactionClient,
    userId: string,
    action: string,
    storeId: string,
    balanceId: string,
    movement: {
      id: string;
      listingVariantId: string;
      inventoryLocationId: string;
      quantityDelta: number;
      onHandBefore: number | null;
      onHandAfter: number | null;
      reason: string;
      sourceId: string | null;
    },
  ) {
    await this.audit.record(
      {
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action,
        targetType: "InventoryMovement",
        targetId: movement.id,
        outcome: "SUCCESS",
        metadata: {
          resourceType: "InventoryMovement",
          resourceId: balanceId,
          inventoryBalanceId: balanceId,
          inventoryMovementId: movement.id,
          storeId,
          listingVariantId: movement.listingVariantId,
          inventoryLocationId: movement.inventoryLocationId,
          quantityDelta: movement.quantityDelta,
          onHandBefore: movement.onHandBefore ?? undefined,
          onHandAfter: movement.onHandAfter ?? undefined,
          reason: movement.reason,
          ...(movement.sourceId ? { sourceId: movement.sourceId } : {}),
        },
      },
      tx,
    );
  }

  private addBalanceFilters(filters: Prisma.Sql[], query: InventoryListQueryDto) {
    if (query.stockStatus === InventoryStockStatus.OUT_OF_STOCK) {
      filters.push(Prisma.sql`b."on_hand_quantity" = b."reserved_quantity"`);
    } else if (query.stockStatus === InventoryStockStatus.LOW_STOCK) {
      filters.push(
        Prisma.sql`b."on_hand_quantity" > b."reserved_quantity"
          AND b."on_hand_quantity" - b."reserved_quantity" <= b."low_stock_threshold"`,
      );
    } else if (query.stockStatus === InventoryStockStatus.IN_STOCK) {
      filters.push(
        Prisma.sql`b."on_hand_quantity" - b."reserved_quantity" > b."low_stock_threshold"`,
      );
    }
    if (query.search) {
      const search = `%${query.search}%`;
      filters.push(Prisma.sql`(
        cp."name" ILIKE ${search}
        OR COALESCE(pl."title_override", '') ILIKE ${search}
        OR lv."vendor_sku" ILIKE ${search}
        OR s."name" ILIKE ${search}
        OR vp."display_name" ILIKE ${search}
      )`);
    }
  }

  private async findBalancePage(
    filters: Prisma.Sql[],
    page: number,
    limit: number,
  ) {
    const offset = (page - 1) * limit;
    if (!Number.isSafeInteger(offset)) {
      throw new BadRequestException("The requested page is outside the supported range.");
    }
    const join = Prisma.sql`
      FROM "inventory_balances" b
      JOIN "inventory_locations" l ON l."id" = b."inventory_location_id"
      JOIN "listing_variants" lv ON lv."id" = b."listing_variant_id"
      JOIN "product_listings" pl ON pl."id" = lv."listing_id"
      JOIN "catalog_products" cp ON cp."id" = pl."catalog_product_id"
      JOIN "stores" s ON s."id" = l."store_id"
      JOIN "vendor_profiles" vp ON vp."id" = s."vendor_id"
    `;
    const where =
      filters.length > 0
        ? Prisma.sql`WHERE ${Prisma.join(filters, " AND ")}`
        : Prisma.empty;
    const [pageRows, countRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT b."id" ${join} ${where}
        ORDER BY b."updated_at" DESC, b."id" ASC
        LIMIT ${limit} OFFSET ${offset}
      `),
      this.prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS "total" ${join} ${where}
      `),
    ]);
    return {
      ids: pageRows.map((row) => row.id),
      total: Number(countRows[0]?.total ?? 0n),
    };
  }

  private movementWhere(
    query: InventoryMovementQueryDto,
    storeId?: string,
  ): Prisma.InventoryMovementWhereInput {
    if (query.from && query.to && new Date(query.from) > new Date(query.to)) {
      throw new BadRequestException("The from date must not be after the to date.");
    }
    const where: Prisma.InventoryMovementWhereInput = {
      ...(storeId
        ? { inventoryLocation: { storeId } }
        : query.storeId
          ? { inventoryLocation: { storeId: query.storeId } }
          : {}),
      ...(query.locationId ? { inventoryLocationId: query.locationId } : {}),
      ...(query.listingVariantId
        ? { listingVariantId: query.listingVariantId }
        : {}),
      ...(query.movementType ? { movementType: query.movementType } : {}),
      ...(query.referenceId ? { sourceId: query.referenceId } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    if (query.vendorId || query.search) {
      const conditions: Prisma.InventoryMovementWhereInput[] = [];
      if (query.vendorId) {
        conditions.push({
          inventoryLocation: {
            store: { vendorId: query.vendorId },
          },
        });
      }
      if (query.search) {
        const search = query.search;
        conditions.push({
          OR: [
            {
              listingVariant: {
                vendorSku: { contains: search, mode: "insensitive" },
              },
            },
            {
              listingVariant: {
                listing: {
                  titleOverride: { contains: search, mode: "insensitive" },
                },
              },
            },
            {
              listingVariant: {
                listing: {
                  catalogProduct: {
                    name: { contains: search, mode: "insensitive" },
                  },
                },
              },
            },
            {
              inventoryLocation: {
                store: { name: { contains: search, mode: "insensitive" } },
              },
            },
            {
              inventoryLocation: {
                store: {
                  vendor: {
                    displayName: { contains: search, mode: "insensitive" },
                  },
                },
              },
            },
          ],
        });
      }
      where.AND = conditions;
    }
    return where;
  }

  private async findMovementPage(
    where: Prisma.InventoryMovementWhereInput,
    page: number,
    limit: number,
  ) {
    if (!Number.isSafeInteger((page - 1) * limit)) {
      throw new BadRequestException("The requested page is outside the supported range.");
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.inventoryMovement.findMany({
        where,
        include: MOVEMENT_INCLUDE,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.inventoryMovement.count({ where }),
    ]);
    return { items: this.serialize(items), total, page, limit };
  }

  private withStatus<T extends {
    onHandQuantity: number;
    reservedQuantity: number;
    lowStockThreshold: number;
  }>(balance: T) {
    return {
      ...balance,
      ...getInventoryStockStatus(
        balance.onHandQuantity,
        balance.reservedQuantity,
        balance.lowStockThreshold,
      ),
    };
  }

  private validateReason(reason: string) {
    if (!reason.trim()) {
      throw new BadRequestException("An inventory adjustment reason is required.");
    }
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    );
  }

  private scopedIdempotencyKey(
    idempotencyKey: string | undefined,
    operation: "initialize" | "adjust",
  ) {
    if (!idempotencyKey) {
      return undefined;
    }
    return createHash("sha256")
      .update(`inventory:${operation}:${idempotencyKey}`)
      .digest("hex");
  }

  private serialize<T>(value: T): T {
    if (typeof value === "bigint") return value.toString() as T;
    if (value instanceof Date) return value;
    if (Array.isArray(value)) {
      return value.map((item) => this.serialize(item)) as T;
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          this.serialize(item),
        ]),
      ) as T;
    }
    return value;
  }
}

import { createHash, randomBytes } from "node:crypto";
import {
  ConflictException,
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
  StoreStatus,
  VendorStatus,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import { CartService } from "../cart/cart.service.js";
import type { CreateCheckoutOrderDto } from "./dto/checkout.dto.js";

const RESERVATION_MINUTES = 30;

interface ValidatedLine {
  cartItemId: string;
  listingVariantId: string;
  quantity: number;
  unitPriceKobo: bigint;
  snapshotPriceKobo: bigint;
  priceChanged: boolean;
  variant: Awaited<ReturnType<CheckoutService["findVariant"]>>;
}

@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
    private readonly cart: CartService,
  ) {}

  async getCheckout(userId: string) {
    const [cart, addresses] = await Promise.all([
      this.cart.getCart(userId),
      this.prisma.userAddress.findMany({
        where: { userId },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }],
      }),
    ]);
    return {
      cart,
      addresses,
      selectedAddressId: addresses.find((address) => address.isDefault)?.id ?? null,
      deliveryFeeKobo: "0",
      deliveryFeeSupported: false,
      deliveryFeeMessage:
        "Delivery fees are not calculated in this phase. The product subtotal is the only supported payable amount.",
      reservationMinutes: RESERVATION_MINUTES,
    };
  }

  async validateCheckout(userId: string, addressId: string) {
    const result = await this.collectValidatedCheckout(this.prisma, userId, addressId);
    return {
      valid: result.issues.length === 0 && result.lines.every((line) => !line.priceChanged),
      cart: result.cart,
      address: result.address,
      subtotalKobo: result.subtotalKobo.toString(),
      deliveryFeeKobo: "0",
      totalPayableKobo: result.subtotalKobo.toString(),
      issues: result.issues,
      priceChanges: result.lines
        .filter((line) => line.priceChanged)
        .map((line) => ({
          listingVariantId: line.listingVariantId,
          previousUnitPriceKobo: line.snapshotPriceKobo.toString(),
          currentUnitPriceKobo: line.unitPriceKobo.toString(),
        })),
      reservationExpiresAfterMinutes: RESERVATION_MINUTES,
    };
  }

  async createOrder(userId: string, dto: CreateCheckoutOrderDto) {
    const keyHash = this.hashIdempotencyKey(userId, dto.idempotencyKey);
    try {
      return await this.prisma.$transaction(async (tx) => {
      await this.lockUser(tx, userId);

      const replayInTransaction = await tx.checkoutIdempotency.findUnique({
        where: { customerId_keyHash: { customerId: userId, keyHash } },
      });
      if (replayInTransaction) {
        if (replayInTransaction.addressId !== dto.addressId) {
          throw new ConflictException("The idempotency key was already used for a different address.");
        }
        const requestHash = await this.buildReplayRequestHash(tx, replayInTransaction.orderId, dto.addressId);
        if (replayInTransaction.requestHash !== requestHash) {
          throw new ConflictException("The idempotency key was already used for a different checkout.");
        }
        return this.serializeOrder(replayInTransaction.orderId);
      }

      const result = await this.collectValidatedCheckout(tx, userId, dto.addressId);
      if (result.issues.length > 0) {
        throw new ConflictException(result.issues[0] ?? "Checkout validation failed.");
      }
      if (result.lines.some((line) => line.priceChanged)) {
        throw new ConflictException("A cart price changed. Validate the checkout again before creating the order.");
      }
      if (result.lines.length === 0) {
        throw new ConflictException("Your cart is empty.");
      }

      const requestHash = this.hashRequest(dto.addressId, result.lines);
      const expiresAt = new Date(Date.now() + RESERVATION_MINUTES * 60_000);
      const orderNumber = this.orderNumber();
      const order = await tx.marketplaceOrder.create({
        data: {
          orderNumber,
          customerId: userId,
          status: "PENDING_PAYMENT",
          paymentStatus: "UNPAID",
          currency: "NGN",
          subtotalKobo: result.subtotalKobo,
          deliveryFeeKobo: 0n,
          totalPayableKobo: result.subtotalKobo,
          addressRecipientName: result.address.recipientName,
          addressRecipientPhone: result.address.recipientPhone,
          addressLabel: result.address.label,
          addressCustomLabel: result.address.customLabel,
          addressState: result.address.state,
          addressCity: result.address.city,
          addressLga: result.address.lga,
          addressNeighborhood: result.address.neighborhood,
          addressStreet: result.address.streetAddress,
          addressBuilding: result.address.buildingDetails,
          addressLandmark: result.address.landmark,
          addressInstructions: result.address.deliveryInstructions,
          reservationExpiresAt: expiresAt,
        },
      });

      const grouped = new Map<string, ValidatedLine[]>();
      for (const line of result.lines) {
        const storeId = line.variant!.listing.store.id;
        const existing = grouped.get(storeId) ?? [];
        existing.push(line);
        grouped.set(storeId, existing);
      }

      for (const [storeId, lines] of grouped) {
        const vendorId = lines[0].variant!.listing.store.vendorId;
        const subtotal = lines.reduce((sum, line) => sum + line.unitPriceKobo * BigInt(line.quantity), 0n);
        const suborder = await tx.vendorSuborder.create({
          data: {
            suborderNumber: this.suborderNumber(orderNumber),
            orderId: order.id,
            vendorId,
            storeId,
            status: "PENDING_PAYMENT",
            subtotalKobo: subtotal,
          },
        });

        for (const line of lines) {
          const variant = line.variant!;
          const product = variant.listing.catalogProduct;
          const optionDescription = variant.catalogVariant
            ? {
                options: variant.catalogVariant.optionValues.map(({ variation, option }) => ({
                  variation: { code: variation.code, name: variation.name },
                  option: { code: option.code, label: option.label },
                })),
              }
            : null;
          const lineTotal = line.unitPriceKobo * BigInt(line.quantity);
          const orderItem = await tx.orderItem.create({
            data: {
              orderId: order.id,
              suborderId: suborder.id,
              listingVariantId: variant.id,
              listingId: variant.listing.id,
              catalogProductId: product.id,
              catalogVariantId: variant.catalogVariantId,
              storeId: variant.listing.store.id,
              vendorId,
              productName: product.name,
              productSlug: product.slug,
              listingTitle: variant.listing.titleOverride,
              variantDescription:
                optionDescription === null ? Prisma.JsonNull : optionDescription,
              vendorSku: variant.vendorSku,
              imageObjectKey:
                variant.listing.media[0]?.objectKey ??
                product.media[0]?.objectKey ??
                null,
              quantity: line.quantity,
              unitPriceKobo: line.unitPriceKobo,
              lineTotalKobo: lineTotal,
            },
          });

          await this.reserveStock(tx, order.id, orderItem.id, variant, line.quantity, expiresAt);
        }
      }

      await tx.checkoutIdempotency.create({
        data: {
          customerId: userId,
          keyHash,
          requestHash,
          addressId: dto.addressId,
          orderId: order.id,
        },
      });
      await tx.cartItem.deleteMany({
        where: { cart: { userId } },
      });
      await this.audit.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "CHECKOUT.ORDER_CREATED",
          targetType: "MarketplaceOrder",
          targetId: order.id,
          outcome: "SUCCESS",
          metadata: {
            resourceType: "MarketplaceOrder",
            orderId: order.id,
            itemCount: result.lines.reduce((count, line) => count + line.quantity, 0),
          },
        },
        tx,
      );
      return this.serializeOrder(order.id, tx);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "P2034"
      ) {
        throw new ConflictException("The checkout changed concurrently. Please validate and retry.");
      }
      throw error;
    }
  }

  async serializeOrder(orderId: string, client: Prisma.TransactionClient | PrismaService = this.prisma) {
    const order = await client.marketplaceOrder.findUnique({
      where: { id: orderId },
      include: {
        suborders: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          include: {
            store: { select: { id: true, name: true, slug: true } },
            vendor: { select: { id: true, displayName: true } },
            items: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
            shipment: {
              include: {
                events: {
                  where: {
                    eventType: {
                      in: [
                        "PICKUP_SCHEDULED",
                        "PICKUP_CONFIRMED",
                        "SHIPMENT_DISPATCHED",
                        "IN_TRANSIT",
                        "OUT_FOR_DELIVERY",
                        "DELIVERY_COMPLETED",
                        "DELIVERY_FAILED",
                        "EXCEPTION_REPORTED",
                      ],
                    },
                  },
                  orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
                  select: { eventType: true, occurredAt: true, trackingReference: true },
                },
              },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException("Order not found.");
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      currency: order.currency,
      subtotalKobo: order.subtotalKobo.toString(),
      deliveryFeeKobo: order.deliveryFeeKobo.toString(),
      totalPayableKobo: order.totalPayableKobo.toString(),
      reservationExpiresAt: order.reservationExpiresAt,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      addressSnapshot: {
        recipientName: order.addressRecipientName,
        recipientPhone: order.addressRecipientPhone,
        label: order.addressLabel,
        customLabel: order.addressCustomLabel,
        state: order.addressState,
        city: order.addressCity,
        lga: order.addressLga,
        neighborhood: order.addressNeighborhood,
        streetAddress: order.addressStreet,
        buildingDetails: order.addressBuilding,
        landmark: order.addressLandmark,
        deliveryInstructions: order.addressInstructions,
      },
      suborders: order.suborders.map((suborder) => ({
        id: suborder.id,
        suborderNumber: suborder.suborderNumber,
        status: suborder.status,
        subtotalKobo: suborder.subtotalKobo.toString(),
        store: suborder.store,
        vendor: suborder.vendor,
        logistics: suborder.shipment
          ? {
              status: suborder.shipment.status,
              pickupStatus: suborder.shipment.pickupStatus,
              deliveryStatus: suborder.shipment.deliveryStatus,
              trackingReference: suborder.shipment.trackingReference,
              pickupScheduledAt: suborder.shipment.pickupScheduledAt,
              pickupConfirmedAt: suborder.shipment.pickupConfirmedAt,
              deliveredAt: suborder.shipment.deliveredAt,
              deliveryFailureReason: suborder.shipment.deliveryFailureReason,
              events: suborder.shipment.events.map((event) => ({
                eventType: event.eventType,
                occurredAt: event.occurredAt,
                trackingReference: event.trackingReference,
              })),
            }
          : null,
        items: suborder.items.map((item) => ({
          id: item.id,
          productName: item.productName,
          productSlug: item.productSlug,
          listingTitle: item.listingTitle,
          listingVariantId: item.listingVariantId,
          catalogProductId: item.catalogProductId,
          catalogVariantId: item.catalogVariantId,
          variantDescription: item.variantDescription,
          vendorSku: item.vendorSku,
          quantity: item.quantity,
          unitPriceKobo: item.unitPriceKobo.toString(),
          lineTotalKobo: item.lineTotalKobo.toString(),
          imageObjectKey: item.imageObjectKey,
        })),
      })),
    };
  }

  private async collectValidatedCheckout(
    client: Prisma.TransactionClient | PrismaService,
    userId: string,
    addressId: string,
  ) {
    const address = await client.userAddress.findFirst({
      where: { id: addressId, userId },
    });
    if (!address) throw new NotFoundException("A valid saved delivery address is required.");

    const cart = await client.cart.findUnique({
      where: { userId },
      include: { items: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
    });
    if (!cart || cart.items.length === 0) {
      return {
        address,
        cart: null,
        lines: [] as ValidatedLine[],
        subtotalKobo: 0n,
        issues: ["Your cart is empty."],
      };
    }

    const lines: ValidatedLine[] = [];
    const issues: string[] = [];
    for (const item of cart.items) {
      if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
        issues.push("A cart quantity is invalid.");
        continue;
      }
      const variant = await this.findVariant(item.listingVariantId, client);
      if (!variant) {
        issues.push("A selected offer is no longer available.");
        continue;
      }
      const validation = await this.validateVariant(client, variant, item.quantity);
      if (validation.issues.length > 0) issues.push(...validation.issues);
      const unitPriceKobo = variant.salePriceKobo ?? variant.basePriceKobo;
      lines.push({
        cartItemId: item.id,
        listingVariantId: variant.id,
        quantity: item.quantity,
        unitPriceKobo,
        snapshotPriceKobo: item.priceSnapshotKobo,
        variant,
        priceChanged: item.priceSnapshotKobo !== unitPriceKobo,
      } as ValidatedLine);
    }
    const subtotal = lines
      .filter((line) => line.variant)
      .reduce((sum, line) => sum + line.unitPriceKobo * BigInt(line.quantity), 0n);
    return { address, cart, lines, subtotalKobo: subtotal, issues: [...new Set(issues)] };
  }

  private async reserveStock(
    tx: Prisma.TransactionClient,
    orderId: string,
    orderItemId: string,
    variant: NonNullable<Awaited<ReturnType<CheckoutService["findVariant"]>>>,
    quantity: number,
    expiresAt: Date,
  ) {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id"
      FROM "inventory_balances"
      WHERE "listing_variant_id" = ${variant.id}::uuid
      FOR UPDATE
    `);
    const balances = await tx.inventoryBalance.findMany({
      where: {
        listingVariantId: variant.id,
        inventoryLocation: {
          status: EntityStatus.ACTIVE,
          storeId: variant.storeId,
        },
      },
      orderBy: [{ inventoryLocation: { isPrimary: "desc" } }, { id: "asc" }],
    });
    let remaining = quantity;
    for (const balance of balances) {
      if (remaining <= 0) break;
      const available = balance.onHandQuantity - balance.reservedQuantity;
      if (available <= 0) continue;
      const allocated = Math.min(remaining, available);
      await tx.inventoryBalance.update({
        where: { id: balance.id },
        data: { reservedQuantity: { increment: allocated } },
      });
      await tx.inventoryMovement.create({
        data: {
          inventoryLocationId: balance.inventoryLocationId,
          listingVariantId: variant.id,
          movementType: InventoryMovementType.RESERVATION,
          quantityDelta: allocated,
          onHandBefore: balance.onHandQuantity,
          onHandAfter: balance.onHandQuantity,
          reason: "Checkout inventory reservation",
          sourceType: InventoryMovementSourceType.ORDER,
          sourceId: orderId,
        },
      });
      await tx.inventoryReservation.create({
        data: {
          orderId,
          orderItemId,
          inventoryBalanceId: balance.id,
          inventoryLocationId: balance.inventoryLocationId,
          listingVariantId: variant.id,
          quantity: allocated,
          status: "ACTIVE",
          expiresAt,
        },
      });
      remaining -= allocated;
    }
    if (remaining > 0) {
      throw new ConflictException("Stock changed during checkout. Please validate and retry.");
    }
  }

  private async findVariant(
    listingVariantId: string,
    client: Prisma.TransactionClient | PrismaService,
  ) {
    return client.listingVariant.findUnique({
      where: { id: listingVariantId },
      include: {
        listing: {
          include: {
            catalogProduct: {
              include: {
                media: {
                  where: { mediaType: "IMAGE", moderationStatus: "APPROVED" },
                  orderBy: [{ isPrimary: "desc" }, { position: "asc" }],
                  take: 1,
                },
              },
            },
            store: { include: { vendor: true } },
            vendor: true,
            media: {
              where: { mediaType: "IMAGE", moderationStatus: "APPROVED" },
              orderBy: [{ isPrimary: "desc" }, { position: "asc" }],
              take: 1,
            },
          },
        },
        catalogVariant: {
          include: {
            optionValues: {
              include: {
                variation: true,
                option: true,
              },
            },
          },
        },
      },
    });
  }

  private async validateVariant(
    client: Prisma.TransactionClient | PrismaService,
    variant: NonNullable<Awaited<ReturnType<CheckoutService["findVariant"]>>>,
    quantity: number,
  ) {
    const issues: string[] = [];
    const product = variant.listing.catalogProduct;
    const store = variant.listing.store;
    if (variant.status !== EntityStatus.ACTIVE || variant.currency !== "NGN") {
      issues.push("The selected offer is no longer eligible.");
    }
    if (
      variant.listing.moderationStatus !== ListingModerationStatus.APPROVED ||
      variant.listing.publicationStatus !== EntityStatus.ACTIVE ||
      !variant.listing.isActive
    ) issues.push("The listing is no longer active.");
    if (
      product.moderationStatus !== CatalogModerationStatus.APPROVED ||
      product.publicationStatus !== EntityStatus.ACTIVE ||
      !product.isSearchable
    ) issues.push("The product is no longer available.");
    if (
      store.status !== StoreStatus.ACTIVE ||
      store.vendorId !== variant.vendorId ||
      store.vendor.status !== VendorStatus.APPROVED ||
      variant.listing.vendor.status !== VendorStatus.APPROVED
    ) issues.push("The selected store or vendor is unavailable.");
    if (
      variant.catalogVariant &&
      (variant.catalogVariant.status !== EntityStatus.ACTIVE ||
        variant.catalogVariant.optionValues.some(
          ({ variation, option }) => variation.status !== "ACTIVE" || !option.isActive,
        ))
    ) issues.push("The selected variant is no longer available.");

    const rows = await client.$queryRaw<Array<{ availableQuantity: bigint }>>(Prisma.sql`
      SELECT COALESCE(SUM(GREATEST(ib.on_hand_quantity - ib.reserved_quantity, 0)), 0) AS "availableQuantity"
      FROM inventory_balances ib
      JOIN inventory_locations il
        ON il.id = ib.inventory_location_id
       AND il.status = 'ACTIVE'
       AND il.store_id = ${variant.storeId}::uuid
      WHERE ib.listing_variant_id = ${variant.id}::uuid
    `);
    const available = Number(rows[0]?.availableQuantity ?? 0n);
    if (available < quantity) {
      issues.push(available > 0 ? `Only ${available} item(s) are available.` : "This item is out of stock.");
    }
    return { available, issues };
  }

  private async lockUser(tx: Prisma.TransactionClient, userId: string) {
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE
    `);
  }

  private hashIdempotencyKey(userId: string, key: string) {
    return createHash("sha256").update(`checkout:${userId}:${key}`).digest("hex");
  }

  private hashRequest(addressId: string, lines: ValidatedLine[]) {
    const payload = {
      addressId,
      lines: lines
        .map((line) => ({ listingVariantId: line.listingVariantId, quantity: line.quantity }))
        .sort((a, b) => a.listingVariantId.localeCompare(b.listingVariantId)),
    };
    return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  }

  private async buildReplayRequestHash(
    tx: Prisma.TransactionClient,
    orderId: string,
    addressId: string,
  ) {
    const items = await tx.orderItem.findMany({
      where: { orderId },
      select: { listingVariantId: true, quantity: true },
      orderBy: { listingVariantId: "asc" },
    });
    const lines = items.map((item) => ({
      cartItemId: item.listingVariantId,
      listingVariantId: item.listingVariantId,
      quantity: item.quantity,
      unitPriceKobo: 0n,
      snapshotPriceKobo: 0n,
      priceChanged: false,
      variant: null,
    })) as ValidatedLine[];
    return this.hashRequest(addressId, lines);
  }

  private orderNumber() {
    const year = new Date().getUTCFullYear();
    return `SPM-${year}-${randomBytes(5).toString("hex").toUpperCase()}`;
  }

  private suborderNumber(orderNumber: string) {
    return `${orderNumber}-V${randomBytes(3).toString("hex").toUpperCase()}`;
  }
}

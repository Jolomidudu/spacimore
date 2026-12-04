import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuditActorType, InventoryMovementSourceType, InventoryMovementType, Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import type { PaymentConfig } from "./payment.config.js";

@Injectable()
export class PaymentExpiryWorker implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    const settings = this.config.getOrThrow<PaymentConfig>("payment");
    this.timer = setInterval(() => {
      void this.releaseExpiredOrders();
    }, settings.expiryPollIntervalMs);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async releaseExpiredOrders() {
    const expired = await this.prisma.marketplaceOrder.findMany({
      where: {
        status: "PENDING_PAYMENT",
        paymentStatus: { in: ["UNPAID", "PENDING"] },
        reservationExpiresAt: { lte: new Date() },
      },
      select: { id: true, customerId: true },
      take: 100,
    });
    for (const order of expired) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`
          SELECT "id" FROM "marketplace_orders" WHERE "id" = ${order.id}::uuid FOR UPDATE
        `);
        const protectedSuccess = await tx.paymentAttempt.count({
          where: { orderId: order.id, status: "SUCCESS" },
        });
        const current = await tx.marketplaceOrder.findUnique({
          where: { id: order.id },
          include: { reservations: true },
        });
        if (
          !current ||
          protectedSuccess > 0 ||
          current.status !== "PENDING_PAYMENT" ||
          current.paymentStatus === "PAID" ||
          !current.reservationExpiresAt ||
          current.reservationExpiresAt > new Date()
        ) return;

        for (const reservation of current.reservations) {
          if (reservation.status !== "ACTIVE") continue;
          await tx.$queryRaw(Prisma.sql`
            SELECT "id" FROM "inventory_balances" WHERE "id" = ${reservation.inventoryBalanceId}::uuid FOR UPDATE
          `);
          await tx.inventoryBalance.update({
            where: { id: reservation.inventoryBalanceId },
            data: { reservedQuantity: { decrement: reservation.quantity } },
          });
          await tx.inventoryReservation.update({
            where: { id: reservation.id, status: "ACTIVE" },
            data: { status: "EXPIRED", releasedAt: new Date() },
          });
          const balance = await tx.inventoryBalance.findUniqueOrThrow({
            where: { id: reservation.inventoryBalanceId },
          });
          await tx.inventoryMovement.create({
            data: {
              inventoryLocationId: reservation.inventoryLocationId,
              listingVariantId: reservation.listingVariantId,
              movementType: InventoryMovementType.RELEASE,
              quantityDelta: reservation.quantity,
              onHandBefore: balance.onHandQuantity,
              onHandAfter: balance.onHandQuantity,
              reason: "Expired unpaid order reservation release",
              sourceType: InventoryMovementSourceType.ORDER,
              sourceId: order.id,
              idempotencyKey: `PAYMENT_EXPIRE_${order.id}_${reservation.id}`,
            },
          });
        }

        await tx.paymentAttempt.updateMany({
          where: { orderId: order.id, status: { in: ["INITIATED", "PENDING"] } },
          data: { status: "EXPIRED", failedAt: new Date() },
        });
        await tx.marketplaceOrder.update({
          where: { id: order.id },
          data: { status: "CANCELLED", paymentStatus: "FAILED", cancelledAt: new Date() },
        });
        await tx.vendorSuborder.updateMany({
          where: { orderId: order.id, status: "PENDING_PAYMENT" },
          data: { status: "CANCELLED" },
        });
        await this.audit.record({
          actorType: AuditActorType.SYSTEM,
          action: "PAYMENT.RESERVATION_EXPIRED",
          targetType: "MarketplaceOrder",
          targetId: order.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "MarketplaceOrder", orderId: order.id },
        }, tx);
        await this.audit.record({
          actorType: AuditActorType.SYSTEM,
          action: "INVENTORY.RESERVATION_RELEASED",
          targetType: "InventoryReservation",
          targetId: order.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "InventoryReservation", orderId: order.id },
        }, tx);
          }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
          break;
        } catch (error) {
          if (
            !(
              (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") ||
              (error && typeof error === "object" && "code" in error && error.code === "P2010") ||
              (error instanceof Error && /could not serialize|40001|concurrent update/i.test(error.message))
            ) ||
            attempt === 2
          ) {
            throw error;
          }
          await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
        }
      }
    }
  }
}

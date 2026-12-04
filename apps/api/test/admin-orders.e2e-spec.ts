import { jest } from "@jest/globals";
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditActorType } from "../src/generated/prisma/client.js";
import { AdminOrdersController } from "../src/orders/admin-orders.controller.js";
import { AdminOrdersService } from "../src/orders/admin-orders.service.js";
import { AdminOrderListQueryDto } from "../src/orders/dto/admin-order-list.dto.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { PermissionGuard } from "../src/identity/security/permission.guard.js";

const ACTOR_ID = "123e4567-e89b-42d3-a456-426614174000";
const ORDER_ID = "123e4567-e89b-42d3-a456-426614174001";
const SUBORDER_ID = "123e4567-e89b-42d3-a456-426614174002";
const SECOND_SUBORDER_ID = "123e4567-e89b-42d3-a456-426614174003";
const ITEM_ID = "123e4567-e89b-42d3-a456-426614174004";
const SHIPMENT_ID = "123e4567-e89b-42d3-a456-426614174005";
const PAYMENT_ID = "123e4567-e89b-42d3-a456-426614174006";

function asyncMock() {
  return jest.fn<(...args: unknown[]) => Promise<unknown>>();
}

function serviceWith(prisma: Record<string, unknown>, audit = { record: asyncMock() }) {
  return new AdminOrdersService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditLogService,
  );
}

describe("Admin order visibility", () => {
  it("searches, filters and paginates parent orders using bounded queries", async () => {
    const findMany = asyncMock().mockResolvedValue([
      {
        id: ORDER_ID,
        orderNumber: "SPM-1001",
        status: "PROCESSING",
        paymentStatus: "PAID",
        currency: "NGN",
        totalPayableKobo: 2350n,
        createdAt: new Date("2026-01-02T00:00:00.000Z"),
        customer: { id: ACTOR_ID, email: "customer@example.test" },
        items: [{ quantity: 2 }],
        suborders: [{ id: SUBORDER_ID, status: "PROCESSING" }],
      },
    ]);
    const count = asyncMock().mockResolvedValue(1);
    const prisma = {
      marketplaceOrder: { findMany, count },
      $transaction: jest.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
    };
    const service = serviceWith(prisma);
    const query = plainToInstance(AdminOrderListQueryDto, {
      page: "2",
      pageSize: "5",
      search: "customer@example.test",
      status: "PROCESSING",
      paymentStatus: "PAID",
      fulfilmentStatus: "PROCESSING",
      from: "2026-01-01",
      to: "2026-01-02",
      customer: "customer@example.test",
      vendor: "Vendor",
      store: "Store",
      sortBy: "totalPayableKobo",
      sortOrder: "asc",
    });

    await expect(service.list(query)).resolves.toMatchObject({
      items: [
        {
          orderNumber: "SPM-1001",
          totalPayableKobo: "2350",
          itemCount: 2,
          suborderCount: 1,
          fulfilmentStatuses: ["PROCESSING"],
        },
      ],
      pagination: { page: 2, pageSize: 5, total: 1, totalPages: 1 },
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 5,
        take: 5,
        orderBy: [{ totalPayableKobo: "asc" }, { id: "asc" }],
        where: expect.objectContaining({
          status: "PROCESSING",
          paymentStatus: "PAID",
          suborders: {
            some: expect.objectContaining({
              status: "PROCESSING",
              vendor: { is: { displayName: { contains: "Vendor", mode: "insensitive" } } },
              store: {
                is: {
                  OR: [
                    { name: { contains: "Store", mode: "insensitive" } },
                    { slug: { contains: "Store", mode: "insensitive" } },
                  ],
                },
              },
            }),
          },
        }),
      }),
    );
    expect(count).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ paymentStatus: "PAID" }),
    }));
  });

  it("rejects invalid status, dates and pagination parameters", async () => {
    const invalid = plainToInstance(AdminOrderListQueryDto, {
      page: "0",
      pageSize: "101",
      status: "MADE_UP",
      from: "not-a-date",
    });
    const errors = await validate(invalid);
    expect(errors.map((error) => error.property)).toEqual(
      expect.arrayContaining(["page", "pageSize", "status", "from"]),
    );

    const prisma = {
      marketplaceOrder: { findMany: asyncMock(), count: asyncMock() },
      $transaction: jest.fn(),
    };
    const service = serviceWith(prisma);
    await expect(service.list(plainToInstance(AdminOrderListQueryDto, {
      from: "2026-02-02",
      to: "2026-02-01",
    }))).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.marketplaceOrder.findMany).not.toHaveBeenCalled();
  });

  it("serializes a parent order with multiple vendor suborders, payment and shipment history", async () => {
    const now = new Date("2026-01-03T00:00:00.000Z");
    const findUnique = asyncMock().mockResolvedValue({
      id: ORDER_ID,
      orderNumber: "SPM-1002",
      status: "PARTIALLY_FULFILLED",
      paymentStatus: "PAID",
      currency: "NGN",
      subtotalKobo: 4500n,
      deliveryFeeKobo: 0n,
      totalPayableKobo: 4500n,
      reservationExpiresAt: null,
      confirmedAt: now,
      cancelledAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      customer: { id: ACTOR_ID, email: "buyer@example.test", status: "ACTIVE", createdAt: now },
      addressRecipientName: "Buyer",
      addressRecipientPhone: "+2348012345678",
      addressLabel: "HOME",
      addressCustomLabel: null,
      addressState: "Lagos",
      addressCity: "Ikeja",
      addressLga: "Ikeja",
      addressNeighborhood: null,
      addressStreet: "Main Road",
      addressBuilding: null,
      addressLandmark: null,
      addressInstructions: null,
      suborders: [
        {
          id: SUBORDER_ID,
          suborderNumber: "VSO-1002-A",
          status: "FULFILLED",
          subtotalKobo: 2500n,
          createdAt: now,
          updatedAt: now,
          vendor: { id: ACTOR_ID, displayName: "Vendor A" },
          store: { id: ACTOR_ID, name: "Store A", slug: "store-a" },
          items: [{
            id: ITEM_ID,
            productName: "Snapshot item",
            productSlug: "snapshot-item",
            listingTitle: null,
            listingVariantId: ACTOR_ID,
            catalogProductId: ACTOR_ID,
            catalogVariantId: null,
            variantDescription: { options: [] },
            vendorSku: "SKU-A",
            imageObjectKey: "public/item.webp",
            quantity: 1,
            unitPriceKobo: 2500n,
            lineTotalKobo: 2500n,
          }],
          shipment: {
            id: SHIPMENT_ID,
            shipmentNumber: "SHP-VSO-1002-A",
            status: "IN_TRANSIT",
            pickupStatus: "CONFIRMED",
            deliveryStatus: "PENDING",
            trackingReference: "TRACK-1",
            logisticsProviderName: "Courier",
            pickupScheduledAt: now,
            pickupConfirmedAt: now,
            dispatchedAt: now,
            inTransitAt: now,
            outForDeliveryAt: null,
            deliveredAt: null,
            deliveryFailedAt: null,
            deliveryFailureReason: null,
            exceptionNote: null,
            recipientName: "Buyer",
            events: [{
              id: ITEM_ID,
              eventType: "IN_TRANSIT",
              occurredAt: now,
              notes: null,
              trackingReference: "TRACK-1",
            }],
          },
        },
        {
          id: SECOND_SUBORDER_ID,
          suborderNumber: "VSO-1002-B",
          status: "PROCESSING",
          subtotalKobo: 2000n,
          createdAt: now,
          updatedAt: now,
          vendor: { id: SECOND_SUBORDER_ID, displayName: "Vendor B" },
          store: { id: SECOND_SUBORDER_ID, name: "Store B", slug: "store-b" },
          items: [],
          shipment: null,
        },
      ],
      paymentAttempts: [{
        id: PAYMENT_ID,
        provider: "PAYSTACK",
        providerReference: "SPM_REF",
        internalReference: "SPM_INTERNAL",
        providerTransactionId: "provider-tx-1",
        amountKobo: 4500n,
        currency: "NGN",
        status: "SUCCESS",
        initiatedAt: now,
        verifiedAt: now,
        failedAt: null,
        authorizationUrl: "must-not-be-selected",
        webhookEvents: [{
          id: ITEM_ID,
          eventType: "charge.success",
          status: "PROCESSED",
          receivedAt: now,
          processedAt: now,
          errorCode: null,
        }],
      }],
      paymentDiscrepancies: [],
      refunds: [{
        id: SECOND_SUBORDER_ID,
        refundNumber: "RF-1002",
        suborderId: SUBORDER_ID,
        orderItemId: ITEM_ID,
        amountKobo: 500n,
        currency: "NGN",
        reasonCode: "ITEM_NOT_RECEIVED",
        reason: "Item was not received.",
        status: "COMPLETED",
        internalReference: "INTERNAL-REFUND",
        providerReference: "PROVIDER-REFUND",
        providerTransactionId: "refund-tx-1",
        requestedAt: now,
        reviewedAt: now,
        approvedAt: now,
        processingStartedAt: now,
        completedAt: now,
        failedAt: null,
        rejectedAt: null,
        cancelledAt: null,
        paymentAttempt: { providerReference: "SPM_REF", provider: "PAYSTACK" },
        events: [{
          id: SECOND_SUBORDER_ID,
          eventType: "COMPLETED",
          fromStatus: "PROCESSING",
          toStatus: "COMPLETED",
          actorType: "USER",
          occurredAt: now,
        }],
      }],
    });
    const auditFindMany = asyncMock().mockResolvedValue([{
      id: ITEM_ID,
      action: "CHECKOUT.ORDER_CREATED",
      targetType: "MarketplaceOrder",
      targetId: ORDER_ID,
      outcome: "SUCCESS",
      occurredAt: now,
      metadata: null,
      actor: { email: "staff@example.test" },
    }]);
    const auditRecord = asyncMock().mockResolvedValue(undefined);
    const service = serviceWith({
      marketplaceOrder: { findUnique },
      auditLog: { findMany: auditFindMany },
    }, { record: auditRecord });

    const result = await service.detail(ACTOR_ID, ORDER_ID);

    expect(result).toMatchObject({
      orderNumber: "SPM-1002",
      totals: { totalPayableKobo: "4500" },
      suborders: [
        {
          vendor: { displayName: "Vendor A" },
          items: [{ productName: "Snapshot item", unitPriceKobo: "2500" }],
          shipment: {
            trackingReference: "TRACK-1",
            events: [{ eventType: "IN_TRANSIT" }],
          },
        },
        { vendor: { displayName: "Vendor B" }, shipment: null },
      ],
      paymentHistory: [{
        providerReference: "SPM_REF",
        amountKobo: "4500",
        events: [{ status: "PROCESSED" }],
      }],
      refundHistory: [{
        refundNumber: "RF-1002",
        amountKobo: "500",
        paymentAttempt: { providerReference: "SPM_REF" },
        events: [{ eventType: "COMPLETED" }],
      }],
      activity: [{ action: "CHECKOUT.ORDER_CREATED", actorEmail: "staff@example.test" }],
    });
    expect(JSON.stringify(result)).not.toContain("must-not-be-selected");
    expect(auditRecord).toHaveBeenCalledWith(expect.objectContaining({
      actorType: AuditActorType.USER,
      actorUserId: ACTOR_ID,
      action: "ADMIN.ORDER_VIEWED",
      targetId: ORDER_ID,
    }));
    expect(auditFindMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 100,
      where: { OR: expect.arrayContaining([
        { targetType: "MarketplaceOrder", targetId: ORDER_ID },
        { targetType: "VendorSuborder", targetId: SUBORDER_ID },
        { targetType: "LogisticsShipment", targetId: SHIPMENT_ID },
      ]) },
    }));
  });

  it("returns not found for missing orders without recording a detail access", async () => {
    const findUnique = asyncMock().mockResolvedValue(null);
    const auditRecord = asyncMock().mockResolvedValue(undefined);
    const service = serviceWith({
      marketplaceOrder: { findUnique },
    }, { record: auditRecord });

    await expect(service.detail(ACTOR_ID, ORDER_ID)).rejects.toBeInstanceOf(NotFoundException);
    expect(auditRecord).not.toHaveBeenCalled();
  });
});

describe("Admin order permission", () => {
  function executionContext(user?: { id: string }): ExecutionContext {
    return {
      getHandler: () => AdminOrdersController.prototype.list,
      getClass: () => AdminOrdersController,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as unknown as ExecutionContext;
  }

  it("requires authentication and denies ordinary customer/vendor roles", async () => {
    const prisma = {
      userRole: {
        findMany: asyncMock().mockResolvedValue([
          { role: { code: "CUSTOMER", permissions: [] } },
          { role: { code: "VENDOR", permissions: [] } },
        ]),
      },
    };
    const guard = new PermissionGuard(new Reflector(), prisma as unknown as PrismaService);

    await expect(guard.canActivate(executionContext())).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(guard.canActivate(executionContext({ id: ACTOR_ID }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("allows a staff role only when it has the existing logistics-view permission", async () => {
    const prisma = {
      userRole: {
        findMany: asyncMock().mockResolvedValue([
          { role: { code: "OPERATIONS", permissions: [{ permission: { code: "LOGISTICS_VIEW" } }] } },
        ]),
      },
    };
    const guard = new PermissionGuard(new Reflector(), prisma as unknown as PrismaService);

    await expect(guard.canActivate(executionContext({ id: ACTOR_ID }))).resolves.toBe(true);
  });
});

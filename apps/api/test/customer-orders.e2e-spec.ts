import { jest } from "@jest/globals";
import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../src/database/prisma.service.js";
import type { AuthenticatedPrincipal } from "../src/identity/security/authenticated-principal.guard.js";
import { OrdersController } from "../src/orders/orders.controller.js";
import { OrdersService } from "../src/orders/orders.service.js";

const CUSTOMER_A = "123e4567-e89b-42d3-a456-426614174000";
const ORDER_A = "123e4567-e89b-42d3-a456-426614174002";
const ORDER_B = "123e4567-e89b-42d3-a456-426614174003";
const SUBORDER_A = "123e4567-e89b-42d3-a456-426614174004";
const SUBORDER_B = "123e4567-e89b-42d3-a456-426614174005";
const SHIPMENT_A = "123e4567-e89b-42d3-a456-426614174006";
const SHIPMENT_B = "123e4567-e89b-42d3-a456-426614174007";
const ITEM_A = "123e4567-e89b-42d3-a456-426614174008";

function asyncMock() {
  return jest.fn<(...args: unknown[]) => Promise<unknown>>();
}

function ordersService(prisma: Record<string, unknown>) {
  return new OrdersService(prisma as unknown as PrismaService);
}

function orderFixture(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-03-04T10:00:00.000Z");
  return {
    id: ORDER_A,
    orderNumber: "SPM-1001",
    status: "FULFILLED",
    paymentStatus: "PAID",
    currency: "NGN",
    subtotalKobo: 4500n,
    deliveryFeeKobo: 500n,
    totalPayableKobo: 5000n,
    reservationExpiresAt: null,
    confirmedAt: now,
    cancelledAt: null,
    completedAt: now,
    createdAt: now,
    updatedAt: now,
    addressRecipientName: "Customer A",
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
        id: SUBORDER_A,
        suborderNumber: "VSO-1001-A",
        status: "FULFILLED",
        subtotalKobo: 2500n,
        createdAt: now,
        updatedAt: now,
        store: { id: SUBORDER_A, name: "Store A", slug: "store-a" },
        vendor: { id: SUBORDER_A, displayName: "Vendor A" },
        items: [{
          id: ITEM_A,
          productName: "Snapshot item",
          productSlug: "snapshot-item",
          listingTitle: null,
          listingVariantId: ITEM_A,
          catalogProductId: ITEM_A,
          catalogVariantId: null,
          variantDescription: null,
          vendorSku: "SKU-A",
          quantity: 1,
          unitPriceKobo: 2500n,
          lineTotalKobo: 2500n,
          imageObjectKey: "item.webp",
          commissionKobo: 100n,
          vendorPayableKobo: 2400n,
        }],
        shipment: {
          id: SHIPMENT_A,
          shipmentNumber: "SHP-1001-A",
          status: "DELIVERED",
          pickupStatus: "CONFIRMED",
          deliveryStatus: "COMPLETED",
          trackingReference: "TRACK-A",
          logisticsProviderName: "Courier",
          pickupScheduledAt: now,
          pickupConfirmedAt: now,
          dispatchedAt: now,
          inTransitAt: now,
          outForDeliveryAt: now,
          deliveredAt: now,
          deliveryFailedAt: null,
          deliveryFailureReason: null,
          exceptionNote: "Internal exception note",
          recipientName: "Customer A",
          proofOfDeliveryObjectKey: "private/proof.webp",
          events: [{
            eventType: "DELIVERY_COMPLETED",
            occurredAt: now,
            trackingReference: "TRACK-A",
            notes: "Staff-only delivery note",
            metadata: { private: true },
          }],
        },
      },
      {
        id: SUBORDER_B,
        suborderNumber: "VSO-1001-B",
        status: "FULFILLED",
        subtotalKobo: 2000n,
        createdAt: now,
        updatedAt: now,
        store: { id: SUBORDER_B, name: "Store B", slug: "store-b" },
        vendor: { id: SUBORDER_B, displayName: "Vendor B" },
        items: [],
        shipment: null,
      },
    ],
    paymentAttempts: [{
      id: ITEM_A,
      provider: "PAYSTACK",
      amountKobo: 5000n,
      currency: "NGN",
      status: "SUCCESS",
      initiatedAt: now,
      verifiedAt: now,
      failedAt: null,
      authorizationUrl: "https://provider.test/secret",
      providerReference: "private-provider-reference",
      internalReference: "private-internal-reference",
      providerTransactionId: "private-transaction-id",
      metadata: { private: true },
    }],
    ...overrides,
  };
}

describe("Customer order access", () => {
  it("scopes parent order details to the authenticated customer", async () => {
    const findFirst = asyncMock().mockResolvedValue(null);
    const service = ordersService({ marketplaceOrder: { findFirst } });

    await expect(service.detail(CUSTOMER_A, ORDER_B)).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: ORDER_B, customerId: CUSTOMER_A },
    }));
  });

  it("scopes suborder and shipment tracking through the owned parent order", async () => {
    const suborderFindFirst = asyncMock().mockResolvedValue(null);
    const shipmentFindFirst = asyncMock().mockResolvedValue(null);
    const service = ordersService({
      vendorSuborder: { findFirst: suborderFindFirst },
      logisticsShipment: { findFirst: shipmentFindFirst },
    });

    await expect(service.suborderTracking(CUSTOMER_A, ORDER_B, SUBORDER_B))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(suborderFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: SUBORDER_B, orderId: ORDER_B, order: { customerId: CUSTOMER_A } },
    }));

    await expect(service.shipmentTracking(CUSTOMER_A, ORDER_B, SHIPMENT_B))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(shipmentFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: SHIPMENT_B,
        suborder: {
          orderId: ORDER_B,
          order: { customerId: CUSTOMER_A },
        },
      },
    }));
  });

  it("uses the authenticated principal instead of a client-supplied customer identifier", () => {
    const orders = {
      detail: jest.fn(() => "owned detail"),
    };
    const controller = new OrdersController(orders as unknown as OrdersService);

    const principal: AuthenticatedPrincipal = { id: CUSTOMER_A, sessionId: "session-a" };
    expect(controller.detail(principal, ORDER_B)).toBe("owned detail");
    expect(orders.detail).toHaveBeenCalledWith(CUSTOMER_A, ORDER_B);
  });

  it("serializes multiple vendor orders and exposes only customer-safe payment and shipment data", async () => {
    const findFirst = asyncMock().mockResolvedValue(orderFixture());
    const service = ordersService({ marketplaceOrder: { findFirst } });

    const result = await service.detail(CUSTOMER_A, ORDER_A);
    const serialized = JSON.stringify(result);

    expect(result).toMatchObject({
      status: "FULFILLED",
      paymentStatus: "PAID",
      subtotalKobo: "4500",
      totalPayableKobo: "5000",
      suborders: [
        {
          vendor: { displayName: "Vendor A" },
          items: [{ productName: "Snapshot item", unitPriceKobo: "2500" }],
          logistics: {
            status: "DELIVERED",
            trackingReference: "TRACK-A",
            events: [{ eventType: "DELIVERY_COMPLETED" }],
          },
        },
        { vendor: { displayName: "Vendor B" }, logistics: null },
      ],
      paymentHistory: [{
        provider: "PAYSTACK",
        amountKobo: "5000",
        status: "SUCCESS",
      }],
    });
    expect(serialized).not.toContain("authorizationUrl");
    expect(serialized).not.toContain("providerReference");
    expect(serialized).not.toContain("private-provider-reference");
    expect(serialized).not.toContain("commissionKobo");
    expect(serialized).not.toContain("Staff-only delivery note");
    expect(serialized).not.toContain("private/proof.webp");
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: ORDER_A, customerId: CUSTOMER_A },
      select: expect.objectContaining({
        paymentAttempts: expect.objectContaining({
          select: expect.not.objectContaining({ authorizationUrl: true }),
        }),
      }),
    }));
  });

  it("returns separate shipment progress per vendor without internal event notes", async () => {
    const now = new Date("2026-03-04T10:00:00.000Z");
    const findFirst = asyncMock().mockResolvedValue({
      id: ORDER_A,
      orderNumber: "SPM-1001",
      status: "PARTIALLY_FULFILLED",
      suborders: [
        {
          id: SUBORDER_A,
          suborderNumber: "VSO-1001-A",
          status: "FULFILLED",
          store: { name: "Store A" },
          shipment: {
            id: SHIPMENT_A,
            shipmentNumber: "SHP-1001-A",
            status: "IN_TRANSIT",
            pickupStatus: "CONFIRMED",
            deliveryStatus: "PENDING",
            trackingReference: "TRACK-A",
            logisticsProviderName: "Courier",
            pickupScheduledAt: now,
            pickupConfirmedAt: now,
            dispatchedAt: now,
            inTransitAt: now,
            outForDeliveryAt: null,
            deliveredAt: null,
            deliveryFailedAt: null,
            deliveryFailureReason: null,
            exceptionNote: "private exception note",
            events: [{
              eventType: "IN_TRANSIT",
              occurredAt: now,
              trackingReference: "TRACK-A",
              notes: "private staff note",
              metadata: { private: true },
            }],
          },
        },
        {
          id: SUBORDER_B,
          suborderNumber: "VSO-1001-B",
          status: "PROCESSING",
          store: { name: "Store B" },
          shipment: null,
        },
      ],
    });
    const service = ordersService({ marketplaceOrder: { findFirst } });

    const result = await service.tracking(CUSTOMER_A, ORDER_A);
    expect(result.suborders).toMatchObject([
      {
        store: { name: "Store A" },
        shipment: {
          status: "IN_TRANSIT",
          events: [{ eventType: "IN_TRANSIT", trackingReference: "TRACK-A" }],
        },
      },
      { store: { name: "Store B" }, shipment: null },
    ]);
    expect(JSON.stringify(result)).not.toContain("private staff note");
    expect(JSON.stringify(result)).not.toContain("private exception note");
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: ORDER_A, customerId: CUSTOMER_A },
    }));
  });

  it("represents unpaid pending orders without shipment or payment attempts", async () => {
    const findFirst = asyncMock().mockResolvedValue(orderFixture({
      status: "PENDING_PAYMENT",
      paymentStatus: "UNPAID",
      suborders: [{
        id: SUBORDER_A,
        suborderNumber: "VSO-1001-A",
        status: "PENDING_PAYMENT",
        subtotalKobo: 2500n,
        createdAt: new Date("2026-03-04T10:00:00.000Z"),
        updatedAt: new Date("2026-03-04T10:00:00.000Z"),
        store: { id: SUBORDER_A, name: "Store A", slug: "store-a" },
        vendor: { id: SUBORDER_A, displayName: "Vendor A" },
        items: [],
        shipment: null,
      }],
      paymentAttempts: [],
    }));
    const service = ordersService({ marketplaceOrder: { findFirst } });

    await expect(service.detail(CUSTOMER_A, ORDER_A)).resolves.toMatchObject({
      status: "PENDING_PAYMENT",
      paymentStatus: "UNPAID",
      paymentHistory: [],
      suborders: [{ status: "PENDING_PAYMENT", logistics: null }],
    });
  });

  it("returns empty history with bounded pagination scoped to the customer", async () => {
    const findMany = asyncMock().mockResolvedValue([]);
    const count = asyncMock().mockResolvedValue(0);
    const service = ordersService({
      marketplaceOrder: { findMany, count },
      $transaction: jest.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    });

    await expect(service.list(CUSTOMER_A, 3, 200)).resolves.toMatchObject({
      items: [],
      pagination: { page: 3, pageSize: 100, total: 0, totalPages: 0 },
    });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { customerId: CUSTOMER_A },
      skip: 200,
      take: 100,
    }));
    expect(count).toHaveBeenCalledWith({ where: { customerId: CUSTOMER_A } });
  });

  it("serializes parent fulfilment and payment states in the order list", async () => {
    const findMany = asyncMock().mockResolvedValue([
      {
        id: ORDER_A,
        orderNumber: "SPM-1001",
        status: "PENDING_PAYMENT",
        paymentStatus: "UNPAID",
        currency: "NGN",
        totalPayableKobo: 1000n,
        createdAt: new Date("2026-03-04T10:00:00.000Z"),
        items: [{ quantity: 1 }],
        suborders: [{ status: "PENDING_PAYMENT" }],
      },
      {
        id: ORDER_B,
        orderNumber: "SPM-1002",
        status: "FULFILLED",
        paymentStatus: "PAID",
        currency: "NGN",
        totalPayableKobo: 2000n,
        createdAt: new Date("2026-03-03T10:00:00.000Z"),
        items: [{ quantity: 2 }],
        suborders: [{ status: "FULFILLED" }, { status: "FULFILLED" }],
      },
    ]);
    const count = asyncMock().mockResolvedValue(2);
    const service = ordersService({
      marketplaceOrder: { findMany, count },
      $transaction: jest.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    });

    await expect(service.list(CUSTOMER_A)).resolves.toMatchObject({
      items: [
        { status: "PENDING_PAYMENT", paymentStatus: "UNPAID", fulfilmentStatuses: ["PENDING_PAYMENT"] },
        { status: "FULFILLED", paymentStatus: "PAID", fulfilmentStatuses: ["FULFILLED"] },
      ],
      pagination: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
    });
  });
});

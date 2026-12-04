import { jest } from "@jest/globals";
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { VendorOrdersService } from "../src/vendor/vendor-orders.service.js";
import {
  PaymentStatus,
  StoreMembershipRole,
  StoreMembershipStatus,
  StoreStatus,
  VendorStatus,
  VendorSuborderStatus,
} from "../src/generated/prisma/client.js";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
const STORE_ID = "123e4567-e89b-42d3-a456-426614174001";
const VENDOR_ID = "123e4567-e89b-42d3-a456-426614174002";
const ORDER_ID = "123e4567-e89b-42d3-a456-426614174003";
const SUBORDER_ID = "123e4567-e89b-42d3-a456-426614174004";

function asyncMock() {
  return jest.fn<(...args: unknown[]) => Promise<unknown>>();
}

function store(ownerUserId = USER_ID) {
  return {
    id: STORE_ID,
    vendorId: VENDOR_ID,
    ownerUserId,
    status: StoreStatus.ACTIVE,
    vendor: { id: VENDOR_ID, status: VendorStatus.APPROVED },
  };
}

describe("Phase 3.5 vendor fulfilment", () => {
  it("allows the store owner to begin processing a paid suborder", async () => {
    const transaction = {
      vendorSuborder: {
        findFirst: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          status: VendorSuborderStatus.CONFIRMED,
          order: { id: ORDER_ID, status: "CONFIRMED", paymentStatus: PaymentStatus.PAID },
        }),
        findMany: asyncMock().mockResolvedValue([
          { status: VendorSuborderStatus.PROCESSING },
        ]),
        updateMany: asyncMock().mockResolvedValue({ count: 1 }),
        findUnique: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          suborderNumber: "VSO-0001",
          status: VendorSuborderStatus.PROCESSING,
        }),
      },
      marketplaceOrder: {
        updateMany: asyncMock().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const service = new VendorOrdersService(prisma as unknown as PrismaService, audit as unknown as AuditLogService);

    await expect(service.beginProcessing(USER_ID, STORE_ID, SUBORDER_ID))
      .resolves.toEqual(expect.objectContaining({ status: VendorSuborderStatus.PROCESSING }));
  });

  it("rejects unpaid suborders", async () => {
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      vendorSuborder: {
        findFirst: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          status: VendorSuborderStatus.CONFIRMED,
          order: { id: ORDER_ID, status: "CONFIRMED", paymentStatus: PaymentStatus.UNPAID },
        }),
      },
      $transaction: jest.fn(async (callback: (client: Record<string, unknown>) => Promise<unknown>) => callback({
        vendorSuborder: prisma.vendorSuborder,
      })),
    };
    const service = new VendorOrdersService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.beginProcessing(USER_ID, STORE_ID, SUBORDER_ID))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("rejects cancelled parent orders even when payment had succeeded", async () => {
    const transaction = {
      vendorSuborder: {
        findFirst: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          status: VendorSuborderStatus.CONFIRMED,
          order: { id: ORDER_ID, status: "CANCELLED", paymentStatus: PaymentStatus.PAID },
        }),
      },
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const service = new VendorOrdersService(
      prisma as unknown as PrismaService,
      { record: asyncMock() } as unknown as AuditLogService,
    );

    await expect(service.beginProcessing(USER_ID, STORE_ID, SUBORDER_ID))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("allows an active manager and rejects a regular member action", async () => {
    const transaction = {
      vendorSuborder: {
        findFirst: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          status: VendorSuborderStatus.CONFIRMED,
          order: { id: ORDER_ID, status: "CONFIRMED", paymentStatus: PaymentStatus.PAID },
        }),
        findMany: asyncMock().mockResolvedValue([
          { status: VendorSuborderStatus.PROCESSING },
        ]),
        updateMany: asyncMock().mockResolvedValue({ count: 1 }),
        findUnique: asyncMock().mockResolvedValue({ id: SUBORDER_ID, status: VendorSuborderStatus.PROCESSING }),
      },
      marketplaceOrder: { updateMany: asyncMock().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store("123e4567-e89b-42d3-a456-426614174099")) },
      storeMembership: {
        findUnique: asyncMock()
          .mockResolvedValueOnce({ status: StoreMembershipStatus.ACTIVE, role: StoreMembershipRole.MANAGER })
          .mockResolvedValueOnce({ status: StoreMembershipStatus.ACTIVE, role: StoreMembershipRole.MANAGER }),
      },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const service = new VendorOrdersService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);
    await expect(service.beginProcessing(USER_ID, STORE_ID, SUBORDER_ID))
      .resolves.toEqual(expect.objectContaining({ status: VendorSuborderStatus.PROCESSING }));

    prisma.storeMembership.findUnique = asyncMock()
      .mockResolvedValue({ status: StoreMembershipStatus.ACTIVE, role: StoreMembershipRole.MEMBER });
    await expect(service.beginProcessing(USER_ID, STORE_ID, SUBORDER_ID))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("does not let a vendor access or update another store suborder", async () => {
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      vendorSuborder: { findFirst: asyncMock().mockResolvedValue(null) },
    };
    const service = new VendorOrdersService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.detail(USER_ID, STORE_ID, SUBORDER_ID))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it("does not reveal a suborder when the user has no active membership in its store", async () => {
    const prisma = {
      vendorSuborder: {
        findUnique: asyncMock().mockResolvedValue({ storeId: STORE_ID }),
        findFirst: asyncMock(),
      },
      store: {
        findUnique: asyncMock().mockResolvedValue(
          store("123e4567-e89b-42d3-a456-426614174099"),
        ),
      },
      storeMembership: {
        findUnique: asyncMock().mockResolvedValue(null),
      },
    };
    const service = new VendorOrdersService(
      prisma as unknown as PrismaService,
      { record: asyncMock() } as unknown as AuditLogService,
    );

    await expect(service.detailForUser(USER_ID, SUBORDER_ID))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.vendorSuborder.findFirst).not.toHaveBeenCalled();
  });

  it("requires PROCESSING before ready-for-dispatch", async () => {
    const transaction = {
      vendorSuborder: {
        findFirst: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          status: VendorSuborderStatus.CONFIRMED,
          order: { id: ORDER_ID, status: "CONFIRMED", paymentStatus: PaymentStatus.PAID },
        }),
      },
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const service = new VendorOrdersService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.readyForDispatch(USER_ID, STORE_ID, SUBORDER_ID))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it("aggregates a single fulfilled suborder to a partially fulfilled parent", async () => {
    const transaction = {
      vendorSuborder: {
        findFirst: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          status: VendorSuborderStatus.PROCESSING,
          order: { id: ORDER_ID, status: "PROCESSING", paymentStatus: PaymentStatus.PAID },
        }),
        updateMany: asyncMock().mockResolvedValue({ count: 1 }),
        findMany: asyncMock().mockResolvedValue([
          { status: VendorSuborderStatus.FULFILLED },
          { status: VendorSuborderStatus.PROCESSING },
        ]),
        findUnique: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          suborderNumber: "VSO-0001",
          status: VendorSuborderStatus.FULFILLED,
        }),
      },
      marketplaceOrder: {
        updateMany: asyncMock().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const service = new VendorOrdersService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.readyForDispatch(USER_ID, STORE_ID, SUBORDER_ID))
      .resolves.toEqual(expect.objectContaining({ status: VendorSuborderStatus.FULFILLED }));
    expect(transaction.marketplaceOrder.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "PARTIALLY_FULFILLED" },
      }),
    );
  });

  it("marks the parent fulfilled only when every non-cancelled suborder is fulfilled", async () => {
    const transaction = {
      vendorSuborder: {
        findFirst: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          status: VendorSuborderStatus.PROCESSING,
          order: { id: ORDER_ID, status: "PARTIALLY_FULFILLED", paymentStatus: PaymentStatus.PAID },
        }),
        updateMany: asyncMock().mockResolvedValue({ count: 1 }),
        findMany: asyncMock().mockResolvedValue([
          { status: VendorSuborderStatus.FULFILLED },
          { status: VendorSuborderStatus.FULFILLED },
          { status: VendorSuborderStatus.CANCELLED },
        ]),
        findUnique: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          suborderNumber: "VSO-0001",
          status: VendorSuborderStatus.FULFILLED,
        }),
      },
      marketplaceOrder: {
        updateMany: asyncMock().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const service = new VendorOrdersService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await service.readyForDispatch(USER_ID, STORE_ID, SUBORDER_ID);
    expect(transaction.marketplaceOrder.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "FULFILLED" },
      }),
    );
  });

  it("rejects inactive and suspended stores", async () => {
    const inactiveStore = { ...store(), status: StoreStatus.INACTIVE };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(inactiveStore) },
    };
    const service = new VendorOrdersService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.detail(USER_ID, STORE_ID, SUBORDER_ID))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects mutations by inactive managers before opening a transaction", async () => {
    const prisma = {
      store: {
        findUnique: asyncMock().mockResolvedValue(
          store("123e4567-e89b-42d3-a456-426614174099"),
        ),
      },
      storeMembership: {
        findUnique: asyncMock()
          .mockResolvedValueOnce({ status: StoreMembershipStatus.ACTIVE })
          .mockResolvedValueOnce({
            status: StoreMembershipStatus.REVOKED,
            role: StoreMembershipRole.MANAGER,
          }),
      },
      $transaction: jest.fn(),
    };
    const service = new VendorOrdersService(
      prisma as unknown as PrismaService,
      { record: asyncMock() } as unknown as AuditLogService,
    );

    await expect(service.beginProcessing(USER_ID, STORE_ID, SUBORDER_ID))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects duplicate and out-of-order transitions without updating the suborder", async () => {
    const transaction = {
      vendorSuborder: {
        findFirst: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          status: VendorSuborderStatus.PROCESSING,
          order: { id: ORDER_ID, status: "PROCESSING", paymentStatus: PaymentStatus.PAID },
        }),
        updateMany: asyncMock(),
      },
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const service = new VendorOrdersService(
      prisma as unknown as PrismaService,
      { record: asyncMock() } as unknown as AuditLogService,
    );

    await expect(service.beginProcessing(USER_ID, STORE_ID, SUBORDER_ID))
      .rejects.toBeInstanceOf(ConflictException);
    expect(transaction.vendorSuborder.updateMany).not.toHaveBeenCalled();
  });

  it("does not consume inventory during fulfilment and does not expose operations-only shipment fields", async () => {
    const shipment = {
      status: "PICKUP_SCHEDULED",
      pickupStatus: "SCHEDULED",
      deliveryStatus: "PENDING",
      trackingReference: "TRACK-1",
      logisticsProviderName: "Carrier",
      pickupScheduledAt: new Date("2026-01-01T10:00:00Z"),
      pickupConfirmedAt: null,
      dispatchedAt: null,
      inTransitAt: null,
      outForDeliveryAt: null,
      deliveredAt: null,
      deliveryFailedAt: null,
      deliveryFailureReason: "private failure detail",
      exceptionNote: "private operations note",
      assignedToUserId: USER_ID,
      proofOfDeliveryObjectKey: "private/proof",
      events: [{
        eventType: "PICKUP_SCHEDULED",
        occurredAt: new Date("2026-01-01T09:00:00Z"),
        trackingReference: "TRACK-1",
        notes: "private scheduling note",
        metadata: { internal: true },
      }],
    };
    const transaction = {
      vendorSuborder: {
        findFirst: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          status: VendorSuborderStatus.PROCESSING,
          order: { id: ORDER_ID, status: "PROCESSING", paymentStatus: PaymentStatus.PAID },
        }),
        findMany: asyncMock().mockResolvedValue([
          { status: VendorSuborderStatus.FULFILLED },
        ]),
        updateMany: asyncMock().mockResolvedValue({ count: 1 }),
        findUnique: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          suborderNumber: "VSO-0001",
          status: VendorSuborderStatus.FULFILLED,
        }),
      },
      marketplaceOrder: { updateMany: asyncMock().mockResolvedValue({ count: 1 }) },
      inventoryReservation: { updateMany: asyncMock() },
      inventoryBalance: { update: asyncMock() },
    };
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue(store()) },
      vendorSuborder: {
        findFirst: asyncMock().mockResolvedValue({
          id: SUBORDER_ID,
          suborderNumber: "VSO-0001",
          status: VendorSuborderStatus.PROCESSING,
          createdAt: new Date("2026-01-01T08:00:00Z"),
          updatedAt: new Date("2026-01-01T08:00:00Z"),
          subtotalKobo: 12500n,
          order: {
            id: ORDER_ID,
            orderNumber: "ORD-0001",
            status: "PROCESSING",
            paymentStatus: PaymentStatus.PAID,
            currency: "NGN",
            addressRecipientName: "Recipient",
            addressRecipientPhone: "+2348000000000",
            addressState: "State",
            addressCity: "City",
            addressLga: "LGA",
            addressNeighborhood: null,
            addressStreet: "Street",
            addressBuilding: null,
            addressLandmark: null,
            addressInstructions: null,
          },
          items: [{
            id: "item-1",
            productName: "Product",
            listingTitle: null,
            variantDescription: null,
            vendorSku: "SKU-1",
            quantity: 1,
            unitPriceKobo: 12500n,
            lineTotalKobo: 12500n,
            imageObjectKey: "private/image",
          }],
          shipment,
        }),
      },
      auditLog: { findMany: asyncMock().mockResolvedValue([]) },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const service = new VendorOrdersService(
      prisma as unknown as PrismaService,
      { record: asyncMock().mockResolvedValue(undefined) } as unknown as AuditLogService,
    );

    await service.readyForDispatch(USER_ID, STORE_ID, SUBORDER_ID);
    const detail = await service.detail(USER_ID, STORE_ID, SUBORDER_ID);

    expect(transaction.inventoryReservation.updateMany).not.toHaveBeenCalled();
    expect(transaction.inventoryBalance.update).not.toHaveBeenCalled();
    expect(detail.logistics).not.toHaveProperty("deliveryFailureReason");
    expect(detail.logistics).not.toHaveProperty("exceptionNote");
    expect(detail.logistics).not.toHaveProperty("assignedToUserId");
    expect(detail.logistics?.events[0]).not.toHaveProperty("notes");
    expect(detail.items[0]).not.toHaveProperty("imageObjectKey");
    expect(detail.customer).not.toHaveProperty("email");
    expect(detail.customer.address).not.toHaveProperty("customLabel");
  });
});

import { describe, expect, it, jest } from "@jest/globals";
import { LogisticsService } from "../src/logistics/logistics.service.js";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  type ExecutionContext,
} from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { LogisticsController } from "../src/logistics/logistics.controller.js";
import { AccessAuthGuard } from "../src/identity/security/access-auth.guard.js";
import { AuthenticatedPrincipalGuard } from "../src/identity/security/authenticated-principal.guard.js";
import { REQUIRED_PERMISSION } from "../src/identity/security/permission.decorator.js";
import { PermissionGuard } from "../src/identity/security/permission.guard.js";

function asyncMock<T>(value: T) {
  return jest.fn(async (...args: unknown[]) => {
    void args;
    return value;
  });
}

function createHarness(shipment: Record<string, unknown>) {
  const tx = {
    logisticsShipment: {
      findUnique: asyncMock(shipment),
      update: asyncMock(shipment),
      updateMany: asyncMock({ count: 1 }),
      findMany: asyncMock([shipment]),
      count: asyncMock(0),
      create: asyncMock(shipment),
    },
    logisticsShipmentEvent: {
      create: asyncMock({ id: "event-1" }),
    },
    user: {
      findUnique: asyncMock({
        id: "staff-1",
        roleAssignments: [{ role: { code: "OPERATIONS" } }],
      }),
    },
    vendorSuborder: {
      findUnique: asyncMock(null),
      findMany: asyncMock([]),
    },
    marketplaceOrder: { update: asyncMock({}) },
  };
  const prisma = {
    ...tx,
    $transaction: jest.fn(async (operation: unknown) => {
      if (Array.isArray(operation)) return Promise.all(operation);
      if (typeof operation === "function") {
        return (operation as (client: typeof tx) => unknown)(tx);
      }
      return operation;
    }),
  };
  const audit = { record: asyncMock(undefined) };
  return {
    service: new LogisticsService(prisma as never, audit as never),
    tx,
    audit,
  };
}

describe("Operations logistics lifecycle", () => {
  it("schedules pickup only for fulfilled, paid suborders", async () => {
    const shipment = {
      id: "shipment-1",
      suborderId: "suborder-1",
      status: "AWAITING_PICKUP",
      pickupStatus: "NOT_SCHEDULED",
      deliveryStatus: "PENDING",
      trackingReference: null,
      suborder: {
        status: "CONFIRMED",
        order: { id: "order-1", status: "CONFIRMED", paymentStatus: "PAID" },
      },
    };
    const { service } = createHarness(shipment);
    await expect(service.schedulePickup("shipment-1", "staff-1", {
      pickupScheduledAt: "2026-12-01T10:00:00.000Z",
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it("rejects pickup confirmation before scheduling", async () => {
    const shipment = {
      id: "shipment-1",
      suborderId: "suborder-1",
      status: "AWAITING_PICKUP",
      pickupStatus: "NOT_SCHEDULED",
      deliveryStatus: "PENDING",
      trackingReference: null,
      suborder: { status: "FULFILLED", order: { id: "order-1", status: "PROCESSING", paymentStatus: "PAID" } },
    };
    const { service } = createHarness(shipment);
    await expect(service.confirmPickup("shipment-1", "staff-1", {})).rejects.toBeInstanceOf(ConflictException);
  });

  it("requires a reason for failed deliveries", async () => {
    const shipment = {
      id: "shipment-1",
      suborderId: "suborder-1",
      status: "OUT_FOR_DELIVERY",
      pickupStatus: "CONFIRMED",
      deliveryStatus: "OUT_FOR_DELIVERY",
      trackingReference: null,
      suborder: { status: "FULFILLED", order: { id: "order-1", status: "PROCESSING", paymentStatus: "PAID" } },
    };
    const { service } = createHarness(shipment);
    await expect(service.failDelivery("shipment-1", "staff-1", { reason: "" })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("requires a reason for failed pickups and shipment exceptions", async () => {
    const shipment = {
      id: "shipment-1",
      suborderId: "suborder-1",
      status: "PICKUP_SCHEDULED",
      pickupStatus: "SCHEDULED",
      deliveryStatus: "PENDING",
      trackingReference: null,
      suborder: { status: "FULFILLED", order: { id: "order-1", status: "PROCESSING", paymentStatus: "PAID" } },
    };
    const { service, tx } = createHarness(shipment);

    await expect(service.failPickup("shipment-1", "staff-1", { reason: " " })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.reportException("shipment-1", "staff-1", { note: " " })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.logisticsShipment.update).not.toHaveBeenCalled();
  });

  it("rejects duplicate delivery completion", async () => {
    const shipment = {
      id: "shipment-1",
      suborderId: "suborder-1",
      status: "DELIVERED",
      pickupStatus: "CONFIRMED",
      deliveryStatus: "DELIVERED",
      trackingReference: null,
      suborder: { status: "FULFILLED", order: { id: "order-1", status: "PROCESSING", paymentStatus: "PAID" } },
    };
    const { service } = createHarness(shipment);
    await expect(service.completeDelivery("shipment-1", "staff-1", {})).rejects.toBeInstanceOf(ConflictException);
  });

  it("filters and paginates shipment listing using supported operations filters", async () => {
    const shipment = {
      id: "shipment-1",
      shipmentNumber: "SHP-1",
      status: "AWAITING_PICKUP",
      pickupStatus: "NOT_SCHEDULED",
      deliveryStatus: "PENDING",
      trackingReference: null,
      pickupScheduledAt: null,
      pickupConfirmedAt: null,
      deliveredAt: null,
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
      suborder: {
        id: "suborder-1",
        suborderNumber: "SUB-1",
        status: "FULFILLED",
        store: { id: "store-1", name: "Store", slug: "store" },
        vendor: { id: "vendor-1", displayName: "Vendor" },
        order: { id: "order-1", orderNumber: "ORD-1", status: "PROCESSING" },
      },
    };
    const { service, tx } = createHarness(shipment);
    tx.logisticsShipment.findMany.mockResolvedValue([shipment]);
    tx.logisticsShipment.count
      .mockResolvedValueOnce(41)
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(4)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(6)
      .mockResolvedValueOnce(7)
      .mockResolvedValueOnce(8)
      .mockResolvedValueOnce(9)
      .mockResolvedValueOnce(10);

    const result = await service.list({
      page: 3,
      pageSize: 5,
      status: "AWAITING_PICKUP",
      storeId: "store-1",
      vendorId: "vendor-1",
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-02T00:00:00.000Z",
      search: "customer@example.test",
      exceptionOnly: "true",
      pickupDue: "UPCOMING",
    });

    const query = tx.logisticsShipment.findMany.mock.calls[0]?.[0];
    expect(query).toMatchObject({
      where: {
        status: "AWAITING_PICKUP",
        suborder: { storeId: "store-1", vendorId: "vendor-1" },
        createdAt: {
          gte: new Date("2026-12-01T00:00:00.000Z"),
          lte: new Date("2026-12-02T00:00:00.000Z"),
        },
        AND: expect.arrayContaining([
          expect.objectContaining({ pickupScheduledAt: expect.any(Object) }),
          expect.objectContaining({ OR: expect.any(Array) }),
        ]),
      },
      skip: 10,
      take: 5,
    });
    expect(JSON.stringify(query)).toContain("customer@example.test");
    expect(result.pagination).toEqual({ page: 3, pageSize: 5, total: 41, totalPages: 9 });
    expect(result.metrics).toEqual({
      awaitingScheduling: 5,
      awaitingPickup: 5,
      scheduledPickups: 4,
      overduePickups: 2,
      pickupsAwaitingCollection: 2,
      pickedUp: 1,
      inTransit: 6,
      outForDelivery: 7,
      delivered: 8,
      failed: 9,
      exceptions: 10,
    });
    expect(result.items[0]?.suborder.vendor?.displayName).toBe("Vendor");
  });

  it("rejects duplicate dispatch after a shipment is already in transit", async () => {
    const shipment = {
      id: "shipment-1",
      status: "IN_TRANSIT",
      pickupStatus: "CONFIRMED",
      suborder: { status: "FULFILLED", order: { paymentStatus: "PAID" } },
    };
    const { service, tx } = createHarness(shipment);

    await expect(service.dispatch("shipment-1", "staff-1", {})).rejects.toBeInstanceOf(ConflictException);
    expect(tx.logisticsShipment.update).not.toHaveBeenCalled();
    expect(tx.logisticsShipmentEvent.create).not.toHaveBeenCalled();
  });

  it("records shipment event and audit history for a successful pickup", async () => {
    const shipment = {
      id: "shipment-1",
      suborderId: "suborder-1",
      status: "PICKUP_SCHEDULED",
      pickupStatus: "SCHEDULED",
      deliveryStatus: "PENDING",
      trackingReference: null,
      suborder: { status: "FULFILLED", order: { paymentStatus: "PAID" } },
    };
    const { service, tx, audit } = createHarness(shipment);

    await service.confirmPickup("shipment-1", "staff-1", { notes: "Collected" });

    expect(tx.logisticsShipmentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ eventType: "PICKUP_CONFIRMED", notes: "Collected" }),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "LOGISTICS.SHIPMENT_UPDATED",
        targetId: "shipment-1",
        outcome: "SUCCESS",
      }),
      tx,
    );
  });

  it("returns delivery event history and the existing reattempt date without internal metadata", async () => {
    const shipment = {
      id: "shipment-1",
      shipmentNumber: "SHP-1",
      status: "DELIVERY_FAILED",
      pickupStatus: "CONFIRMED",
      deliveryStatus: "FAILED",
      trackingReference: null,
      pickupScheduledAt: null,
      pickupConfirmedAt: null,
      deliveredAt: null,
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
      suborder: {
        id: "suborder-1",
        suborderNumber: "SUB-1",
        status: "FULFILLED",
        store: { id: "store-1", name: "Store", slug: "store" },
        vendor: { id: "vendor-1", displayName: "Vendor" },
        order: {
          id: "order-1",
          orderNumber: "ORD-1",
          status: "PROCESSING",
          addressRecipientName: "Recipient",
          addressRecipientPhone: "+2348000000000",
          addressStreet: "1 Market Road",
          addressCity: "Lagos",
        },
      },
      events: [{
        id: "event-1",
        eventType: "DELIVERY_FAILED",
        occurredAt: new Date("2026-12-02T10:00:00.000Z"),
        notes: "No answer",
        trackingReference: null,
        metadata: { reattemptAt: "2026-12-03T10:00:00.000Z", internal: "omit" },
      }],
      proofOfDeliveryObjectKey: "private/proof/object",
    };
    const { service } = createHarness(shipment);

    const detail = await service.detail("shipment-1");

    expect(detail.deliveryInformation).toMatchObject({
      recipientName: "Recipient",
      recipientPhone: "+2348000000000",
      streetAddress: "1 Market Road",
      city: "Lagos",
    });
    expect(detail.events).toEqual([
      expect.objectContaining({
        eventType: "DELIVERY_FAILED",
        reattemptAt: "2026-12-03T10:00:00.000Z",
      }),
    ]);
    expect(JSON.stringify(detail)).not.toContain("private/proof/object");
    expect(JSON.stringify(detail)).not.toContain('"internal"');
  });

  it("does not reveal a shipment that does not exist", async () => {
    const { service } = createHarness(null as never);
    await expect(service.detail("missing")).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("Logistics permission separation", () => {
  function createPermissionGuard(permission: string, rolePermissions: string[]) {
    const reflector = {
      getAllAndOverride: () => permission,
    } as unknown as Reflector;
    const prisma = {
      userRole: {
        findMany: jest.fn(async () => [{
          role: {
            code: "OPERATIONS",
            permissions: rolePermissions.map((code) => ({ permission: { code } })),
          },
        }]),
      },
    };
    const guard = new PermissionGuard(reflector, prisma as never);
    const context = {
      getHandler: () => LogisticsController.prototype.list,
      getClass: () => LogisticsController,
      switchToHttp: () => ({ getRequest: () => ({ user: { id: "staff-1" } }) }),
    };
    return { guard, context };
  }

  it("protects reads with LOGISTICS_VIEW and mutations with LOGISTICS_MANAGE", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, LogisticsController)).toEqual([
      AccessAuthGuard,
      AuthenticatedPrincipalGuard,
      PermissionGuard,
    ]);
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, LogisticsController.prototype.list)).toBe("LOGISTICS_VIEW");
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, LogisticsController.prototype.detail)).toBe("LOGISTICS_VIEW");
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, LogisticsController.prototype.schedulePickup)).toBe("LOGISTICS_MANAGE");
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, LogisticsController.prototype.completeDelivery)).toBe("LOGISTICS_MANAGE");
  });

  it("allows read-only logistics staff to view but not mutate shipments", async () => {
    const viewGuard = createPermissionGuard("LOGISTICS_VIEW", ["LOGISTICS_VIEW"]);
    await expect(
      viewGuard.guard.canActivate(viewGuard.context as unknown as ExecutionContext),
    ).resolves.toBe(true);

    const manageGuard = createPermissionGuard("LOGISTICS_MANAGE", ["LOGISTICS_VIEW"]);
    await expect(
      manageGuard.guard.canActivate(manageGuard.context as unknown as ExecutionContext),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("denies shipment access without LOGISTICS_VIEW", async () => {
    const viewGuard = createPermissionGuard("LOGISTICS_VIEW", []);
    await expect(
      viewGuard.guard.canActivate(viewGuard.context as unknown as ExecutionContext),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

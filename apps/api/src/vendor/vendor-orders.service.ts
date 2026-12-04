import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  PaymentStatus,
  Prisma,
  StoreMembershipRole,
  StoreMembershipStatus,
  StoreStatus,
  VendorStatus,
  VendorSuborderStatus,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";

@Injectable()
export class VendorOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  async list(
    userId: string,
    storeId: string,
    options: {
      page?: number;
      pageSize?: number;
      status?: string;
      search?: string;
    } = {},
  ) {
    const store = await this.requireStoreAccess(userId, storeId);
    const page = Number.isInteger(options.page) && (options.page ?? 0) > 0 ? options.page! : 1;
    const pageSize = Number.isInteger(options.pageSize)
      ? Math.min(100, Math.max(1, options.pageSize!))
      : 20;
    const status = this.parseStatusFilter(options.status);
    const search = options.search?.trim();

    const where: Prisma.VendorSuborderWhereInput = {
      storeId: store.id,
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { suborderNumber: { contains: search, mode: "insensitive" } },
              { order: { orderNumber: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.vendorSuborder.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              paymentStatus: true,
              currency: true,
              createdAt: true,
            },
          },
          items: {
            select: { quantity: true, lineTotalKobo: true },
          },
          shipment: {
            select: {
              status: true,
              pickupStatus: true,
              deliveryStatus: true,
              trackingReference: true,
              pickupScheduledAt: true,
              pickupConfirmedAt: true,
              deliveredAt: true,
            },
          },
        },
      }),
      this.prisma.vendorSuborder.count({ where }),
    ]);

    return {
      items: items.map((suborder) => ({
        id: suborder.id,
        suborderNumber: suborder.suborderNumber,
        status: suborder.status,
        paymentStatus: suborder.order.paymentStatus,
        parentOrderId: suborder.order.id,
        parentOrderNumber: suborder.order.orderNumber,
        currency: suborder.order.currency,
        createdAt: suborder.createdAt,
        subtotalKobo: suborder.subtotalKobo.toString(),
        productCount: suborder.items.length,
        quantity: suborder.items.reduce((sum, item) => sum + item.quantity, 0),
        logistics: suborder.shipment
          ? {
              status: suborder.shipment.status,
              pickupStatus: suborder.shipment.pickupStatus,
              deliveryStatus: suborder.shipment.deliveryStatus,
              trackingReference: suborder.shipment.trackingReference,
              pickupScheduledAt: suborder.shipment.pickupScheduledAt,
              pickupConfirmedAt: suborder.shipment.pickupConfirmedAt,
              deliveredAt: suborder.shipment.deliveredAt,
            }
          : null,
      })),
      metrics: await this.metricsForStore(store.id),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async detailForUser(userId: string, vendorOrderId: string) {
    const suborder = await this.prisma.vendorSuborder.findUnique({
      where: { id: vendorOrderId },
      select: { storeId: true },
    });
    if (!suborder) throw new NotFoundException("Vendor order not found.");
    return this.detail(userId, suborder.storeId, vendorOrderId);
  }

  async detail(userId: string, storeId: string, vendorOrderId: string) {
    const store = await this.requireStoreAccess(userId, storeId);
    const suborder = await this.prisma.vendorSuborder.findFirst({
      where: { id: vendorOrderId, storeId: store.id },
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            paymentStatus: true,
            currency: true,
            addressRecipientName: true,
            addressRecipientPhone: true,
            addressState: true,
            addressCity: true,
            addressLga: true,
            addressNeighborhood: true,
            addressStreet: true,
            addressBuilding: true,
            addressLandmark: true,
            addressInstructions: true,
          },
        },
        items: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            productName: true,
            listingTitle: true,
            variantDescription: true,
            vendorSku: true,
            quantity: true,
            unitPriceKobo: true,
            lineTotalKobo: true,
          },
        },
        shipment: {
          select: {
            status: true,
            pickupStatus: true,
            deliveryStatus: true,
            trackingReference: true,
            logisticsProviderName: true,
            pickupScheduledAt: true,
            pickupConfirmedAt: true,
            dispatchedAt: true,
            inTransitAt: true,
            outForDeliveryAt: true,
            deliveredAt: true,
            deliveryFailedAt: true,
            events: {
              orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
              select: {
                eventType: true,
                occurredAt: true,
                trackingReference: true,
              },
            },
          },
        },
      },
    });
    if (!suborder) throw new NotFoundException("Vendor order not found.");

    const history = await this.prisma.auditLog.findMany({
      where: {
        targetType: "VendorSuborder",
        targetId: suborder.id,
        action: {
          in: [
            "VENDOR.SUBORDER_PROCESSING_STARTED",
            "VENDOR.SUBORDER_READY_FOR_DISPATCH",
            "VENDOR.SUBORDER_INVALID_TRANSITION",
          ],
        },
      },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: 50,
      select: {
        action: true,
        occurredAt: true,
        actorUserId: true,
        outcome: true,
        metadata: true,
      },
    });

    return {
      id: suborder.id,
      storeId: store.id,
      suborderNumber: suborder.suborderNumber,
      status: suborder.status,
      createdAt: suborder.createdAt,
      updatedAt: suborder.updatedAt,
      parentOrder: {
        id: suborder.order.id,
        orderNumber: suborder.order.orderNumber,
        status: suborder.order.status,
        paymentStatus: suborder.order.paymentStatus,
      },
      subtotalKobo: suborder.subtotalKobo.toString(),
      currency: suborder.order.currency,
      logistics: suborder.shipment
        ? {
            status: suborder.shipment.status,
            pickupStatus: suborder.shipment.pickupStatus,
            deliveryStatus: suborder.shipment.deliveryStatus,
            trackingReference: suborder.shipment.trackingReference,
            logisticsProviderName: suborder.shipment.logisticsProviderName,
            pickupScheduledAt: suborder.shipment.pickupScheduledAt,
            pickupConfirmedAt: suborder.shipment.pickupConfirmedAt,
            dispatchedAt: suborder.shipment.dispatchedAt,
            inTransitAt: suborder.shipment.inTransitAt,
            outForDeliveryAt: suborder.shipment.outForDeliveryAt,
            deliveredAt: suborder.shipment.deliveredAt,
            deliveryFailedAt: suborder.shipment.deliveryFailedAt,
            events: suborder.shipment.events.map((event) => ({
              eventType: event.eventType,
              occurredAt: event.occurredAt,
              trackingReference: event.trackingReference,
            })),
          }
        : null,
      customer: {
        recipientName: suborder.order.addressRecipientName,
        recipientPhone: suborder.order.addressRecipientPhone,
        address: {
          state: suborder.order.addressState,
          city: suborder.order.addressCity,
          lga: suborder.order.addressLga,
          neighborhood: suborder.order.addressNeighborhood,
          streetAddress: suborder.order.addressStreet,
          buildingDetails: suborder.order.addressBuilding,
          landmark: suborder.order.addressLandmark,
          deliveryInstructions: suborder.order.addressInstructions,
        },
      },
      items: suborder.items.map((item) => ({
        id: item.id,
        productName: item.productName,
        listingTitle: item.listingTitle,
        variantDescription: item.variantDescription,
        vendorSku: item.vendorSku,
        quantity: item.quantity,
        unitPriceKobo: item.unitPriceKobo.toString(),
        lineTotalKobo: item.lineTotalKobo.toString(),
      })),
      history: history.reverse().map((event) => ({
        action: event.action,
        statusTransition:
          event.metadata && typeof event.metadata === "object"
            ? (event.metadata as Record<string, unknown>)
            : null,
        occurredAt: event.occurredAt,
        outcome: event.outcome,
      })),
    };
  }

  async beginProcessing(userId: string, storeId: string, vendorOrderId: string) {
    return this.transition(
      userId,
      storeId,
      vendorOrderId,
      VendorSuborderStatus.CONFIRMED,
      VendorSuborderStatus.PROCESSING,
      "VENDOR.SUBORDER_PROCESSING_STARTED",
    );
  }

  async readyForDispatch(userId: string, storeId: string, vendorOrderId: string) {
    return this.transition(
      userId,
      storeId,
      vendorOrderId,
      VendorSuborderStatus.PROCESSING,
      VendorSuborderStatus.FULFILLED,
      "VENDOR.SUBORDER_READY_FOR_DISPATCH",
    );
  }

  private async transition(
    userId: string,
    storeId: string,
    vendorOrderId: string,
    fromStatus: VendorSuborderStatus,
    toStatus: VendorSuborderStatus,
    action: string,
  ) {
    const store = await this.requireStoreWrite(userId, storeId);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const suborder = await transaction.vendorSuborder.findFirst({
          where: { id: vendorOrderId, storeId: store.id },
          include: { order: { select: { id: true, status: true, paymentStatus: true } } },
        });
        if (!suborder) throw new NotFoundException("Vendor order not found.");
        if (
          suborder.order.status === "CANCELLED" ||
          suborder.order.paymentStatus !== PaymentStatus.PAID
        ) {
          throw new ConflictException("Only paid, non-cancelled vendor orders can be processed.");
        }
        if (suborder.status !== fromStatus) {
          throw new ConflictException(
            suborder.status === toStatus
              ? "The fulfilment action has already been applied."
              : "The vendor order is not in an eligible fulfilment state.",
          );
        }

        const transitioned = await transaction.vendorSuborder.updateMany({
          where: { id: suborder.id, storeId: store.id, status: fromStatus },
          data: { status: toStatus },
        });
        if (transitioned.count !== 1) {
          throw new ConflictException("The vendor order changed before the action could complete.");
        }

        await this.aggregateParentFulfilment(transaction, suborder.order.id);

        await this.audit.record(
          {
            actorType: AuditActorType.USER,
            actorUserId: userId,
            action,
            targetType: "VendorSuborder",
            targetId: suborder.id,
            outcome: "SUCCESS",
            metadata: {
              resourceType: "VendorSuborder",
              suborderId: suborder.id,
              storeId: store.id,
              orderId: suborder.order.id,
              previousStatus: fromStatus,
              newStatus: toStatus,
            },
          },
          transaction,
        );

        return transaction.vendorSuborder.findUnique({
          where: { id: suborder.id },
          select: {
            id: true,
            suborderNumber: true,
            status: true,
            subtotalKobo: true,
            createdAt: true,
            updatedAt: true,
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      ) {
        throw new ConflictException("The vendor order changed concurrently. Please retry.");
      }
      throw error;
    }
  }

  private async metricsForStore(storeId: string) {
    const [totalOrders, awaitingProcessing, processing, readyForDispatch] =
      await this.prisma.$transaction([
        this.prisma.vendorSuborder.count({ where: { storeId } }),
        this.prisma.vendorSuborder.count({
          where: { storeId, status: VendorSuborderStatus.CONFIRMED },
        }),
        this.prisma.vendorSuborder.count({
          where: { storeId, status: VendorSuborderStatus.PROCESSING },
        }),
        this.prisma.vendorSuborder.count({
          where: { storeId, status: VendorSuborderStatus.FULFILLED },
        }),
      ]);
    return { totalOrders, awaitingProcessing, processing, readyForDispatch };
  }

  private async aggregateParentFulfilment(
    transaction: Prisma.TransactionClient,
    orderId: string,
  ) {
    const suborders = await transaction.vendorSuborder.findMany({
      where: { orderId },
      select: { status: true },
    });
    if (suborders.length === 0) return;

    const relevant = suborders.filter(
      (suborder) => suborder.status !== VendorSuborderStatus.CANCELLED,
    );
    if (relevant.length === 0) return;

    const fulfilledCount = relevant.filter(
      (suborder) => suborder.status === VendorSuborderStatus.FULFILLED,
    ).length;
    let parentStatus: "PROCESSING" | "PARTIALLY_FULFILLED" | "FULFILLED";
    if (fulfilledCount === relevant.length) {
      parentStatus = "FULFILLED";
    } else if (fulfilledCount > 0) {
      parentStatus = "PARTIALLY_FULFILLED";
    } else {
      parentStatus = "PROCESSING";
    }

    await transaction.marketplaceOrder.updateMany({
      where: {
        id: orderId,
        status: { notIn: ["CANCELLED", "COMPLETED"] },
        paymentStatus: PaymentStatus.PAID,
      },
      data: { status: parentStatus },
    });
  }

  private parseStatusFilter(status?: string): VendorSuborderStatus | undefined {
    if (!status) return undefined;
    const values: readonly string[] = [
      "PENDING_PAYMENT",
      "CONFIRMED",
      "PROCESSING",
      "FULFILLED",
      "CANCELLED",
    ];
    if (!values.includes(status)) {
      throw new ConflictException("Unsupported vendor order status.");
    }
    return status as VendorSuborderStatus;
  }

  private async requireStoreAccess(userId: string, storeId: string) {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      include: { vendor: true },
    });
    if (!store) throw new NotFoundException("Store not found.");
    if (
      store.vendor.status !== VendorStatus.APPROVED ||
      store.status !== StoreStatus.ACTIVE
    ) {
      throw new ForbiddenException("The vendor or store is not eligible for fulfilment.");
    }
    if (store.ownerUserId === userId) return store;
    const membership = await this.prisma.storeMembership.findUnique({
      where: { storeId_userId: { storeId, userId } },
      select: { status: true },
    });
    if (!membership || membership.status !== StoreMembershipStatus.ACTIVE) {
      throw new ForbiddenException("You cannot access this store.");
    }
    return store;
  }

  private async requireStoreWrite(userId: string, storeId: string) {
    const store = await this.requireStoreAccess(userId, storeId);
    if (store.ownerUserId === userId) return store;
    const membership = await this.prisma.storeMembership.findUnique({
      where: { storeId_userId: { storeId, userId } },
      select: { status: true, role: true },
    });
    if (
      !membership ||
      membership.status !== StoreMembershipStatus.ACTIVE ||
      membership.role !== StoreMembershipRole.MANAGER
    ) {
      throw new ForbiddenException("Only the owner or an active manager can update fulfilment.");
    }
    return store;
  }
}

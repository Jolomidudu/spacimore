import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  Prisma,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import type { AdminOrderListQueryDto } from "./dto/admin-order-list.dto.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  async list(query: AdminOrderListQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const dateRange = this.dateRange(query.from, query.to);
    const suborderFilter: Prisma.VendorSuborderWhereInput = {
      ...(query.fulfilmentStatus ? { status: query.fulfilmentStatus } : {}),
      ...(query.vendorId ? { vendorId: query.vendorId } : {}),
      ...(query.storeId ? { storeId: query.storeId } : {}),
      ...(query.vendor
        ? {
            vendor: {
              is: {
                displayName: { contains: query.vendor.trim(), mode: "insensitive" },
              },
            },
          }
        : {}),
      ...(query.store
        ? {
            store: {
              is: {
                OR: [
                  { name: { contains: query.store.trim(), mode: "insensitive" } },
                  { slug: { contains: query.store.trim(), mode: "insensitive" } },
                ],
              },
            },
          }
        : {}),
    };
    const hasSuborderFilter = Object.keys(suborderFilter).length > 0;
    const where: Prisma.MarketplaceOrderWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.customer
        ? {
            customer: {
              is: {
                email: { contains: query.customer.trim(), mode: "insensitive" },
              },
            },
          }
        : {}),
      ...(hasSuborderFilter ? { suborders: { some: suborderFilter } } : {}),
      ...(dateRange
        ? {
            createdAt: {
              ...(dateRange.from ? { gte: dateRange.from } : {}),
              ...(dateRange.to ? { lte: dateRange.to } : {}),
            },
          }
        : {}),
    };

    const search = query.search?.trim();
    if (search) {
      const searchConditions: Prisma.MarketplaceOrderWhereInput[] = [
        { orderNumber: { contains: search, mode: "insensitive" } },
        { customer: { is: { email: { contains: search, mode: "insensitive" } } } },
        {
          suborders: {
            some: { suborderNumber: { contains: search, mode: "insensitive" } },
          },
        },
      ];
      if (UUID_PATTERN.test(search)) {
        searchConditions.push({ id: search }, { customerId: search });
      }
      where.OR = searchConditions;
    }

    const orderBy = this.orderBy(query.sortBy ?? "createdAt", query.sortOrder ?? "desc");
    const [orders, total] = await this.prisma.$transaction([
      this.prisma.marketplaceOrder.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          paymentStatus: true,
          currency: true,
          totalPayableKobo: true,
          createdAt: true,
          customer: { select: { id: true, email: true } },
          items: { select: { quantity: true } },
          suborders: { select: { id: true, status: true } },
        },
      }),
      this.prisma.marketplaceOrder.count({ where }),
    ]);

    return {
      items: orders.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        fulfilmentStatuses: [...new Set(order.suborders.map((suborder) => suborder.status))],
        currency: order.currency,
        totalPayableKobo: order.totalPayableKobo.toString(),
        customer: order.customer,
        itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
        suborderCount: order.suborders.length,
        createdAt: order.createdAt,
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async detail(actorId: string, orderId: string) {
    const order = await this.prisma.marketplaceOrder.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        paymentStatus: true,
        currency: true,
        subtotalKobo: true,
        deliveryFeeKobo: true,
        totalPayableKobo: true,
        reservationExpiresAt: true,
        confirmedAt: true,
        cancelledAt: true,
        completedAt: true,
        createdAt: true,
        updatedAt: true,
        customer: {
          select: { id: true, email: true, status: true, createdAt: true },
        },
        addressRecipientName: true,
        addressRecipientPhone: true,
        addressLabel: true,
        addressCustomLabel: true,
        addressState: true,
        addressCity: true,
        addressLga: true,
        addressNeighborhood: true,
        addressStreet: true,
        addressBuilding: true,
        addressLandmark: true,
        addressInstructions: true,
        suborders: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            suborderNumber: true,
            status: true,
            subtotalKobo: true,
            createdAt: true,
            updatedAt: true,
            vendor: { select: { id: true, displayName: true } },
            store: { select: { id: true, name: true, slug: true } },
            items: {
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              select: {
                id: true,
                productName: true,
                productSlug: true,
                listingTitle: true,
                listingVariantId: true,
                catalogProductId: true,
                catalogVariantId: true,
                variantDescription: true,
                vendorSku: true,
                imageObjectKey: true,
                quantity: true,
                unitPriceKobo: true,
                lineTotalKobo: true,
              },
            },
            shipment: {
              select: {
                id: true,
                shipmentNumber: true,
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
                deliveryFailureReason: true,
                exceptionNote: true,
                recipientName: true,
                events: {
                  orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
                  select: {
                    id: true,
                    eventType: true,
                    occurredAt: true,
                    notes: true,
                    trackingReference: true,
                  },
                },
              },
            },
          },
        },
        paymentAttempts: {
          orderBy: [{ initiatedAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            provider: true,
            providerReference: true,
            internalReference: true,
            providerTransactionId: true,
            amountKobo: true,
            currency: true,
            status: true,
            initiatedAt: true,
            verifiedAt: true,
            failedAt: true,
            webhookEvents: {
              orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
              select: {
                id: true,
                eventType: true,
                status: true,
                receivedAt: true,
                processedAt: true,
                errorCode: true,
              },
            },
          },
        },
        paymentDiscrepancies: {
          orderBy: [{ detectedAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            reasonCode: true,
            status: true,
            detectedAt: true,
            resolvedAt: true,
          },
        },
        refunds: {
          orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            refundNumber: true,
            suborderId: true,
            orderItemId: true,
            amountKobo: true,
            currency: true,
            reasonCode: true,
            reason: true,
            status: true,
            internalReference: true,
            providerReference: true,
            providerTransactionId: true,
            requestedAt: true,
            reviewedAt: true,
            approvedAt: true,
            processingStartedAt: true,
            completedAt: true,
            failedAt: true,
            rejectedAt: true,
            cancelledAt: true,
            paymentAttempt: {
              select: { providerReference: true, provider: true },
            },
            events: {
              orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
              select: {
                id: true,
                eventType: true,
                fromStatus: true,
                toStatus: true,
                actorType: true,
                occurredAt: true,
              },
            },
          },
        },
      },
    });

    if (!order) throw new NotFoundException("Order not found.");

    await this.audit.record({
      actorType: AuditActorType.USER,
      actorUserId: actorId,
      action: "ADMIN.ORDER_VIEWED",
      targetType: "MarketplaceOrder",
      targetId: order.id,
      outcome: "SUCCESS",
      metadata: { resourceType: "MarketplaceOrder", orderId: order.id },
    });

    const relatedTargets = [
      { targetType: "MarketplaceOrder", targetId: order.id },
      ...order.suborders.map((suborder) => ({
        targetType: "VendorSuborder",
        targetId: suborder.id,
      })),
      ...order.paymentAttempts.map((attempt) => ({
        targetType: "PaymentAttempt",
        targetId: attempt.id,
      })),
      ...order.paymentDiscrepancies.map((discrepancy) => ({
        targetType: "PaymentDiscrepancy",
        targetId: discrepancy.id,
      })),
      ...order.refunds.map((refund) => ({
        targetType: "Refund",
        targetId: refund.id,
      })),
      ...order.suborders.flatMap((suborder) =>
        suborder.shipment
          ? [{ targetType: "LogisticsShipment", targetId: suborder.shipment.id }]
          : [],
      ),
    ];
    const activity = await this.prisma.auditLog.findMany({
      where: { OR: relatedTargets },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: 100,
      select: {
        id: true,
        action: true,
        targetType: true,
        targetId: true,
        outcome: true,
        occurredAt: true,
        metadata: true,
        actor: { select: { email: true } },
      },
    });

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      currency: order.currency,
      totals: {
        subtotalKobo: order.subtotalKobo.toString(),
        deliveryFeeKobo: order.deliveryFeeKobo.toString(),
        totalPayableKobo: order.totalPayableKobo.toString(),
      },
      reservationExpiresAt: order.reservationExpiresAt,
      confirmedAt: order.confirmedAt,
      cancelledAt: order.cancelledAt,
      completedAt: order.completedAt,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      customer: order.customer,
      deliveryAddress: {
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
        createdAt: suborder.createdAt,
        updatedAt: suborder.updatedAt,
        vendor: suborder.vendor,
        store: suborder.store,
        items: suborder.items.map((item) => ({
          ...item,
          unitPriceKobo: item.unitPriceKobo.toString(),
          lineTotalKobo: item.lineTotalKobo.toString(),
        })),
        shipment: suborder.shipment
          ? {
              ...suborder.shipment,
              events: suborder.shipment.events,
            }
          : null,
      })),
      paymentHistory: order.paymentAttempts.map((attempt) => ({
        id: attempt.id,
        provider: attempt.provider,
        providerReference: attempt.providerReference,
        internalReference: attempt.internalReference,
        providerTransactionId: attempt.providerTransactionId,
        amountKobo: attempt.amountKobo.toString(),
        currency: attempt.currency,
        status: attempt.status,
        initiatedAt: attempt.initiatedAt,
        verifiedAt: attempt.verifiedAt,
        failedAt: attempt.failedAt,
        events: attempt.webhookEvents,
      })),
      paymentDiscrepancies: order.paymentDiscrepancies,
      refundHistory: order.refunds.map((refund) => ({
        id: refund.id,
        refundNumber: refund.refundNumber,
        suborderId: refund.suborderId,
        orderItemId: refund.orderItemId,
        amountKobo: refund.amountKobo.toString(),
        currency: refund.currency,
        reasonCode: refund.reasonCode,
        reason: refund.reason,
        status: refund.status,
        internalReference: refund.internalReference,
        providerReference: refund.providerReference,
        providerTransactionId: refund.providerTransactionId,
        requestedAt: refund.requestedAt,
        reviewedAt: refund.reviewedAt,
        approvedAt: refund.approvedAt,
        processingStartedAt: refund.processingStartedAt,
        completedAt: refund.completedAt,
        failedAt: refund.failedAt,
        rejectedAt: refund.rejectedAt,
        cancelledAt: refund.cancelledAt,
        paymentAttempt: refund.paymentAttempt,
        events: refund.events,
      })),
      activity: activity.reverse().map((event) => ({
        id: event.id,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        outcome: event.outcome,
        occurredAt: event.occurredAt,
        metadata: event.metadata,
        actorEmail: event.actor?.email ?? null,
      })),
    };
  }

  private orderBy(
    sortBy: AdminOrderListQueryDto["sortBy"],
    sortOrder: AdminOrderListQueryDto["sortOrder"],
  ): Prisma.MarketplaceOrderOrderByWithRelationInput[] {
    switch (sortBy) {
      case "totalPayableKobo":
        return [{ totalPayableKobo: sortOrder }, { id: sortOrder }];
      case "orderNumber":
        return [{ orderNumber: sortOrder }, { id: sortOrder }];
      case "status":
        return [{ status: sortOrder }, { id: sortOrder }];
      case "createdAt":
      default:
        return [{ createdAt: sortOrder }, { id: sortOrder }];
    }
  }

  private dateRange(from?: string, to?: string) {
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    if (
      (fromDate && Number.isNaN(fromDate.getTime())) ||
      (toDate && Number.isNaN(toDate.getTime()))
    ) {
      throw new BadRequestException("Invalid order date range.");
    }
    if (toDate && to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      toDate.setUTCHours(23, 59, 59, 999);
    }
    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException("The order date range is invalid.");
    }
    return fromDate || toDate ? { from: fromDate, to: toDate } : undefined;
  }
}

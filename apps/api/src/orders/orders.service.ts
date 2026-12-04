import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";

const CUSTOMER_SHIPMENT_SELECT = {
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
    select: {
      eventType: true,
      occurredAt: true,
      trackingReference: true,
    },
  },
} satisfies Prisma.LogisticsShipmentSelect;

type CustomerShipment = Prisma.LogisticsShipmentGetPayload<{
  select: typeof CUSTOMER_SHIPMENT_SELECT;
}>;

function serializeShipmentEvents(
  events: Array<{
    eventType: string;
    occurredAt: Date;
    trackingReference: string | null;
  }>,
) {
  return events.map((event) => ({
    eventType: event.eventType,
    occurredAt: event.occurredAt,
    trackingReference: event.trackingReference,
  }));
}

function serializeShipment(shipment: CustomerShipment | null) {
  if (!shipment) return null;
  return {
    id: shipment.id,
    shipmentNumber: shipment.shipmentNumber,
    status: shipment.status,
    pickupStatus: shipment.pickupStatus,
    deliveryStatus: shipment.deliveryStatus,
    trackingReference: shipment.trackingReference,
    logisticsProviderName: shipment.logisticsProviderName,
    pickupScheduledAt: shipment.pickupScheduledAt,
    pickupConfirmedAt: shipment.pickupConfirmedAt,
    dispatchedAt: shipment.dispatchedAt,
    inTransitAt: shipment.inTransitAt,
    outForDeliveryAt: shipment.outForDeliveryAt,
    deliveredAt: shipment.deliveredAt,
    deliveryFailedAt: shipment.deliveryFailedAt,
    deliveryFailureReason: shipment.deliveryFailureReason,
    events: serializeShipmentEvents(shipment.events),
  };
}

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(customerId: string, page = 1, pageSize = 20) {
    const safePage = Number.isSafeInteger(page) && page > 0 ? page : 1;
    const safePageSize = Number.isInteger(pageSize)
      ? Math.min(100, Math.max(1, pageSize))
      : 20;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.marketplaceOrder.findMany({
        where: { customerId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
        include: {
          items: { select: { quantity: true } },
          suborders: { select: { status: true } },
        },
      }),
      this.prisma.marketplaceOrder.count({ where: { customerId } }),
    ]);

    return {
      items: items.map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        fulfilmentStatuses: [...new Set(order.suborders.map((suborder) => suborder.status))],
        totalPayableKobo: order.totalPayableKobo.toString(),
        currency: order.currency,
        itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
        suborderCount: order.suborders.length,
        createdAt: order.createdAt,
      })),
      pagination: {
        page: safePage,
        pageSize: safePageSize,
        total,
        totalPages: Math.ceil(total / safePageSize),
      },
    };
  }

  async detail(customerId: string, orderId: string) {
    const order = await this.prisma.marketplaceOrder.findFirst({
      where: { id: orderId, customerId },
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
            store: { select: { id: true, name: true, slug: true } },
            vendor: { select: { id: true, displayName: true } },
            items: {
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              select: {
                id: true,
                productName: true,
                listingTitle: true,
                variantDescription: true,
                quantity: true,
                unitPriceKobo: true,
                lineTotalKobo: true,
              },
            },
            shipment: { select: CUSTOMER_SHIPMENT_SELECT },
          },
        },
        paymentAttempts: {
          orderBy: [{ initiatedAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            provider: true,
            amountKobo: true,
            currency: true,
            status: true,
            initiatedAt: true,
            verifiedAt: true,
            failedAt: true,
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
      confirmedAt: order.confirmedAt,
      cancelledAt: order.cancelledAt,
      completedAt: order.completedAt,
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
        createdAt: suborder.createdAt,
        updatedAt: suborder.updatedAt,
        store: suborder.store,
        vendor: suborder.vendor,
        logistics: serializeShipment(suborder.shipment),
        items: suborder.items.map((item) => ({
          id: item.id,
          productName: item.productName,
          listingTitle: item.listingTitle,
          variantDescription: item.variantDescription,
          quantity: item.quantity,
          unitPriceKobo: item.unitPriceKobo.toString(),
          lineTotalKobo: item.lineTotalKobo.toString(),
        })),
      })),
      paymentHistory: order.paymentAttempts.map((attempt) => ({
        id: attempt.id,
        provider: attempt.provider,
        amountKobo: attempt.amountKobo.toString(),
        currency: attempt.currency,
        status: attempt.status,
        initiatedAt: attempt.initiatedAt,
        verifiedAt: attempt.verifiedAt,
        failedAt: attempt.failedAt,
      })),
    };
  }

  async tracking(customerId: string, orderId: string) {
    const order = await this.prisma.marketplaceOrder.findFirst({
      where: { id: orderId, customerId },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        suborders: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            suborderNumber: true,
            status: true,
            store: { select: { name: true } },
            shipment: { select: CUSTOMER_SHIPMENT_SELECT },
          },
        },
      },
    });
    if (!order) throw new NotFoundException("Order not found.");

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      suborders: order.suborders.map((suborder) => ({
        id: suborder.id,
        suborderNumber: suborder.suborderNumber,
        status: suborder.status,
        store: suborder.store,
        shipment: serializeShipment(suborder.shipment),
      })),
    };
  }

  async suborderTracking(customerId: string, orderId: string, suborderId: string) {
    const suborder = await this.prisma.vendorSuborder.findFirst({
      where: {
        id: suborderId,
        orderId,
        order: { customerId },
      },
      select: {
        id: true,
        suborderNumber: true,
        status: true,
        store: { select: { name: true } },
        shipment: { select: CUSTOMER_SHIPMENT_SELECT },
      },
    });
    if (!suborder) throw new NotFoundException("Order tracking not found.");
    return {
      id: suborder.id,
      suborderNumber: suborder.suborderNumber,
      status: suborder.status,
      store: suborder.store,
      shipment: serializeShipment(suborder.shipment),
    };
  }

  async shipmentTracking(customerId: string, orderId: string, shipmentId: string) {
    const shipment = await this.prisma.logisticsShipment.findFirst({
      where: {
        id: shipmentId,
        suborder: {
          orderId,
          order: { customerId },
        },
      },
      select: {
        ...CUSTOMER_SHIPMENT_SELECT,
        suborder: {
          select: {
            id: true,
            suborderNumber: true,
            status: true,
            store: { select: { name: true } },
            order: {
              select: {
                id: true,
                orderNumber: true,
                status: true,
              },
            },
          },
        },
      },
    });
    if (!shipment) throw new NotFoundException("Order tracking not found.");
    return {
      id: shipment.id,
      shipmentNumber: shipment.shipmentNumber,
      status: shipment.status,
      pickupStatus: shipment.pickupStatus,
      deliveryStatus: shipment.deliveryStatus,
      trackingReference: shipment.trackingReference,
      logisticsProviderName: shipment.logisticsProviderName,
      pickupScheduledAt: shipment.pickupScheduledAt,
      pickupConfirmedAt: shipment.pickupConfirmedAt,
      dispatchedAt: shipment.dispatchedAt,
      inTransitAt: shipment.inTransitAt,
      outForDeliveryAt: shipment.outForDeliveryAt,
      deliveredAt: shipment.deliveredAt,
      deliveryFailedAt: shipment.deliveryFailedAt,
      deliveryFailureReason: shipment.deliveryFailureReason,
      events: serializeShipmentEvents(shipment.events),
      suborder: {
        id: shipment.suborder.id,
        suborderNumber: shipment.suborder.suborderNumber,
        status: shipment.suborder.status,
        store: shipment.suborder.store,
        order: shipment.suborder.order,
      },
    };
  }
}

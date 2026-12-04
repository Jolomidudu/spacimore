import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  LogisticsEventType,
  LogisticsShipmentStatus,
  LogisticsPickupStatus,
  LogisticsDeliveryStatus,
  PaymentStatus,
  Prisma,
  VendorSuborderStatus,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";

interface SerializedShipmentInput {
  id: string;
  shipmentNumber: string;
  status: string;
  pickupStatus: string;
  deliveryStatus: string;
  trackingReference: string | null;
  logisticsProviderName?: string | null;
  assignedTo?: { id: string } | null;
  pickupScheduledAt: Date | null;
  pickupConfirmedAt: Date | null;
  deliveredAt: Date | null;
  createdAt: Date;
  suborder: {
    id: string;
    suborderNumber: string;
    status: string;
    store: { id: string; name: string; slug: string };
    vendor?: { id: string; displayName: string };
    order: {
      id: string;
      orderNumber: string;
      status: string;
      addressRecipientName?: string;
      addressRecipientPhone?: string;
      addressState?: string;
      addressCity?: string;
      addressLga?: string;
      addressNeighborhood?: string | null;
      addressStreet?: string;
      addressBuilding?: string | null;
      addressLandmark?: string | null;
      addressInstructions?: string | null;
    };
  };
  updatedAt?: Date;
  assignedAt?: Date | null;
  pickupFailedAt?: Date | null;
  pickupNotes?: string | null;
  dispatchedAt?: Date | null;
  inTransitAt?: Date | null;
  outForDeliveryAt?: Date | null;
  deliveryFailedAt?: Date | null;
  deliveryFailureReason?: string | null;
  exceptionNote?: string | null;
  recipientName?: string | null;
  deliveryConfirmationRef?: string | null;
  proofOfDeliveryObjectKey?: string | null;
  events?: Array<{
    id: string;
    eventType: string;
    occurredAt: Date;
    notes: string | null;
    trackingReference: string | null;
    metadata?: unknown;
  }>;
}

@Injectable()
export class LogisticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  async list(options: {
    page?: number;
    pageSize?: number;
    status?: string;
    pickupStatus?: string;
    deliveryStatus?: string;
    storeId?: string;
    vendorId?: string;
    assignedToUserId?: string;
    provider?: string;
    from?: string;
    to?: string;
    search?: string;
    exceptionOnly?: string;
    pickupDue?: string;
  }) {
    await this.ensureFulfilledShipments();
    const page = Number.isInteger(options.page) && (options.page ?? 0) > 0 ? options.page! : 1;
    const pageSize = Number.isInteger(options.pageSize)
      ? Math.min(100, Math.max(1, options.pageSize!))
      : 20;
    const status = this.parseEnum(options.status, "logistics status");
    const pickupStatus = this.parseEnum(options.pickupStatus, "pickup status");
    const deliveryStatus = this.parseEnum(options.deliveryStatus, "delivery status");
    const exceptionOnly = this.parseBoolean(options.exceptionOnly, "exception filter");
    const pickupDue = this.parsePickupDue(options.pickupDue);
    const from = options.from ? new Date(options.from) : undefined;
    const to = options.to ? new Date(options.to) : undefined;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) {
      throw new BadRequestException("Invalid date range.");
    }
    const search = options.search?.trim();
    const now = new Date();
    const additionalFilters: Prisma.LogisticsShipmentWhereInput[] = [];
    if (pickupDue === "UPCOMING") {
      additionalFilters.push({
        pickupStatus: LogisticsPickupStatus.SCHEDULED,
        pickupScheduledAt: { gte: now },
      });
    } else if (pickupDue === "OVERDUE") {
      additionalFilters.push({
        pickupStatus: LogisticsPickupStatus.SCHEDULED,
        pickupScheduledAt: { lt: now },
      });
    }
    if (exceptionOnly) {
      additionalFilters.push({
        OR: [
          { deliveryStatus: LogisticsDeliveryStatus.EXCEPTION },
          { deliveryStatus: LogisticsDeliveryStatus.FAILED },
          { pickupStatus: LogisticsPickupStatus.FAILED },
        ],
      });
    }
    if (search) {
      additionalFilters.push({
        OR: [
          { shipmentNumber: { contains: search, mode: "insensitive" } },
          { trackingReference: { contains: search, mode: "insensitive" } },
          { suborder: { suborderNumber: { contains: search, mode: "insensitive" } } },
          { suborder: { order: { orderNumber: { contains: search, mode: "insensitive" } } } },
          { suborder: { store: { name: { contains: search, mode: "insensitive" } } } },
          { suborder: { storeId: search } },
          { suborder: { vendorId: search } },
          { suborder: { vendor: { displayName: { contains: search, mode: "insensitive" } } } },
          { suborder: { order: { customerId: search } } },
          { suborder: { order: { customer: { email: { contains: search, mode: "insensitive" } } } } },
        ],
      });
    }
    const where: Prisma.LogisticsShipmentWhereInput = {
      ...(status ? { status: status as LogisticsShipmentStatus } : {}),
      ...(pickupStatus ? { pickupStatus: pickupStatus as LogisticsPickupStatus } : {}),
      ...(deliveryStatus ? { deliveryStatus: deliveryStatus as LogisticsDeliveryStatus } : {}),
      ...(options.storeId || options.vendorId
        ? {
            suborder: {
              ...(options.storeId ? { storeId: options.storeId } : {}),
              ...(options.vendorId ? { vendorId: options.vendorId } : {}),
            },
          }
        : {}),
      ...(options.assignedToUserId ? { assignedToUserId: options.assignedToUserId } : {}),
      ...(options.provider
        ? { logisticsProviderName: { contains: options.provider, mode: "insensitive" } }
        : {}),
      ...((from || to)
        ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
      ...(additionalFilters.length ? { AND: additionalFilters } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.logisticsShipment.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          suborder: {
            include: {
              store: { select: { id: true, name: true, slug: true } },
              vendor: { select: { id: true, displayName: true } },
              order: { select: { id: true, orderNumber: true, status: true } },
            },
          },
          assignedTo: { select: { id: true, email: true } },
        },
      }),
      this.prisma.logisticsShipment.count({ where }),
    ]);
    const [awaitingPickup, scheduledPickups, overduePickups, pickedUp, inTransit, outForDelivery, delivered, failed, exceptions] =
      await this.prisma.$transaction([
        this.prisma.logisticsShipment.count({ where: { pickupStatus: "NOT_SCHEDULED" } }),
        this.prisma.logisticsShipment.count({
          where: { pickupStatus: "SCHEDULED", pickupScheduledAt: { gte: now } },
        }),
        this.prisma.logisticsShipment.count({
          where: { pickupStatus: "SCHEDULED", pickupScheduledAt: { lt: new Date() } },
        }),
        this.prisma.logisticsShipment.count({ where: { status: "PICKED_UP" } }),
        this.prisma.logisticsShipment.count({ where: { status: "IN_TRANSIT" } }),
        this.prisma.logisticsShipment.count({ where: { status: "OUT_FOR_DELIVERY" } }),
        this.prisma.logisticsShipment.count({ where: { status: "DELIVERED" } }),
        this.prisma.logisticsShipment.count({ where: { deliveryStatus: "FAILED" } }),
        this.prisma.logisticsShipment.count({
          where: {
            OR: [
              { deliveryStatus: "EXCEPTION" },
              { deliveryStatus: "FAILED" },
              { pickupStatus: "FAILED" },
            ],
          },
        }),
      ]);
    return {
      items: items.map((shipment) => this.serializeShipment(shipment)),
      metrics: {
        awaitingScheduling: awaitingPickup,
        awaitingPickup,
        scheduledPickups,
        overduePickups,
        pickupsAwaitingCollection: overduePickups,
        pickedUp,
        inTransit,
        outForDelivery,
        delivered,
        failed,
        exceptions,
      },
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  }

  async detail(shipmentId: string) {
    const shipment = await this.prisma.logisticsShipment.findUnique({
      where: { id: shipmentId },
      include: this.detailInclude(),
    });
    if (!shipment) throw new NotFoundException("Shipment not found.");
    return this.serializeDetail(shipment);
  }

  async schedulePickup(shipmentId: string, actorId: string, dto: { pickupScheduledAt: string; notes?: string; pickupPersonnelUserId?: string }) {
    const scheduledAt = new Date(dto.pickupScheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) throw new BadRequestException("Invalid pickup date.");
    return this.transitionShipment(shipmentId, actorId, async (tx, shipment) => {
      this.requireFulfilledSuborder(shipment);
      if (!["AWAITING_PICKUP", "PICKUP_SCHEDULED", "DELIVERY_FAILED"].includes(shipment.status)) {
        throw new ConflictException("Pickup cannot be scheduled in the current shipment state.");
      }
      if (dto.pickupPersonnelUserId) await this.requireStaffUser(tx, dto.pickupPersonnelUserId);
      const previousStatus = shipment.pickupStatus;
      const eventType = previousStatus === "SCHEDULED" ? LogisticsEventType.PICKUP_RESCHEDULED : LogisticsEventType.PICKUP_SCHEDULED;
      await tx.logisticsShipment.update({
        where: { id: shipment.id, status: shipment.status },
        data: {
          status: LogisticsShipmentStatus.PICKUP_SCHEDULED,
          pickupStatus: LogisticsPickupStatus.SCHEDULED,
          pickupScheduledAt: scheduledAt,
          pickupNotes: dto.notes ?? shipment.pickupNotes,
          assignedToUserId: dto.pickupPersonnelUserId ?? shipment.assignedToUserId,
          assignedAt: dto.pickupPersonnelUserId ? scheduledAt : shipment.assignedAt,
          deliveryStatus: LogisticsDeliveryStatus.PENDING,
        },
      });
      await this.recordEvent(tx, shipment, actorId, eventType, dto.notes, { pickupScheduledAt: scheduledAt });
    });
  }

  async confirmPickup(shipmentId: string, actorId: string, dto: { notes?: string }) {
    return this.transitionShipment(shipmentId, actorId, async (tx, shipment) => {
      if (shipment.pickupStatus !== LogisticsPickupStatus.SCHEDULED) {
        throw new ConflictException("The pickup must be scheduled before it can be confirmed.");
      }
      await tx.logisticsShipment.update({
        where: { id: shipment.id, pickupStatus: LogisticsPickupStatus.SCHEDULED },
        data: {
          status: LogisticsShipmentStatus.PICKED_UP,
          pickupStatus: LogisticsPickupStatus.CONFIRMED,
          pickupConfirmedAt: new Date(),
          pickupNotes: dto.notes ?? shipment.pickupNotes,
        },
      });
      await this.recordEvent(tx, shipment, actorId, LogisticsEventType.PICKUP_CONFIRMED, dto.notes);
    });
  }

  async failPickup(shipmentId: string, actorId: string, dto: { notes?: string; reason?: string }) {
    if (!dto.reason?.trim()) throw new BadRequestException("A pickup failure reason is required.");
    return this.transitionShipment(shipmentId, actorId, async (tx, shipment) => {
      if (shipment.pickupStatus !== LogisticsPickupStatus.SCHEDULED) {
        throw new ConflictException("The pickup must be scheduled before it can fail.");
      }
      await tx.logisticsShipment.update({
        where: { id: shipment.id, pickupStatus: LogisticsPickupStatus.SCHEDULED },
        data: {
          status: LogisticsShipmentStatus.AWAITING_PICKUP,
          pickupStatus: LogisticsPickupStatus.FAILED,
          pickupFailedAt: new Date(),
          pickupNotes: dto.notes ?? dto.reason,
          exceptionNote: dto.reason,
          deliveryStatus: LogisticsDeliveryStatus.EXCEPTION,
        },
      });
      await this.recordEvent(tx, shipment, actorId, LogisticsEventType.PICKUP_FAILED, dto.notes ?? dto.reason, { reason: dto.reason });
    });
  }

  async assign(shipmentId: string, actorId: string, dto: { assignedToUserId?: string; logisticsProviderName?: string; trackingReference?: string; reason?: string }, reassign = false) {
    if (!dto.assignedToUserId && !dto.logisticsProviderName) {
      throw new BadRequestException("Assign an authorized delivery user or a logistics provider.");
    }
    return this.transitionShipment(shipmentId, actorId, async (tx, shipment) => {
      if (shipment.status === LogisticsShipmentStatus.DELIVERED) throw new ConflictException("A delivered shipment cannot be reassigned.");
      if (dto.assignedToUserId) await this.requireStaffUser(tx, dto.assignedToUserId);
      await tx.logisticsShipment.update({
        where: { id: shipment.id },
        data: {
          assignedToUserId: dto.assignedToUserId ?? null,
          logisticsProviderName: dto.logisticsProviderName ?? null,
          trackingReference: dto.trackingReference ?? shipment.trackingReference,
          assignedAt: new Date(),
        },
      });
      await this.recordEvent(
        tx,
        shipment,
        actorId,
        reassign ? LogisticsEventType.SHIPMENT_REASSIGNED : LogisticsEventType.SHIPMENT_ASSIGNED,
        dto.reason,
        {
          assignedToUserId: dto.assignedToUserId ?? null,
          logisticsProviderName: dto.logisticsProviderName ?? null,
          trackingReference: dto.trackingReference ?? shipment.trackingReference,
        },
      );
    });
  }

  async dispatch(shipmentId: string, actorId: string, dto: { notes?: string; trackingReference?: string }) {
    return this.transitionShipment(shipmentId, actorId, async (tx, shipment) => {
      if (
        shipment.status !== LogisticsShipmentStatus.PICKED_UP ||
        shipment.pickupStatus !== LogisticsPickupStatus.CONFIRMED
      ) {
        throw new ConflictException("A confirmed pickup must be dispatched only once.");
      }
      await tx.logisticsShipment.update({
        where: {
          id: shipment.id,
          status: LogisticsShipmentStatus.PICKED_UP,
          pickupStatus: LogisticsPickupStatus.CONFIRMED,
        },
        data: {
          status: LogisticsShipmentStatus.IN_TRANSIT,
          trackingReference: dto.trackingReference ?? shipment.trackingReference,
          dispatchedAt: new Date(),
          inTransitAt: new Date(),
          deliveryStatus: LogisticsDeliveryStatus.PENDING,
          exceptionNote: null,
        },
      });
      await this.recordEvent(tx, shipment, actorId, LogisticsEventType.SHIPMENT_DISPATCHED, dto.notes, { trackingReference: dto.trackingReference ?? shipment.trackingReference });
      await this.recordEvent(tx, shipment, actorId, LogisticsEventType.IN_TRANSIT, dto.notes, { trackingReference: dto.trackingReference ?? shipment.trackingReference });
    });
  }

  async outForDelivery(shipmentId: string, actorId: string, dto: { notes?: string; trackingReference?: string }) {
    return this.transitionShipment(shipmentId, actorId, async (tx, shipment) => {
      if (shipment.status !== LogisticsShipmentStatus.IN_TRANSIT) throw new ConflictException("The shipment must be in transit before out-for-delivery.");
      await tx.logisticsShipment.update({
        where: { id: shipment.id, status: LogisticsShipmentStatus.IN_TRANSIT },
        data: {
          status: LogisticsShipmentStatus.OUT_FOR_DELIVERY,
          deliveryStatus: LogisticsDeliveryStatus.OUT_FOR_DELIVERY,
          trackingReference: dto.trackingReference ?? shipment.trackingReference,
          outForDeliveryAt: new Date(),
        },
      });
      await this.recordEvent(tx, shipment, actorId, LogisticsEventType.OUT_FOR_DELIVERY, dto.notes, { trackingReference: dto.trackingReference ?? shipment.trackingReference });
    });
  }

  async completeDelivery(shipmentId: string, actorId: string, dto: { recipientName?: string; deliveryConfirmationReference?: string; proofOfDeliveryObjectKey?: string; notes?: string }) {
    return this.transitionShipment(shipmentId, actorId, async (tx, shipment) => {
      if (shipment.status === LogisticsShipmentStatus.DELIVERED) throw new ConflictException("The delivery has already been completed.");
      if (shipment.status !== LogisticsShipmentStatus.OUT_FOR_DELIVERY) throw new ConflictException("The shipment must be out for delivery before completion.");
      const now = new Date();
      await tx.logisticsShipment.update({
        where: { id: shipment.id, status: LogisticsShipmentStatus.OUT_FOR_DELIVERY },
        data: {
          status: LogisticsShipmentStatus.DELIVERED,
          deliveryStatus: LogisticsDeliveryStatus.DELIVERED,
          deliveredAt: now,
          deliveryFailedAt: null,
          recipientName: dto.recipientName ?? null,
          deliveryConfirmationRef: dto.deliveryConfirmationReference ?? null,
          proofOfDeliveryObjectKey: dto.proofOfDeliveryObjectKey ?? null,
        },
      });
      await this.recordEvent(tx, shipment, actorId, LogisticsEventType.DELIVERY_COMPLETED, dto.notes, {
        recipientName: dto.recipientName ?? null,
        deliveryConfirmationReference: dto.deliveryConfirmationReference ?? null,
        proofOfDeliveryObjectKey: dto.proofOfDeliveryObjectKey ?? null,
      });
      await this.aggregateParentOrder(tx, shipment.suborderId);
    });
  }

  async failDelivery(shipmentId: string, actorId: string, dto: { reason: string; notes?: string; reattemptAt?: string }) {
    if (!dto.reason.trim()) throw new BadRequestException("A delivery failure reason is required.");
    return this.transitionShipment(shipmentId, actorId, async (tx, shipment) => {
      if (!["OUT_FOR_DELIVERY", "IN_TRANSIT"].includes(shipment.status)) throw new ConflictException("The shipment is not eligible for a delivery failure.");
      await tx.logisticsShipment.update({
        where: { id: shipment.id },
        data: {
          status: LogisticsShipmentStatus.DELIVERY_FAILED,
          deliveryStatus: LogisticsDeliveryStatus.FAILED,
          deliveryFailedAt: new Date(),
          deliveryFailureReason: dto.reason,
          exceptionNote: dto.notes ?? dto.reason,
          outForDeliveryAt: null,
        },
      });
      await this.recordEvent(tx, shipment, actorId, LogisticsEventType.DELIVERY_ATTEMPTED, dto.notes, {
        reason: dto.reason,
        reattemptAt: dto.reattemptAt ?? null,
      });
      await this.recordEvent(tx, shipment, actorId, LogisticsEventType.DELIVERY_FAILED, dto.notes, {
        reason: dto.reason,
        reattemptAt: dto.reattemptAt ?? null,
      });
    });
  }

  async reportException(shipmentId: string, actorId: string, dto: { note: string; trackingReference?: string; followUpUserId?: string }) {
    if (!dto.note.trim()) throw new BadRequestException("An exception note is required.");
    return this.transitionShipment(shipmentId, actorId, async (tx, shipment) => {
      if (dto.followUpUserId) await this.requireStaffUser(tx, dto.followUpUserId);
      await tx.logisticsShipment.update({
        where: { id: shipment.id },
        data: {
          deliveryStatus: LogisticsDeliveryStatus.EXCEPTION,
          exceptionNote: dto.note,
          trackingReference: dto.trackingReference ?? shipment.trackingReference,
          assignedToUserId: dto.followUpUserId ?? shipment.assignedToUserId,
        },
      });
      await this.recordEvent(tx, shipment, actorId, LogisticsEventType.EXCEPTION_REPORTED, dto.note, {
        trackingReference: dto.trackingReference ?? shipment.trackingReference,
        followUpUserId: dto.followUpUserId ?? null,
      });
    });
  }

  async events(shipmentId: string) {
    const shipment = await this.prisma.logisticsShipment.findUnique({
      where: { id: shipmentId },
      select: { id: true },
    });
    if (!shipment) throw new NotFoundException("Shipment not found.");
    const events = await this.prisma.logisticsShipmentEvent.findMany({
      where: { shipmentId: shipment.id },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        eventType: true,
        occurredAt: true,
        notes: true,
        trackingReference: true,
        actorUserId: true,
      },
    });
    return { items: events };
  }

  private async transitionShipment(
    shipmentId: string,
    actorId: string,
    operation: (tx: Prisma.TransactionClient, shipment: NonNullable<Awaited<ReturnType<typeof this.loadShipment>>>) => Promise<void>,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const shipment = await this.loadShipment(tx, shipmentId);
        if (!shipment) throw new NotFoundException("Shipment not found.");
        await operation(tx, shipment);
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "LOGISTICS.SHIPMENT_UPDATED",
          targetType: "LogisticsShipment",
          targetId: shipment.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "LogisticsShipment", shipmentId: shipment.id, suborderId: shipment.suborderId },
        }, tx);
        return tx.logisticsShipment.findUnique({
          where: { id: shipment.id },
          include: this.detailInclude(),
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        throw new ConflictException("The shipment changed concurrently. Please retry.");
      }
      throw error;
    }
  }

  private async loadShipment(tx: Prisma.TransactionClient, shipmentId: string) {
    return tx.logisticsShipment.findUnique({
      where: { id: shipmentId },
      include: {
        suborder: { include: { order: { select: { id: true, status: true, paymentStatus: true } } } },
      },
    });
  }

  private requireFulfilledSuborder(shipment: { suborder: { status: VendorSuborderStatus; order: { paymentStatus: PaymentStatus; status: string } } }) {
    if (shipment.suborder.status !== VendorSuborderStatus.FULFILLED) throw new ConflictException("The vendor suborder is not ready for pickup.");
    if (shipment.suborder.order.paymentStatus !== PaymentStatus.PAID || shipment.suborder.order.status === "CANCELLED") {
      throw new ConflictException("Only paid, non-cancelled orders can enter logistics.");
    }
  }

  private async requireStaffUser(tx: Prisma.TransactionClient, userId: string) {
    const user = await tx.user.findUnique({
      where: { id: userId },
      include: { roleAssignments: { where: { revokedAt: null }, include: { role: { select: { code: true } } } } },
    });
    if (!user || !user.roleAssignments.some((assignment) => ["SUPER_ADMIN", "ADMIN", "OPERATIONS"].includes(assignment.role.code))) {
      throw new ForbiddenException("The assigned user is not authorized for logistics operations.");
    }
  }

  private async recordEvent(
    tx: Prisma.TransactionClient,
    shipment: { id: string; suborderId: string; trackingReference: string | null },
    actorId: string,
    eventType: LogisticsEventType,
    notes?: string,
    metadata?: Record<string, unknown>,
  ) {
    await tx.logisticsShipmentEvent.create({
      data: {
        shipmentId: shipment.id,
        suborderId: shipment.suborderId,
        eventType,
        actorUserId: actorId,
        notes: notes ?? null,
        trackingReference: shipment.trackingReference,
        metadata: metadata ? (metadata as Prisma.InputJsonObject) : Prisma.JsonNull,
      },
    });
  }

  private async ensureFulfilledShipments() {
    await this.prisma.$transaction(async (tx) => {
      const suborders = await tx.vendorSuborder.findMany({
        where: { status: VendorSuborderStatus.FULFILLED, shipment: null },
        select: { id: true, suborderNumber: true, orderId: true },
      });
      for (const suborder of suborders) {
        await tx.logisticsShipment.create({
          data: {
            shipmentNumber: `SHP-${suborder.suborderNumber}`.slice(0, 40),
            suborderId: suborder.id,
            status: LogisticsShipmentStatus.AWAITING_PICKUP,
          },
        }).catch((error) => {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
        });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async aggregateParentOrder(tx: Prisma.TransactionClient, suborderId: string) {
    const suborder = await tx.vendorSuborder.findUnique({
      where: { id: suborderId },
      include: { order: { include: { suborders: { include: { shipment: { select: { status: true } } } } } } },
    });
    if (!suborder || suborder.order.paymentStatus !== PaymentStatus.PAID || suborder.order.status === "CANCELLED") return;
    const relevant = suborder.order.suborders.filter((item) => item.status !== VendorSuborderStatus.CANCELLED);
    if (relevant.length > 0 && relevant.every((item) => item.shipment?.status === LogisticsShipmentStatus.DELIVERED)) {
      await tx.marketplaceOrder.update({
        where: { id: suborder.order.id, status: { not: "CANCELLED" } },
        data: { status: "COMPLETED", completedAt: new Date() },
      });
    }
  }

  private detailInclude() {
    return {
      suborder: {
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              status: true,
              addressRecipientName: true,
              addressRecipientPhone: true,
              addressStreet: true,
              addressBuilding: true,
              addressNeighborhood: true,
              addressCity: true,
              addressLga: true,
              addressState: true,
              addressLandmark: true,
              addressInstructions: true,
            },
          },
          store: { select: { id: true, name: true, slug: true } },
          vendor: { select: { id: true, displayName: true } },
        },
      },
      assignedTo: { select: { id: true, email: true } },
      events: {
        orderBy: [{ occurredAt: "asc" as const }, { id: "asc" as const }],
        select: {
          id: true,
          eventType: true,
          occurredAt: true,
          notes: true,
          trackingReference: true,
          metadata: true,
        },
      },
    };
  }

  private serializeShipment(shipment: SerializedShipmentInput) {
    return {
      id: shipment.id,
      shipmentNumber: shipment.shipmentNumber,
      status: shipment.status,
      pickupStatus: shipment.pickupStatus,
      deliveryStatus: shipment.deliveryStatus,
      trackingReference: shipment.trackingReference,
      logisticsProviderName: shipment.logisticsProviderName,
      assignedTo: shipment.assignedTo ? { id: shipment.assignedTo.id } : null,
      pickupScheduledAt: shipment.pickupScheduledAt,
      pickupConfirmedAt: shipment.pickupConfirmedAt,
      deliveredAt: shipment.deliveredAt,
      createdAt: shipment.createdAt,
      suborder: {
        id: shipment.suborder.id,
        suborderNumber: shipment.suborder.suborderNumber,
        status: shipment.suborder.status,
        store: shipment.suborder.store,
        vendor: shipment.suborder.vendor ?? null,
        parentOrder: {
          id: shipment.suborder.order.id,
          orderNumber: shipment.suborder.order.orderNumber,
          status: shipment.suborder.order.status,
        },
      },
    };
  }

  private serializeDetail(shipment: SerializedShipmentInput) {
    return {
      ...this.serializeShipment(shipment),
      deliveryInformation: {
        recipientName: shipment.suborder.order.addressRecipientName ?? null,
        recipientPhone: shipment.suborder.order.addressRecipientPhone ?? null,
        streetAddress: shipment.suborder.order.addressStreet ?? null,
        buildingDetails: shipment.suborder.order.addressBuilding ?? null,
        neighborhood: shipment.suborder.order.addressNeighborhood ?? null,
        city: shipment.suborder.order.addressCity ?? null,
        lga: shipment.suborder.order.addressLga ?? null,
        state: shipment.suborder.order.addressState ?? null,
        landmark: shipment.suborder.order.addressLandmark ?? null,
        deliveryInstructions: shipment.suborder.order.addressInstructions ?? null,
      },
      updatedAt: shipment.updatedAt,
      assignedAt: shipment.assignedAt,
      pickupFailedAt: shipment.pickupFailedAt,
      pickupNotes: shipment.pickupNotes,
      dispatchedAt: shipment.dispatchedAt,
      inTransitAt: shipment.inTransitAt,
      outForDeliveryAt: shipment.outForDeliveryAt,
      deliveryFailedAt: shipment.deliveryFailedAt,
      deliveryFailureReason: shipment.deliveryFailureReason,
      exceptionNote: shipment.exceptionNote,
      recipientName: shipment.recipientName,
      deliveryConfirmationReference: shipment.deliveryConfirmationRef,
      events: (shipment.events ?? []).map((event) => ({
        id: event.id,
        eventType: event.eventType,
        occurredAt: event.occurredAt,
        notes: event.notes,
        trackingReference: event.trackingReference,
        reattemptAt: this.getReattemptAt(event.metadata),
      })),
    };
  }

  private getReattemptAt(metadata: unknown): string | null {
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
      return null;
    }
    const value = (metadata as Record<string, unknown>).reattemptAt;
    return typeof value === "string" ? value : null;
  }

  private parseBoolean(value: string | undefined, label: string): boolean {
    if (value === undefined || value === "") return false;
    if (value === "true") return true;
    if (value === "false") return false;
    throw new BadRequestException(`Unsupported ${label}.`);
  }

  private parsePickupDue(value: string | undefined): "UPCOMING" | "OVERDUE" | undefined {
    if (!value) return undefined;
    if (value === "UPCOMING" || value === "OVERDUE") return value;
    throw new BadRequestException("Unsupported pickup due filter.");
  }

  private parseEnum(value: string | undefined, label: string): string | undefined {
    if (!value) return undefined;
    const shipmentStatuses = ["AWAITING_PICKUP", "PICKUP_SCHEDULED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERY_FAILED", "RETURN_PENDING", "RETURNED"];
    const pickupStatuses = ["NOT_SCHEDULED", "SCHEDULED", "CONFIRMED", "FAILED"];
    const deliveryStatuses = ["PENDING", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED", "EXCEPTION"];
    const allowed = label === "pickup status" ? pickupStatuses : label === "delivery status" ? deliveryStatuses : shipmentStatuses;
    if (!allowed.includes(value)) throw new BadRequestException(`Unsupported ${label}.`);
    return value;
  }
}

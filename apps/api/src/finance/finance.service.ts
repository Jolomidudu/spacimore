import { createHash, randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  Prisma,
  RefundStatus,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import { PaystackPaymentProvider } from "../payments/paystack-payment.provider.js";

const SAFE_REASON_PATTERN = /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/;

interface SerializedRefundEvent {
  id: string;
  eventType: string;
  fromStatus: string | null;
  toStatus: string;
  actorUserId: string | null;
  providerEventKey: string | null;
  occurredAt: Date;
}

interface SerializedRefundInput {
  id: string;
  refundNumber: string;
  paymentAttemptId: string;
  orderId: string;
  suborderId: string | null;
  orderItemId: string | null;
  amountKobo: bigint;
  currency: string;
  reasonCode: string;
  reason: string;
  status: string;
  internalReference: string;
  providerReference: string | null;
  providerTransactionId: string | null;
  initiator: Record<string, unknown> | null;
  reviewer: Record<string, unknown> | null;
  approver: Record<string, unknown> | null;
  processor: Record<string, unknown> | null;
  requestedAt: Date;
  reviewedAt: Date | null;
  approvedAt: Date | null;
  processingStartedAt: Date | null;
  completedAt: Date | null;
  failedAt: Date | null;
  rejectedAt: Date | null;
  cancelledAt: Date | null;
  order?: Record<string, unknown>;
  suborder?: Record<string, unknown> | null;
  orderItem?: Record<string, unknown> | null;
  paymentAttempt?: { id: string; providerReference: string; amountKobo: bigint; status: string } | null;
  events?: SerializedRefundEvent[];
}

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
    private readonly provider: PaystackPaymentProvider,
  ) {}

  async listRefunds(options: {
    page?: number;
    pageSize?: number;
    status?: string;
    orderId?: string;
    suborderId?: string;
    search?: string;
  }) {
    const page = Number.isInteger(options.page) && (options.page ?? 0) > 0 ? options.page! : 1;
    const pageSize = Number.isInteger(options.pageSize)
      ? Math.min(100, Math.max(1, options.pageSize!))
      : 20;
    const status = this.parseRefundStatus(options.status);
    const search = options.search?.trim();
    const where: Prisma.RefundWhereInput = {
      ...(status ? { status } : {}),
      ...(options.orderId ? { orderId: options.orderId } : {}),
      ...(options.suborderId ? { suborderId: options.suborderId } : {}),
      ...(search
        ? {
            OR: [
              { refundNumber: { contains: search, mode: "insensitive" } },
              { providerReference: { contains: search, mode: "insensitive" } },
              { internalReference: { contains: search, mode: "insensitive" } },
              { reasonCode: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.refund.findMany({
        where,
        orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          order: { select: { id: true, orderNumber: true, paymentStatus: true } },
          suborder: { select: { id: true, suborderNumber: true } },
          initiator: { select: { id: true, email: true } },
          reviewer: { select: { id: true, email: true } },
          approver: { select: { id: true, email: true } },
          processor: { select: { id: true, email: true } },
        },
      }),
      this.prisma.refund.count({ where }),
    ]);
    return {
      items: items.map((refund) => this.serializeRefund(refund)),
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  }

  async refundDetail(refundId: string) {
    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId },
      include: {
        order: { select: { id: true, orderNumber: true, paymentStatus: true } },
        suborder: { select: { id: true, suborderNumber: true } },
        orderItem: { select: { id: true, productName: true, lineTotalKobo: true } },
        paymentAttempt: { select: { id: true, providerReference: true, amountKobo: true, status: true } },
        initiator: { select: { id: true, email: true } },
        reviewer: { select: { id: true, email: true } },
        approver: { select: { id: true, email: true } },
        processor: { select: { id: true, email: true } },
        events: { orderBy: [{ occurredAt: "asc" }, { id: "asc" }] },
      },
    });
    if (!refund) throw new NotFoundException("Refund not found.");
    return this.serializeRefundDetail(refund);
  }

  async createRefund(actorId: string, dto: {
    paymentAttemptId: string;
    orderId: string;
    suborderId?: string;
    orderItemId?: string;
    amountKobo: number;
    reasonCode: string;
    reason: string;
    idempotencyKey: string;
  }) {
    if (!SAFE_REASON_PATTERN.test(dto.reasonCode)) {
      throw new BadRequestException("Invalid refund reason code.");
    }
    if (!Number.isSafeInteger(dto.amountKobo) || dto.amountKobo <= 0) {
      throw new BadRequestException("Refund amount must be a positive integer kobo value.");
    }
    const idempotencyKeyHash = createHash("sha256").update(dto.idempotencyKey).digest("hex");
    const requestHash = createHash("sha256").update(JSON.stringify({
      paymentAttemptId: dto.paymentAttemptId,
      orderId: dto.orderId,
      suborderId: dto.suborderId ?? null,
      orderItemId: dto.orderItemId ?? null,
      amountKobo: dto.amountKobo,
      reasonCode: dto.reasonCode,
      reason: dto.reason,
    })).digest("hex");

    const existing = await this.prisma.refund.findUnique({ where: { idempotencyKeyHash } });
    if (existing) {
      const providerMetadata = existing.providerMetadata as Prisma.JsonObject | null;
      if (providerMetadata?.requestHash !== requestHash) {
        throw new ConflictException("This idempotency key was used for a different refund request.");
      }
      return this.refundDetail(existing.id);
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "payment_attempts" WHERE "id" = ${dto.paymentAttemptId}::uuid FOR UPDATE
      `);
      const attempt = await tx.paymentAttempt.findUnique({
        where: { id: dto.paymentAttemptId },
        include: { order: true },
      });
      if (!attempt) throw new NotFoundException("Payment attempt not found.");
      if (attempt.orderId !== dto.orderId || attempt.order.id !== dto.orderId) {
        throw new ConflictException("The payment attempt and order do not match.");
      }
      if (attempt.status !== "SUCCESS" || !attempt.verifiedAt) {
        throw new ConflictException("Only verified successful payments can be refunded.");
      }
      if (attempt.currency !== "NGN" || attempt.order.currency !== "NGN") {
        throw new ConflictException("Only NGN payments can be refunded.");
      }
      if (attempt.order.paymentStatus !== "PAID" &&
          attempt.order.paymentStatus !== "PARTIALLY_REFUNDED" &&
          attempt.order.paymentStatus !== "REFUNDED") {
        throw new ConflictException("The order payment is not eligible for refund.");
      }

      if (dto.suborderId) {
        const suborder = await tx.vendorSuborder.findFirst({
          where: { id: dto.suborderId, orderId: dto.orderId },
        });
        if (!suborder) throw new NotFoundException("Vendor suborder not found.");
      }
      if (dto.orderItemId) {
        const item = await tx.orderItem.findFirst({
          where: {
            id: dto.orderItemId,
            orderId: dto.orderId,
            ...(dto.suborderId ? { suborderId: dto.suborderId } : {}),
          },
        });
        if (!item) throw new NotFoundException("Order item not found.");
      }

      const refunds = await tx.refund.findMany({
        where: {
          paymentAttemptId: dto.paymentAttemptId,
          status: { in: [
            RefundStatus.REQUESTED,
            RefundStatus.UNDER_REVIEW,
            RefundStatus.APPROVED,
            RefundStatus.PROCESSING,
            RefundStatus.COMPLETED,
          ] },
        },
        select: { amountKobo: true },
      });
      const accounted = refunds.reduce((sum, refund) => sum + refund.amountKobo, BigInt(0));
      const remaining = attempt.amountKobo - accounted;
      const amount = BigInt(dto.amountKobo);
      if (amount > remaining) {
        throw new ConflictException("Refund amount exceeds the remaining refundable balance.");
      }

      const refundNumber = `RF_${randomBytes(12).toString("hex").toUpperCase()}`;
      const internalReference = `SPM_RF_${randomBytes(16).toString("hex").toUpperCase()}`;
      const refund = await tx.refund.create({
        data: {
          refundNumber,
          paymentAttemptId: attempt.id,
          orderId: dto.orderId,
          suborderId: dto.suborderId ?? null,
          orderItemId: dto.orderItemId ?? null,
          amountKobo: amount,
          currency: "NGN",
          reasonCode: dto.reasonCode,
          reason: dto.reason,
          status: RefundStatus.REQUESTED,
          internalReference,
          idempotencyKeyHash,
          initiatorUserId: actorId,
          providerMetadata: { requestHash } as Prisma.InputJsonObject,
        },
      });
      await tx.refundEvent.create({
        data: {
          refundId: refund.id,
          eventType: "REQUESTED",
          toStatus: RefundStatus.REQUESTED,
          actorUserId: actorId,
          actorType: AuditActorType.USER,
          metadata: { refundId: refund.id, amountKobo: dto.amountKobo, reasonCode: dto.reasonCode } as Prisma.InputJsonObject,
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "REFUND.REQUESTED",
        targetType: "Refund",
        targetId: refund.id,
        outcome: "SUCCESS",
        metadata: {
          resourceType: "Refund",
          refundId: refund.id,
          orderId: dto.orderId,
          paymentAttemptId: dto.paymentAttemptId,
        },
      }, tx);
      return refund;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async reviewRefund(refundId: string, actorId: string) {
    return this.transitionRefund(refundId, actorId, RefundStatus.UNDER_REVIEW, "REFUND.REVIEW_STARTED", "REVIEW_STARTED");
  }

  async approveRefund(refundId: string, actorId: string) {
    return this.transitionRefund(refundId, actorId, RefundStatus.APPROVED, "REFUND.APPROVED", "APPROVED");
  }

  async rejectRefund(refundId: string, actorId: string, reason: string) {
    return this.transitionRefund(refundId, actorId, RefundStatus.REJECTED, "REFUND.REJECTED", "REJECTED", reason);
  }

  async cancelRefund(refundId: string, actorId: string, reason?: string) {
    if (!reason) throw new BadRequestException("Cancellation reason is required.");
    return this.transitionRefund(refundId, actorId, RefundStatus.CANCELLED, "REFUND.CANCELLED", "CANCELLED", reason);
  }

  async processRefund(refundId: string, actorId: string) {
    const initiated = await this.transitionRefund(
      refundId,
      actorId,
      RefundStatus.PROCESSING,
      "REFUND.PROCESSING_STARTED",
      "PROCESSING_STARTED",
      undefined,
      RefundStatus.APPROVED,
    );

    try {
      const attempt = await this.prisma.paymentAttempt.findUniqueOrThrow({
        where: { id: initiated.paymentAttemptId },
      });
      const providerResult = await this.provider.initiateRefund({
        providerReference: attempt.providerReference,
        providerTransactionId: attempt.providerTransactionId,
        amountKobo: initiated.amountKobo,
        internalReference: initiated.internalReference,
      });
      if (providerResult.status === "failed") {
        return this.markRefundFailed(refundId, actorId, "Paystack rejected the refund request.");
      }
      if (providerResult.status === "processed") {
        return this.completeRefund(refundId, actorId, providerResult.providerReference, providerResult.providerTransactionId);
      }
      await this.prisma.refund.update({
        where: { id: refundId },
        data: {
          providerReference: providerResult.providerReference,
          providerTransactionId: providerResult.providerTransactionId,
          providerMetadata: {
            ...(typeof initiated.providerMetadata === "object" && initiated.providerMetadata ? initiated.providerMetadata as Prisma.JsonObject : {}),
            providerStatus: providerResult.status,
          } as Prisma.InputJsonObject,
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "REFUND.PROVIDER_PROCESSING",
        targetType: "Refund",
        targetId: refundId,
        outcome: "SUCCESS",
        metadata: { resourceType: "Refund", refundId, providerStatus: providerResult.status },
      });
      return this.refundDetail(refundId);
    } catch (error) {
      if (error instanceof ConflictException || error instanceof NotFoundException) throw error;
      return this.markRefundFailed(refundId, actorId, "Refund provider initiation failed.");
    }
  }

  async completeRefund(refundId: string, actorId: string, providerReference: string | null, providerTransactionId: string | null) {
    return this.prisma.$transaction(async (tx) => {
      const refund = await tx.refund.findUnique({ where: { id: refundId } });
      if (!refund) throw new NotFoundException("Refund not found.");
      if (refund.status === RefundStatus.COMPLETED) return refund;
      if (refund.status !== RefundStatus.PROCESSING) {
        throw new ConflictException("Only a processing refund can be completed.");
      }
      await tx.refund.update({
        where: { id: refundId },
        data: {
          status: RefundStatus.COMPLETED,
          providerReference: providerReference ?? refund.providerReference,
          providerTransactionId: providerTransactionId ?? refund.providerTransactionId,
          completedAt: new Date(),
        },
      });
      await tx.refundEvent.create({
        data: {
          refundId,
          eventType: "COMPLETED",
          fromStatus: RefundStatus.PROCESSING,
          toStatus: RefundStatus.COMPLETED,
          actorUserId: actorId,
          actorType: AuditActorType.USER,
          providerEventKey: providerReference,
        },
      });
      await this.updateOrderRefundStatus(tx, refund.paymentAttemptId, refund.orderId);
      await this.postRefundLedgerAdjustment(tx, refund);
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "REFUND.COMPLETED",
        targetType: "Refund",
        targetId: refundId,
        outcome: "SUCCESS",
        metadata: { resourceType: "Refund", refundId, orderId: refund.orderId, providerReference: providerReference ?? undefined },
      }, tx);
      return tx.refund.findUniqueOrThrow({ where: { id: refundId } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async markRefundFailed(refundId: string, actorId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const refund = await tx.refund.findUnique({ where: { id: refundId } });
      if (!refund) throw new NotFoundException("Refund not found.");
      if (refund.status === RefundStatus.FAILED) return refund;
      if (refund.status !== RefundStatus.PROCESSING) {
        throw new ConflictException("Only a processing refund can fail.");
      }
      await tx.refund.update({
        where: { id: refundId },
        data: { status: RefundStatus.FAILED, failedAt: new Date(), failureReason: reason },
      });
      await tx.refundEvent.create({
        data: {
          refundId,
          eventType: "PROVIDER_FAILED",
          fromStatus: RefundStatus.PROCESSING,
          toStatus: RefundStatus.FAILED,
          actorUserId: actorId,
          actorType: AuditActorType.USER,
          metadata: { reason } as Prisma.InputJsonObject,
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "REFUND.FAILED",
        targetType: "Refund",
        targetId: refundId,
        outcome: "FAILURE",
        metadata: { resourceType: "Refund", refundId, orderId: refund.orderId },
      }, tx);
      return tx.refund.findUniqueOrThrow({ where: { id: refundId } });
    });
  }

  async dashboard() {
    const [successfulPayments, captured, pendingPayments, failedPayments, requestedRefunds,
      processingRefunds, completedRefunds, failedRefunds, openDiscrepancies,
      unmatchedPayments, recentRuns] = await this.prisma.$transaction([
      this.prisma.paymentAttempt.count({ where: { status: "SUCCESS" } }),
      this.prisma.paymentAttempt.aggregate({ where: { status: "SUCCESS" }, _sum: { amountKobo: true } }),
      this.prisma.paymentAttempt.count({ where: { status: { in: ["INITIATED", "PENDING"] } } }),
      this.prisma.paymentAttempt.count({ where: { status: { in: ["FAILED", "ABANDONED", "EXPIRED"] } } }),
      this.prisma.refund.count({ where: { status: { in: ["REQUESTED", "UNDER_REVIEW"] } } }),
      this.prisma.refund.count({ where: { status: { in: ["APPROVED", "PROCESSING"] } } }),
      this.prisma.refund.count({ where: { status: "COMPLETED" } }),
      this.prisma.refund.count({ where: { status: "FAILED" } }),
      this.prisma.paymentDiscrepancy.count({ where: { status: "OPEN" } }),
      this.prisma.paymentAttempt.count({
        where: { status: "SUCCESS", order: { paymentStatus: { not: "PAID" } } },
      }),
      this.prisma.reconciliationRun.findMany({
        orderBy: [{ startedAt: "desc" }, { id: "desc" }],
        take: 10,
      }),
    ]);
    return {
      metrics: {
        successfulPayments,
        capturedAmountKobo: (captured._sum.amountKobo ?? BigInt(0)).toString(),
        pendingPayments,
        failedPayments,
        refundsRequested: requestedRefunds,
        refundsProcessing: processingRefunds,
        refundsCompleted: completedRefunds,
        refundsFailed: failedRefunds,
        reconciliationDiscrepancies: openDiscrepancies,
        unmatchedPayments,
      },
      recentRuns: recentRuns.map((run) => ({
        id: run.id,
        runNumber: run.runNumber,
        status: run.status,
        source: run.source,
        recordsExamined: run.recordsExamined,
        matchedRecords: run.matchedRecords,
        unmatchedRecords: run.unmatchedRecords,
        discrepanciesFound: run.discrepanciesFound,
        amountDifferenceKobo: run.amountDifferenceKobo.toString(),
        startedAt: run.startedAt,
        completedAt: run.completedAt,
      })),
    };
  }

  async reconciliationRuns(page = 1, pageSize = 20) {
    const safePage = Number.isInteger(page) && page > 0 ? page : 1;
    const safeSize = Number.isInteger(pageSize) ? Math.min(100, Math.max(1, pageSize)) : 20;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.reconciliationRun.findMany({
        orderBy: [{ startedAt: "desc" }, { id: "desc" }],
        skip: (safePage - 1) * safeSize,
        take: safeSize,
      }),
      this.prisma.reconciliationRun.count(),
    ]);
    return {
      items: items.map((run) => ({
        ...run,
        amountDifferenceKobo: run.amountDifferenceKobo.toString(),
      })),
      pagination: { page: safePage, pageSize: safeSize, total, totalPages: Math.ceil(total / safeSize) },
    };
  }

  async reconciliationRunDetail(runId: string) {
    const run = await this.prisma.reconciliationRun.findUnique({
      where: { id: runId },
      include: {
        discrepancies: {
          orderBy: [{ detectedAt: "desc" }, { id: "desc" }],
          include: { paymentAttempt: { select: { id: true, providerReference: true, amountKobo: true } } },
        },
      },
    });
    if (!run) throw new NotFoundException("Reconciliation run not found.");
    return {
      ...run,
      amountDifferenceKobo: run.amountDifferenceKobo.toString(),
      discrepancies: run.discrepancies.map((item) => ({ ...item, details: item.details })),
    };
  }

  async runReconciliation(actorId: string) {
    const runNumber = `RC_${randomBytes(12).toString("hex").toUpperCase()}`;
    const run = await this.prisma.reconciliationRun.create({
      data: {
        runNumber,
        initiatedByUserId: actorId,
        status: "RUNNING",
        source: "MANUAL",
      },
    });
    try {
      const [successfulAttempts, paidOrders] = await this.prisma.$transaction([
        this.prisma.paymentAttempt.findMany({
          where: { status: "SUCCESS" },
          include: { order: true },
        }),
        this.prisma.marketplaceOrder.findMany({ where: { paymentStatus: "PAID" } }),
      ]);
      const paidOrderIds = new Set(paidOrders.map((order) => order.id));
      let unmatched = 0;
      let discrepanciesFound = 0;
      const amountDifference = BigInt(0);
      for (const attempt of successfulAttempts) {
        if (!paidOrderIds.has(attempt.orderId) || attempt.order.paymentStatus !== "PAID") {
          unmatched += 1;
          discrepanciesFound += 1;
          await this.prisma.paymentDiscrepancy.create({
            data: {
              orderId: attempt.orderId,
              customerId: attempt.customerId,
              paymentAttemptId: attempt.id,
              reconciliationRunId: run.id,
              reasonCode: "SUCCESSFUL_PAYMENT_ORDER_NOT_PAID",
              status: "OPEN",
              details: { source: "MANUAL_RECONCILIATION" } as Prisma.InputJsonObject,
            },
          });
        }
      }
      const completed = await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: {
          status: "COMPLETED",
          recordsExamined: successfulAttempts.length,
          matchedRecords: successfulAttempts.length - unmatched,
          unmatchedRecords: unmatched,
          discrepanciesFound,
          amountDifferenceKobo: amountDifference,
          completedAt: new Date(),
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "RECONCILIATION.RUN_COMPLETED",
        targetType: "ReconciliationRun",
        targetId: run.id,
        outcome: "SUCCESS",
        metadata: { resourceType: "ReconciliationRun", reconciliationRunId: run.id, recordsExamined: successfulAttempts.length },
      });
      return { ...completed, amountDifferenceKobo: completed.amountDifferenceKobo.toString() };
    } catch (error) {
      await this.prisma.reconciliationRun.update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          completedAt: new Date(),
          failureReason: error instanceof Error ? "Reconciliation execution failed." : "Unknown reconciliation failure.",
        },
      });
      throw new ConflictException("Reconciliation run failed.");
    }
  }

  async discrepancyDetail(discrepancyId: string) {
    const discrepancy = await this.prisma.paymentDiscrepancy.findUnique({
      where: { id: discrepancyId },
      include: { order: { select: { id: true, orderNumber: true } }, paymentAttempt: true },
    });
    if (!discrepancy) throw new NotFoundException("Discrepancy not found.");
    return discrepancy;
  }

  async discrepancies(options: { page?: number; pageSize?: number; status?: string }) {
    const page = Number.isInteger(options.page) && (options.page ?? 0) > 0 ? options.page! : 1;
    const pageSize = Number.isInteger(options.pageSize)
      ? Math.min(100, Math.max(1, options.pageSize!))
      : 20;
    const status = options.status === "OPEN" || options.status === "RESOLVED" || options.status === "IGNORED"
      ? options.status
      : undefined;
    const where: Prisma.PaymentDiscrepancyWhereInput = status ? { status } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.paymentDiscrepancy.findMany({
        where,
        orderBy: [{ detectedAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { order: { select: { id: true, orderNumber: true } }, paymentAttempt: { select: { id: true, providerReference: true } } },
      }),
      this.prisma.paymentDiscrepancy.count({ where }),
    ]);
    return {
      items,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  }

  async resolveDiscrepancy(discrepancyId: string, actorId: string, status: "RESOLVED" | "IGNORED", resolutionNotes: string) {
    const updated = await this.prisma.paymentDiscrepancy.updateMany({
      where: { id: discrepancyId, status: "OPEN" },
      data: {
        status,
        resolutionNotes,
        resolvedByUserId: actorId,
        resolvedAt: new Date(),
      },
    });
    if (updated.count !== 1) throw new ConflictException("Discrepancy is not open.");
    await this.audit.record({
      actorType: AuditActorType.USER,
      actorUserId: actorId,
      action: "RECONCILIATION.DISCREPANCY_RESOLVED",
      targetType: "PaymentDiscrepancy",
      targetId: discrepancyId,
      outcome: "SUCCESS",
      metadata: { resourceType: "PaymentDiscrepancy", resolutionStatus: status },
    });
    return this.discrepancyDetail(discrepancyId);
  }

  private async transitionRefund(
    refundId: string,
    actorId: string,
    toStatus: RefundStatus,
    auditAction: string,
    eventType: "REVIEW_STARTED" | "APPROVED" | "REJECTED" | "PROCESSING_STARTED" | "CANCELLED",
    reason?: string,
    fromStatus?: RefundStatus,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "refunds" WHERE "id" = ${refundId}::uuid FOR UPDATE
      `);
      const refund = await tx.refund.findUnique({ where: { id: refundId } });
      if (!refund) throw new NotFoundException("Refund not found.");
      let expected = fromStatus ?? this.previousStatus(toStatus);
      if (toStatus === RefundStatus.CANCELLED) {
        const cancellable = [
          RefundStatus.REQUESTED,
          RefundStatus.UNDER_REVIEW,
          RefundStatus.APPROVED,
        ] as RefundStatus[];
        if (!cancellable.includes(refund.status)) {
          throw new ConflictException("This refund can no longer be cancelled.");
        }
        expected = refund.status;
      }
      if (refund.status !== expected) {
        throw new ConflictException(`Refund must be ${expected} before this transition.`);
      }
      const now = new Date();
      const data: Prisma.RefundUpdateInput = {
        status: toStatus,
        ...(toStatus === RefundStatus.UNDER_REVIEW ? { reviewerUserId: actorId, reviewedAt: now } : {}),
        ...(toStatus === RefundStatus.APPROVED ? { approverUserId: actorId, approvedAt: now } : {}),
        ...(toStatus === RefundStatus.PROCESSING ? { processorUserId: actorId, processingStartedAt: now } : {}),
        ...(toStatus === RefundStatus.REJECTED ? { rejectedAt: now, failureReason: reason } : {}),
        ...(toStatus === RefundStatus.CANCELLED ? { cancelledAt: now, failureReason: reason } : {}),
      };
      await tx.refund.update({ where: { id: refundId }, data });
      await tx.refundEvent.create({
        data: {
          refundId,
          eventType,
          fromStatus: refund.status,
          toStatus,
          actorUserId: actorId,
          actorType: AuditActorType.USER,
          metadata: reason ? { reason } as Prisma.InputJsonObject : undefined,
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: auditAction,
        targetType: "Refund",
        targetId: refundId,
        outcome: "SUCCESS",
        metadata: { resourceType: "Refund", refundId, orderId: refund.orderId },
      }, tx);
      return tx.refund.findUniqueOrThrow({ where: { id: refundId } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private previousStatus(status: RefundStatus): RefundStatus {
    if (status === RefundStatus.UNDER_REVIEW) return RefundStatus.REQUESTED;
    if (status === RefundStatus.APPROVED) return RefundStatus.UNDER_REVIEW;
    if (status === RefundStatus.REJECTED) return RefundStatus.UNDER_REVIEW;
    if (status === RefundStatus.CANCELLED) return RefundStatus.REQUESTED;
    if (status === RefundStatus.PROCESSING) return RefundStatus.APPROVED;
    throw new BadRequestException("Unsupported refund transition.");
  }

  private parseRefundStatus(status?: string): RefundStatus | undefined {
    if (!status) return undefined;
    const values: string[] = [
      "REQUESTED", "UNDER_REVIEW", "APPROVED", "PROCESSING",
      "COMPLETED", "FAILED", "REJECTED", "CANCELLED",
    ];
    if (!values.includes(status)) throw new BadRequestException("Invalid refund status.");
    return status as RefundStatus;
  }

  private async updateOrderRefundStatus(
    tx: Prisma.TransactionClient,
    paymentAttemptId: string,
    orderId: string,
  ) {
    const [attempt, completed] = await Promise.all([
      tx.paymentAttempt.findUniqueOrThrow({ where: { id: paymentAttemptId } }),
      tx.refund.aggregate({
        where: { paymentAttemptId, status: RefundStatus.COMPLETED },
        _sum: { amountKobo: true },
      }),
    ]);
    const completedAmount = completed._sum.amountKobo ?? BigInt(0);
    await tx.marketplaceOrder.update({
      where: { id: orderId },
      data: {
        paymentStatus: completedAmount >= attempt.amountKobo
          ? "REFUNDED"
          : "PARTIALLY_REFUNDED",
      },
    });
  }

  private async postRefundLedgerAdjustment(
    tx: Prisma.TransactionClient,
    refund: { id: string; paymentAttemptId: string; orderId: string; suborderId: string | null; orderItemId: string | null; amountKobo: bigint; providerReference: string | null },
  ) {
    if (!refund.suborderId) {
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: refund.paymentAttemptId } });
      if (attempt) {
        await tx.paymentDiscrepancy.create({
          data: {
            orderId: refund.orderId,
            customerId: attempt.customerId,
            paymentAttemptId: refund.paymentAttemptId,
            reasonCode: "REFUND_ATTRIBUTION_PENDING",
            status: "OPEN",
            details: { refundId: refund.id, amountKobo: refund.amountKobo.toString() } as Prisma.InputJsonObject,
          },
        });
      }
      return;
    }

    const suborder = await tx.vendorSuborder.findUnique({
      where: { id: refund.suborderId },
      select: { id: true, vendorId: true, storeId: true },
    });
    if (!suborder) return;

    const key = `REFUND:${refund.id}`;
    const existing = await tx.vendorLedgerEntry.findUnique({ where: { idempotencyKey: key } });
    if (existing) return;

    await tx.vendorLedgerEntry.create({
      data: {
        vendorId: suborder.vendorId,
        storeId: suborder.storeId,
        orderId: refund.orderId,
        suborderId: suborder.id,
        orderItemId: refund.orderItemId,
        paymentAttemptId: refund.paymentAttemptId,
        refundId: refund.id,
        entryType: "REFUND_ADJUSTMENT",
        financialEvent: "REFUND_COMPLETED",
        amountKobo: refund.amountKobo,
        currency: "NGN",
        direction: "DEBIT",
        sourceReference: refund.providerReference ?? refund.id,
        idempotencyKey: key,
        metadata: { refundId: refund.id } as Prisma.InputJsonObject,
      },
    });
  }

  private serializeRefund(refund: SerializedRefundInput) {
    return {
      id: refund.id,
      refundNumber: refund.refundNumber,
      paymentAttemptId: refund.paymentAttemptId,
      orderId: refund.orderId,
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
      initiator: refund.initiator,
      reviewer: refund.reviewer,
      approver: refund.approver,
      processor: refund.processor,
      requestedAt: refund.requestedAt,
      reviewedAt: refund.reviewedAt,
      approvedAt: refund.approvedAt,
      processingStartedAt: refund.processingStartedAt,
      completedAt: refund.completedAt,
      failedAt: refund.failedAt,
      rejectedAt: refund.rejectedAt,
      cancelledAt: refund.cancelledAt,
    };
  }

  private serializeRefundDetail(refund: SerializedRefundInput) {
    return {
      ...this.serializeRefund(refund),
      order: refund.order,
      suborder: refund.suborder,
      orderItem: refund.orderItem,
      paymentAttempt: refund.paymentAttempt
        ? { ...refund.paymentAttempt, amountKobo: refund.paymentAttempt.amountKobo.toString() }
        : null,
      events: (refund.events ?? []).map((event) => ({
        id: event.id,
        eventType: event.eventType,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        actorUserId: event.actorUserId,
        providerEventKey: event.providerEventKey,
        occurredAt: event.occurredAt,
      })),
    };
  }
}

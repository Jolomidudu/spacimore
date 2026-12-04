import { createHash, randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import { AuditActorType } from "../generated/prisma/client.js";
import {
  PAYOUT_PROVIDER,
  type PayoutProviderInitiation,
  type PayoutProvider,
} from "./mock-payout.provider.js";
import { isSettlementHoldComplete } from "./vendor-finance.policy.js";

@Injectable()
export class VendorSettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
    @Inject(PAYOUT_PROVIDER) private readonly payoutProvider: PayoutProvider,
  ) {}

  async vendorSummary(userId: string, storeId: string) {
    await this.ensureStoreAccess(userId, storeId);
    const entries = await this.prisma.vendorLedgerEntry.findMany({
      where: { storeId },
      include: { settlementEntries: true, suborder: { include: { shipment: true, order: true } } },
    });
    let gross = 0n;
    let commission = 0n;
    let refunds = 0n;
    let settled = 0n;
    let eligible = 0n;
    let onHold = 0n;

    for (const entry of entries) {
      if (entry.entryType === "SALE_EARNINGS") gross += entry.amountKobo;
      if (entry.entryType === "MARKETPLACE_COMMISSION") commission += entry.amountKobo;
      if (entry.entryType === "REFUND_ADJUSTMENT") refunds += entry.amountKobo;
      if (entry.settlementEntries.length > 0) {
        settled += entry.direction === "CREDIT" ? entry.amountKobo : -entry.amountKobo;
        continue;
      }
      if (this.isEntryEligible(entry)) eligible += entry.direction === "CREDIT" ? entry.amountKobo : -entry.amountKobo;
      else onHold += entry.direction === "CREDIT" ? entry.amountKobo : -entry.amountKobo;
    }

    return {
      currency: "NGN",
      grossSalesKobo: gross.toString(),
      marketplaceCommissionKobo: commission.toString(),
      refundAdjustmentsKobo: refunds.toString(),
      eligibleForSettlementKobo: eligible.toString(),
      onHoldKobo: onHold.toString(),
      settledKobo: settled.toString(),
      pendingSettlementKobo: "0",
    };
  }

  async vendorLedger(userId: string, storeId: string, page = 1, pageSize = 20) {
    await this.ensureStoreAccess(userId, storeId);
    const safePage = Number.isInteger(page) && page > 0 ? page : 1;
    const safeSize = Number.isInteger(pageSize) ? Math.min(100, Math.max(1, pageSize)) : 20;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vendorLedgerEntry.findMany({
        where: { storeId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (safePage - 1) * safeSize,
        take: safeSize,
      }),
      this.prisma.vendorLedgerEntry.count({ where: { storeId } }),
    ]);
    return {
      items: items.map((entry) => ({ ...entry, amountKobo: entry.amountKobo.toString() })),
      pagination: { page: safePage, pageSize: safeSize, total, totalPages: Math.ceil(total / safeSize) },
    };
  }

  async vendorSettlements(userId: string, storeId: string, page = 1, pageSize = 20) {
    await this.ensureStoreAccess(userId, storeId);
    return this.listSettlements({ storeId, page, pageSize });
  }

  async vendorSettlement(userId: string, storeId: string, settlementId: string) {
    await this.ensureStoreAccess(userId, storeId);
    return this.settlementDetail(settlementId, storeId);
  }

  async vendorPayouts(userId: string, storeId: string, page = 1, pageSize = 20) {
    await this.ensureStoreAccess(userId, storeId);
    return this.listPayouts({ storeId, page, pageSize });
  }

  async vendorPayout(userId: string, storeId: string, payoutId: string) {
    await this.ensureStoreAccess(userId, storeId);
    const payout = await this.prisma.vendorPayout.findFirst({
      where: { id: payoutId, storeId },
    });
    if (!payout) throw new NotFoundException("Payout not found.");
    return this.serializePayout(payout);
  }

  async registerPayoutDestination(
    userId: string,
    storeId: string,
    input: { bankCode: string; bankName: string; accountNumber: string; accountName: string },
  ) {
    await this.ensureStoreAccess(userId, storeId);
    const digits = input.accountNumber.replace(/\D/g, "");
    if (!/^\d{10}$/.test(digits)) throw new BadRequestException("A valid Nigerian account number is required.");
    if (!input.bankCode.trim() || !input.bankName.trim() || !input.accountName.trim()) {
      throw new BadRequestException("Bank and account-name details are required.");
    }
    const destination = await this.prisma.vendorPayoutDestination.create({
      data: {
        storeId,
        bankCode: input.bankCode.trim().slice(0, 32),
        bankName: input.bankName.trim().slice(0, 160),
        accountNumberMasked: `******${digits.slice(-4)}`,
        accountNumberCiphertext: createHash("sha256").update(digits).digest("hex"),
        accountName: input.accountName.trim().slice(0, 255),
        status: "PENDING_VERIFICATION",
      },
    });
    await this.audit.record({
      actorType: AuditActorType.USER,
      actorUserId: userId,
      action: "PAYOUT_DESTINATION.REGISTERED",
      targetType: "VendorPayoutDestination",
      targetId: destination.id,
      outcome: "SUCCESS",
      metadata: { resourceType: "VendorPayoutDestination", storeId },
    });
    return {
      id: destination.id,
      storeId: destination.storeId,
      bankCode: destination.bankCode,
      bankName: destination.bankName,
      accountNumberMasked: destination.accountNumberMasked,
      accountName: destination.accountName,
      status: destination.status,
      verificationReference: destination.verificationReference,
      verifiedAt: destination.verifiedAt,
      createdAt: destination.createdAt,
    };
  }

  async verifyPayoutDestination(actorId: string, destinationId: string) {
    const destination = await this.prisma.vendorPayoutDestination.findUnique({ where: { id: destinationId } });
    if (!destination) throw new NotFoundException("Payout destination not found.");
    if (destination.status === "VERIFIED") return destination;
    const updated = await this.prisma.vendorPayoutDestination.update({
      where: { id: destinationId },
      data: {
        status: "VERIFIED",
        verificationReference: `MOCK_VERIFY_${randomBytes(8).toString("hex").toUpperCase()}`,
        verifiedAt: new Date(),
      },
    });
    await this.audit.record({
      actorType: AuditActorType.USER,
      actorUserId: actorId,
      action: "PAYOUT_DESTINATION.VERIFIED",
      targetType: "VendorPayoutDestination",
      targetId: destinationId,
      outcome: "SUCCESS",
      metadata: { resourceType: "VendorPayoutDestination", storeId: destination.storeId },
    });
    return updated;
  }

  async dashboard() {
    const [payable, settlements, payouts, outstanding, recentSettlements, recentPayouts] =
      await this.prisma.$transaction([
        this.prisma.vendorLedgerEntry.findMany({
          include: { settlementEntries: true },
        }),
        this.prisma.vendorSettlement.groupBy({
          by: ["status"],
          _sum: { amountKobo: true },
          _count: { _all: true },
        }),
        this.prisma.vendorPayout.groupBy({
          by: ["status"],
          _sum: { amountKobo: true },
          _count: { _all: true },
        }),
        this.prisma.vendorLedgerEntry.groupBy({
          by: ["storeId"],
          where: { settlementEntries: { none: {} } },
          _sum: { amountKobo: true },
          _count: { _all: true },
        }),
        this.prisma.vendorSettlement.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 10,
          include: { store: { select: { id: true, name: true } } },
        }),
        this.prisma.vendorPayout.findMany({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 10,
          include: { store: { select: { id: true, name: true } } },
        }),
      ]);

    let payableKobo = 0n;
    for (const entry of payable) {
      if (entry.settlementEntries.length === 0) {
        payableKobo += entry.direction === "CREDIT" ? entry.amountKobo : -entry.amountKobo;
      }
    }

    return {
      metrics: {
        totalVendorPayableLiabilitiesKobo: payableKobo.toString(),
        outstandingVendorCount: outstanding.length,
        settlementsByStatus: settlements.map((row) => ({ status: row.status, count: row._count._all, amountKobo: (row._sum.amountKobo ?? 0n).toString() })),
        payoutsByStatus: payouts.map((row) => ({ status: row.status, count: row._count._all, amountKobo: (row._sum.amountKobo ?? 0n).toString() })),
      },
      recentSettlements: recentSettlements.map((item) => ({
        ...item,
        amountKobo: item.amountKobo.toString(),
      })),
      recentPayouts: recentPayouts.map((item) => ({
        ...item,
        amountKobo: item.amountKobo.toString(),
      })),
    };
  }

  async createSettlement(actorId: string, storeId: string, idempotencyKey: string) {
    if (!idempotencyKey || idempotencyKey.length > 128) throw new BadRequestException("Invalid idempotency key.");
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.vendorSettlement.findUnique({ where: { idempotencyKey } });
      if (existing) return this.settlementDetail(existing.id);

      const store = await tx.store.findUnique({ where: { id: storeId }, select: { id: true } });
      if (!store) throw new NotFoundException("Store not found.");

      const entries = await tx.vendorLedgerEntry.findMany({
        where: { storeId },
        include: {
          settlementEntries: true,
          suborder: { include: { shipment: true, order: true } },
        },
      });
      const eligible = entries.filter((entry) =>
        entry.settlementEntries.length === 0 && this.isEntryEligible(entry),
      );
      if (eligible.length === 0) throw new ConflictException("There are no eligible financial entries for settlement.");

      const amount = eligible.reduce(
        (sum, entry) => sum + (entry.direction === "CREDIT" ? entry.amountKobo : -entry.amountKobo),
        0n,
      );
      if (amount <= 0n) throw new ConflictException("The eligible settlement amount must be positive.");

      const settlement = await tx.vendorSettlement.create({
        data: {
          settlementNumber: `ST_${randomBytes(12).toString("hex").toUpperCase()}`,
          storeId,
          currency: "NGN",
          amountKobo: amount,
          status: "PENDING_REVIEW",
          idempotencyKey,
          createdByUserId: actorId,
        },
      });
      for (const entry of eligible) {
        await tx.vendorSettlementEntry.create({
          data: {
            settlementId: settlement.id,
            ledgerEntryId: entry.id,
            amountKobo: entry.direction === "CREDIT" ? entry.amountKobo : -entry.amountKobo,
          },
        });
      }
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "SETTLEMENT.CREATED",
        targetType: "VendorSettlement",
        targetId: settlement.id,
        outcome: "SUCCESS",
        metadata: { resourceType: "VendorSettlement", storeId, amountKobo: amount.toString() },
      }, tx);
      return tx.vendorSettlement.findUniqueOrThrow({
        where: { id: settlement.id },
        include: { entries: { include: { ledgerEntry: true } }, payouts: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async approveSettlement(actorId: string, settlementId: string) {
    return this.transitionSettlement(actorId, settlementId, "APPROVED");
  }

  async rejectSettlement(actorId: string, settlementId: string, reason: string) {
    if (!reason.trim()) throw new BadRequestException("A rejection reason is required.");
    return this.transitionSettlement(actorId, settlementId, "REJECTED", reason);
  }

  async cancelSettlement(actorId: string, settlementId: string, reason: string) {
    if (!reason.trim()) throw new BadRequestException("A cancellation reason is required.");
    return this.transitionSettlement(actorId, settlementId, "CANCELLED", reason);
  }

  async processSettlement(actorId: string, settlementId: string) {
    const claim = await this.prisma.$transaction(async (tx) => {
      const settlement = await tx.vendorSettlement.findUnique({
        where: { id: settlementId },
        include: {
          payouts: true,
          entries: {
            include: {
              ledgerEntry: {
                include: {
                  settlementEntries: true,
                  suborder: { include: { shipment: true, order: true } },
                },
              },
            },
          },
        },
      });
      if (!settlement) throw new NotFoundException("Settlement not found.");
      const existing = settlement.payouts[0];
      if (existing) {
        return { payout: existing, shouldInitiate: false };
      }
      if (settlement.status !== "APPROVED") throw new ConflictException("Only approved settlements can be processed.");
      this.assertSettlementEligibleForPayout(settlement);

      const destination = await tx.vendorPayoutDestination.findFirst({
        where: { storeId: settlement.storeId, status: "VERIFIED" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      if (!destination) throw new ConflictException("A verified payout destination is required.");

      const claimed = await tx.vendorSettlement.updateMany({
        where: { id: settlement.id, status: "APPROVED" },
        data: { status: "PROCESSING", processedAt: new Date() },
      });
      if (claimed.count !== 1) {
        const current = await tx.vendorSettlement.findUnique({
          where: { id: settlement.id },
          include: { payouts: true },
        });
        const currentPayout = current?.payouts[0];
        if (currentPayout) {
          return { payout: currentPayout, shouldInitiate: false };
        }
        throw new ConflictException("The settlement is already being processed.");
      }

      const payout = await tx.vendorPayout.create({
        data: {
          payoutNumber: `PO_${randomBytes(12).toString("hex").toUpperCase()}`,
          settlementId: settlement.id,
          storeId: settlement.storeId,
          destinationId: destination.id,
          amountKobo: settlement.amountKobo,
          currency: "NGN",
          status: "PROCESSING",
          provider: "MOCK",
          idempotencyKey: `PAYOUT:${settlement.id}`,
          processingStartedAt: new Date(),
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "PAYOUT.CREATED",
        targetType: "VendorPayout",
        targetId: payout.id,
        outcome: "SUCCESS",
        metadata: { resourceType: "VendorPayout", settlementId: settlement.id, storeId: settlement.storeId },
      }, tx);
      return { payout, shouldInitiate: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (!claim.shouldInitiate) {
      return this.serializePayout(claim.payout);
    }

    let initiated: PayoutProviderInitiation;
    try {
      initiated = await this.payoutProvider.initiate({
        payoutId: claim.payout.id,
        amountKobo: claim.payout.amountKobo,
        destinationId: claim.payout.destinationId,
        idempotencyKey: claim.payout.idempotencyKey,
      });
    } catch {
      await this.prisma.$transaction(async (tx) => {
        await tx.vendorPayout.updateMany({
          where: { id: claim.payout.id, status: "PROCESSING" },
          data: {
            failureReason: "Provider initiation outcome is unknown; reconciliation is required.",
          },
        });
        await this.audit.record({
          actorType: AuditActorType.SYSTEM,
          action: "PAYOUT.PROVIDER_OUTCOME_UNKNOWN",
          targetType: "VendorPayout",
          targetId: claim.payout.id,
          outcome: "UNKNOWN",
          metadata: { resourceType: "VendorPayout", settlementId },
        });
      });
      throw new ServiceUnavailableException(
        "Payout provider outcome is unknown; reconcile the payout before retrying.",
      );
    }

    const status =
      initiated.status === "completed"
        ? "COMPLETED"
        : initiated.status === "failed"
          ? "FAILED"
          : "PROCESSING";
    const updated = await this.prisma.$transaction(async (tx) => {
      const transitioned = await tx.vendorPayout.updateMany({
        where: { id: claim.payout.id, status: "PROCESSING" },
        data: {
          status,
          providerReference: initiated.providerReference,
          ...(status === "COMPLETED" ? { completedAt: new Date() } : {}),
          ...(status === "FAILED"
            ? { failedAt: new Date(), failureReason: "Payout provider definitively rejected the request." }
            : { failureReason: null }),
        },
      });
      if (transitioned.count !== 1) {
        return tx.vendorPayout.findUniqueOrThrow({ where: { id: claim.payout.id } });
      }
      const payout = await tx.vendorPayout.findUniqueOrThrow({
        where: { id: claim.payout.id },
      });
      if (status === "COMPLETED") {
        await tx.vendorSettlement.updateMany({
          where: { id: claim.payout.settlementId, status: "PROCESSING" },
          data: { status: "COMPLETED", completedAt: new Date() },
        });
      }
      await this.audit.record({
        actorType: AuditActorType.SYSTEM,
        action: status === "FAILED" ? "PAYOUT.PROVIDER_REJECTED" : "PAYOUT.PROVIDER_INITIATED",
        targetType: "VendorPayout",
        targetId: claim.payout.id,
        outcome: status === "FAILED" ? "FAILURE" : "SUCCESS",
        metadata: { resourceType: "VendorPayout", settlementId },
      }, tx);
      return payout;
    });
    return this.serializePayout(updated);
  }

  async reconcilePayout(actorId: string, payoutId: string) {
    const payout = await this.prisma.vendorPayout.findUnique({ where: { id: payoutId }, include: { settlement: true } });
    if (!payout) throw new NotFoundException("Payout not found.");
    if (payout.status === "COMPLETED") return this.serializePayout(payout);

    const result = await this.payoutProvider.verify({
      providerReference: payout.providerReference,
      idempotencyKey: payout.idempotencyKey,
    });
    if (
      result.providerReference &&
      payout.providerReference &&
      result.providerReference !== payout.providerReference
    ) {
      throw new ConflictException("The provider reference does not match this payout.");
    }
    if (result.status === "not_found") {
      const unresolved = await this.prisma.$transaction(async (tx) => {
        const transitioned = await tx.vendorPayout.updateMany({
          where: { id: payout.id, status: { in: ["PROCESSING", "PENDING_APPROVAL"] } },
          data: {
            status: "PROCESSING",
            failureReason: "Provider lookup has not confirmed an outcome; reconciliation is required.",
          },
        });
        if (transitioned.count !== 1) {
          return tx.vendorPayout.findUniqueOrThrow({ where: { id: payout.id } });
        }
        const current = await tx.vendorPayout.findUniqueOrThrow({
          where: { id: payout.id },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "PAYOUT.RECONCILIATION_UNRESOLVED",
          targetType: "VendorPayout",
          targetId: payout.id,
          outcome: "UNKNOWN",
          metadata: { resourceType: "VendorPayout", settlementId: payout.settlementId },
        }, tx);
        return current;
      });
      return this.serializePayout(unresolved);
    }

    const status =
      result.status === "completed"
        ? "COMPLETED"
        : result.status === "failed"
          ? "FAILED"
          : "PROCESSING";
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.vendorPayout.findUnique({ where: { id: payout.id } });
      if (!current) throw new NotFoundException("Payout not found.");
      if (current.status === "COMPLETED" || current.status === "FAILED") {
        return current;
      }
      const transitioned = await tx.vendorPayout.updateMany({
        where: { id: payout.id, status: { in: ["PROCESSING", "PENDING_APPROVAL"] } },
        data: {
          status,
          providerReference: result.providerReference ?? current.providerReference,
          ...(status === "COMPLETED" ? { completedAt: new Date() } : {}),
          ...(status === "FAILED"
            ? { failedAt: new Date(), failureReason: "Payout provider reported a definitive failure." }
            : { failureReason: null }),
        },
      });
      if (transitioned.count !== 1) {
        return tx.vendorPayout.findUniqueOrThrow({ where: { id: payout.id } });
      }
      const updatedPayout = await tx.vendorPayout.findUniqueOrThrow({ where: { id: payout.id } });
      if (status === "COMPLETED") {
        await tx.vendorSettlement.updateMany({
          where: { id: payout.settlementId, status: "PROCESSING" },
          data: { status: "COMPLETED", completedAt: new Date() },
        });
      }
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "PAYOUT.RECONCILED",
        targetType: "VendorPayout",
        targetId: payout.id,
        outcome: status === "FAILED" ? "FAILURE" : "SUCCESS",
        metadata: { resourceType: "VendorPayout", settlementId: payout.settlementId },
      }, tx);
      return updatedPayout;
    });
    return this.serializePayout(updated);
  }

  private isEntryEligible(entry: {
    createdAt: Date;
    suborder?: { shipment?: { status: string; deliveredAt: Date | null } | null; order?: { paymentStatus: string } | null } | null;
  }) {
    const suborder = entry.suborder;
    if (!suborder?.order || suborder.order.paymentStatus !== "PAID") return false;
    if (!suborder.shipment || suborder.shipment.status !== "DELIVERED" || !suborder.shipment.deliveredAt) return false;
    return isSettlementHoldComplete(suborder.shipment.deliveredAt);
  }

  private assertSettlementEligibleForPayout(settlement: {
    id: string;
    storeId: string;
    amountKobo: bigint;
    currency: string;
    entries: Array<{
      amountKobo: bigint;
      ledgerEntry: {
        id: string;
        storeId: string;
        amountKobo: bigint;
        direction: string;
        createdAt: Date;
        settlementEntries: Array<{ settlementId: string }>;
        suborder?: {
          shipment?: { status: string; deliveredAt: Date | null } | null;
          order?: { paymentStatus: string } | null;
        } | null;
      };
    }>;
  }) {
    if (settlement.currency !== "NGN" || settlement.amountKobo <= 0n) {
      throw new ConflictException("The settlement amount or currency is not eligible for payout.");
    }

    let total = 0n;
    for (const entry of settlement.entries) {
      const ledgerEntry = entry.ledgerEntry;
      const expectedAmount =
        ledgerEntry.direction === "CREDIT"
          ? ledgerEntry.amountKobo
          : -ledgerEntry.amountKobo;
      if (
        ledgerEntry.storeId !== settlement.storeId ||
        entry.amountKobo !== expectedAmount ||
        ledgerEntry.settlementEntries.length !== 1 ||
        ledgerEntry.settlementEntries[0]?.settlementId !== settlement.id ||
        !this.isEntryEligible(ledgerEntry)
      ) {
        throw new ConflictException("Settlement financial eligibility has changed.");
      }
      total += entry.amountKobo;
    }
    if (total !== settlement.amountKobo) {
      throw new ConflictException("Settlement amount does not match its financial entries.");
    }
  }

  private async transitionSettlement(
    actorId: string,
    settlementId: string,
    status: "APPROVED" | "REJECTED" | "CANCELLED",
    reason?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const settlement = await tx.vendorSettlement.findUnique({ where: { id: settlementId } });
      if (!settlement) throw new NotFoundException("Settlement not found.");
      if (settlement.status !== "PENDING_REVIEW") throw new ConflictException("Only pending settlements can transition.");
      const updated = await tx.vendorSettlement.update({
        where: { id: settlementId },
        data: {
          status,
          ...(status === "APPROVED"
            ? { approvedByUserId: actorId, approvedAt: new Date() }
            : status === "REJECTED"
              ? { rejectedByUserId: actorId, rejectedAt: new Date() }
              : { cancelledAt: new Date() }),
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: `SETTLEMENT.${status}`,
        targetType: "VendorSettlement",
        targetId: settlementId,
        outcome: "SUCCESS",
        metadata: { resourceType: "VendorSettlement", reason: reason ?? null },
      }, tx);
      return updated;
    });
  }

  private async ensureStoreAccess(userId: string, storeId: string) {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      include: { memberships: { where: { userId, status: "ACTIVE" } } },
    });
    if (!store) throw new NotFoundException("Store not found.");
    const allowed = store.ownerUserId === userId ||
      store.memberships.some((membership) => membership.role === "OWNER" || membership.role === "MANAGER");
    if (!allowed) throw new ForbiddenException("You do not have access to this store's finances.");
  }

  async listSettlements(options: { storeId?: string; page: number; pageSize: number }) {
    const page = Number.isInteger(options.page) && options.page > 0 ? options.page : 1;
    const pageSize = Number.isInteger(options.pageSize) ? Math.min(100, Math.max(1, options.pageSize)) : 20;
    const where = options.storeId ? { storeId: options.storeId } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vendorSettlement.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { entries: { include: { ledgerEntry: true } }, payouts: true },
      }),
      this.prisma.vendorSettlement.count({ where }),
    ]);
    return {
      items: items.map((item) => ({
        ...item,
        amountKobo: item.amountKobo.toString(),
        entries: item.entries.map((entry) => ({
          ...entry,
          amountKobo: entry.amountKobo.toString(),
          ledgerEntry: { ...entry.ledgerEntry, amountKobo: entry.ledgerEntry.amountKobo.toString() },
        })),
      })),
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  }

  async settlementDetail(settlementId: string, storeId?: string) {
    const settlement = await this.prisma.vendorSettlement.findFirst({
      where: { id: settlementId, ...(storeId ? { storeId } : {}) },
      include: { entries: { include: { ledgerEntry: true } }, payouts: true },
    });
    if (!settlement) throw new NotFoundException("Settlement not found.");
    return {
      ...settlement,
      amountKobo: settlement.amountKobo.toString(),
      entries: settlement.entries.map((entry) => ({
        ...entry,
        amountKobo: entry.amountKobo.toString(),
        ledgerEntry: { ...entry.ledgerEntry, amountKobo: entry.ledgerEntry.amountKobo.toString() },
      })),
    };
  }

  async listPayouts(options: { storeId?: string; page: number; pageSize: number }) {
    const page = Number.isInteger(options.page) && options.page > 0 ? options.page : 1;
    const pageSize = Number.isInteger(options.pageSize) ? Math.min(100, Math.max(1, options.pageSize)) : 20;
    const where = options.storeId ? { storeId: options.storeId } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vendorPayout.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.vendorPayout.count({ where }),
    ]);
    return {
      items: items.map((item) => this.serializePayout(item)),
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  }

  private serializePayout(payout: {
    id: string;
    payoutNumber: string;
    settlementId: string;
    storeId: string;
    destinationId: string;
    amountKobo: bigint | string;
    currency: string;
    status: string;
    provider: string;
    providerReference: string | null;
    idempotencyKey: string;
    failureReason: string | null;
    createdAt: Date;
    approvedAt: Date | null;
    processingStartedAt: Date | null;
    completedAt: Date | null;
    failedAt: Date | null;
    cancelledAt: Date | null;
  }) {
    return { ...payout, amountKobo: payout.amountKobo.toString() };
  }
}

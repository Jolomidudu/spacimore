import { createHash, randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  AuditActorType,
  InventoryMovementSourceType,
  InventoryMovementType,
  PaymentAttemptStatus,
  Prisma,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import { PaystackPaymentProvider } from "./paystack-payment.provider.js";
import { calculateItemCommission } from "../finance/vendor-finance.policy.js";

const REFERENCE_PATTERN = /^SPM_[A-F0-9]{32}$/;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
    private readonly provider: PaystackPaymentProvider,
  ) {}

  async initialize(userId: string, orderId: string) {
    let preparation;
    try {
      preparation = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`
          SELECT "id" FROM "marketplace_orders" WHERE "id" = ${orderId}::uuid AND "customer_id" = ${userId}::uuid FOR UPDATE
        `);
        const order = await tx.marketplaceOrder.findFirst({
          where: { id: orderId, customerId: userId },
          include: {
            customer: { select: { email: true } },
            reservations: true,
          },
        });
        if (!order) throw new NotFoundException("Order not found.");
        if (order.status !== "PENDING_PAYMENT" || order.paymentStatus === "PAID") {
          throw new ConflictException("This order is not awaiting payment.");
        }
        if (order.currency !== "NGN") {
          throw new ConflictException("Only NGN payments are supported.");
        }
        if (!order.reservationExpiresAt || order.reservationExpiresAt <= new Date()) {
          throw new ConflictException("The inventory reservation has expired. Recreate the order.");
        }
        if (!order.reservations.every((reservation) => reservation.status === "ACTIVE")) {
          throw new ConflictException("The inventory reservation is no longer active.");
        }

        const existing = await tx.paymentAttempt.findFirst({
          where: {
            orderId,
            customerId: userId,
            status: { in: [PaymentAttemptStatus.INITIATED, PaymentAttemptStatus.PENDING] },
          },
          orderBy: [{ initiatedAt: "desc" }, { id: "desc" }],
        });
        if (existing?.authorizationUrl) {
          return { order, attempt: existing, initialize: false, reconcileExisting: false };
        }
        if (existing) {
          return { order, attempt: existing, initialize: false, reconcileExisting: true };
        }

        const reference = `SPM_${randomBytes(16).toString("hex").toUpperCase()}`;
        const attempt = await tx.paymentAttempt.create({
          data: {
            orderId,
            customerId: userId,
            provider: "PAYSTACK",
            providerReference: reference,
            internalReference: reference,
            amountKobo: order.totalPayableKobo,
            currency: "NGN",
            status: PaymentAttemptStatus.INITIATED,
            metadata: { orderId, marketplace: "Spacimore" } as Prisma.InputJsonObject,
          },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "PAYMENT.INITIATE_REQUESTED",
          targetType: "PaymentAttempt",
          targetId: attempt.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "PaymentAttempt", orderId, paymentAttemptId: attempt.id },
        }, tx);
        return { order, attempt, initialize: true, reconcileExisting: false };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        throw new ConflictException("The payment initialization changed concurrently. Please retry.");
      }
      throw error;
    }

    if (!preparation.initialize) {
      if (preparation.reconcileExisting) {
        try {
          const verification = await this.provider.verify(preparation.attempt.providerReference);
          return await this.reconcileAttempt(
            preparation.attempt.id,
            verification,
            "AMBIGUOUS_INITIALIZATION_RECOVERY",
          );
        } catch (error) {
          if (error instanceof ConflictException || error instanceof NotFoundException) throw error;
          throw new ConflictException(
            "The payment provider outcome is still ambiguous. Please retry verification.",
          );
        }
      }
      return this.serializeAttempt(preparation.attempt);
    }

    try {
      const initialized = await this.provider.initialize({
        email: preparation.order.customer.email,
        amountKobo: preparation.order.totalPayableKobo,
        reference: preparation.attempt.providerReference,
        orderId,
        attemptId: preparation.attempt.id,
      });
      if (
        initialized.providerReference !== preparation.attempt.providerReference ||
        !initialized.authorizationUrl
      ) {
        throw new Error("Paystack returned an invalid initialization response.");
      }

      const updated = await this.prisma.$transaction(async (tx) => {
        const current = await tx.paymentAttempt.update({
          where: { id: preparation.attempt.id },
          data: {
            status: PaymentAttemptStatus.PENDING,
            authorizationUrl: initialized.authorizationUrl,
            providerTransactionId: initialized.providerTransactionId,
          },
        });
        await tx.marketplaceOrder.update({
          where: { id: orderId },
          data: { paymentStatus: "PENDING" },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "PAYMENT.INITIALIZED",
          targetType: "PaymentAttempt",
          targetId: preparation.attempt.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "PaymentAttempt", orderId, paymentAttemptId: preparation.attempt.id },
        }, tx);
        return current;
      });
      return this.serializeAttempt(updated);
    } catch (error) {
      await this.prisma.paymentAttempt.update({
        where: { id: preparation.attempt.id },
        data: { status: PaymentAttemptStatus.PENDING },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: "PAYMENT.INITIALIZATION_FAILED",
        targetType: "PaymentAttempt",
        targetId: preparation.attempt.id,
        outcome: "FAILURE",
        metadata: {
          resourceType: "PaymentAttempt",
          orderId,
          paymentAttemptId: preparation.attempt.id,
          ambiguousProviderOutcome: !(error instanceof ConflictException),
        },
      });
      throw new ConflictException("Payment provider initialization failed. Please retry.");
    }
  }

  async verify(userId: string, reference: string) {
    if (!REFERENCE_PATTERN.test(reference)) {
      throw new BadRequestException("Invalid payment reference.");
    }
    const attempt = await this.prisma.paymentAttempt.findUnique({
      where: { providerReference: reference },
    });
    if (!attempt || attempt.customerId !== userId) {
      throw new NotFoundException("Payment attempt not found.");
    }

    try {
      const verification = await this.provider.verify(reference);
      return await this.reconcileAttempt(attempt.id, verification, "CUSTOMER_VERIFICATION");
    } catch (error) {
      if (error instanceof ConflictException || error instanceof NotFoundException) throw error;
      throw new ConflictException("Payment verification is temporarily unavailable.");
    }
  }

  async history(userId: string, orderId: string) {
    const owned = await this.prisma.marketplaceOrder.findFirst({
      where: { id: orderId, customerId: userId },
      select: { id: true },
    });
    if (!owned) throw new NotFoundException("Order not found.");
    const attempts = await this.prisma.paymentAttempt.findMany({
      where: { orderId, customerId: userId },
      orderBy: [{ initiatedAt: "desc" }, { id: "desc" }],
    });
    return attempts.map((attempt) => this.serializeAttempt(attempt));
  }

  async reconcileAttempt(
    attemptId: string,
    verification: {
      status: string | null;
      reference: string | null;
      amountKobo: number | null;
      currency: string | null;
      transactionId: string | null;
    },
    source: string,
  ) {
    await this.persistPreflightDiscrepancy(attemptId, verification, source);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.reconcileAttemptOnce(attemptId, verification);
      } catch (error) {
        if (
          !(
            (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") ||
            (error && typeof error === "object" && "code" in error && error.code === "P2010") ||
            (error instanceof Error && /could not serialize|40001|concurrent update/i.test(error.message))
          ) ||
          attempt === 2
        ) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
      }
    }
    throw new ConflictException("Payment reconciliation changed concurrently. Please retry.");
  }

  private async reconcileAttemptOnce(
    attemptId: string,
    verification: {
      status: string | null;
      reference: string | null;
      amountKobo: number | null;
      currency: string | null;
      transactionId: string | null;
    },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const attempt = await tx.paymentAttempt.findUnique({
        where: { id: attemptId },
        include: { order: true },
      });
      if (!attempt) throw new NotFoundException("Payment attempt not found.");

      if (verification.reference !== attempt.providerReference) {
        throw new ConflictException("The verified payment reference is inconsistent.");
      }
      if (verification.currency !== "NGN") {
        throw new ConflictException("The verified payment currency is inconsistent.");
      }
      if (verification.amountKobo === null || BigInt(verification.amountKobo) !== attempt.amountKobo) {
        throw new ConflictException("The verified payment amount is inconsistent.");
      }
      if (
        attempt.providerTransactionId !== null &&
        verification.transactionId !== null &&
        verification.transactionId !== attempt.providerTransactionId
      ) {
        throw new ConflictException("The verified provider transaction is inconsistent.");
      }
      const transactionIdUpdate = verification.transactionId === null
        ? {}
        : { providerTransactionId: verification.transactionId };

      if (attempt.status === PaymentAttemptStatus.SUCCESS) {
        return this.serializeAttempt(attempt);
      }

      if (verification.status === "failed" || verification.status === "abandoned") {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: verification.status === "failed" ? PaymentAttemptStatus.FAILED : PaymentAttemptStatus.ABANDONED,
            failedAt: new Date(),
            ...transactionIdUpdate,
          },
        });
        return this.serializeAttempt(await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attempt.id } }));
      }

      if (verification.status !== "success") {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: { status: PaymentAttemptStatus.PENDING, ...transactionIdUpdate },
        });
        return this.serializeAttempt(await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attempt.id } }));
      }

      if (attempt.order.status !== "PENDING_PAYMENT" || attempt.order.paymentStatus === "PAID") {
        throw new ConflictException("A successful duplicate payment requires reconciliation.");
      }

      await tx.paymentAttempt.update({
        where: { id: attempt.id },
        data: {
          status: PaymentAttemptStatus.SUCCESS,
          verifiedAt: new Date(),
          ...transactionIdUpdate,
        },
      });

      await tx.marketplaceOrder.updateMany({
        where: { id: attempt.orderId, status: "PENDING_PAYMENT", paymentStatus: { in: ["UNPAID", "PENDING"] } },
        data: { paymentStatus: "PAID", status: "CONFIRMED", confirmedAt: new Date() },
      });
      await tx.vendorSuborder.updateMany({
        where: { orderId: attempt.orderId, status: "PENDING_PAYMENT" },
        data: { status: "CONFIRMED" },
      });

      await this.consumeReservations(tx, attempt.orderId, attempt.id);
      await this.postVendorEarnings(tx, attempt);

      await this.audit.record({
        actorType: AuditActorType.SYSTEM,
        action: "PAYMENT.RECONCILED_SUCCESS",
        targetType: "PaymentAttempt",
        targetId: attempt.id,
        outcome: "SUCCESS",
        metadata: { resourceType: "PaymentAttempt", orderId: attempt.orderId, paymentAttemptId: attempt.id },
      }, tx);
      await this.audit.record({
        actorType: AuditActorType.SYSTEM,
        action: "ORDER.CONFIRMED_AFTER_PAYMENT",
        targetType: "MarketplaceOrder",
        targetId: attempt.orderId,
        outcome: "SUCCESS",
        metadata: { resourceType: "MarketplaceOrder", orderId: attempt.orderId, paymentAttemptId: attempt.id },
      }, tx);

      return this.serializeAttempt(await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attempt.id } }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async processWebhook(rawBody: Buffer, signatureValid: boolean, payload: unknown) {
    const payloadHash = createHash("sha256").update(rawBody).digest("hex");
    let eventKey = `${payloadHash}:${signatureValid ? "valid" : "invalid"}`;
    let eventType: string | null = null;
    let reference: string | null = null;

    if (payload && typeof payload === "object") {
      const body = payload as { event?: unknown; data?: { reference?: unknown } };
      eventType = typeof body.event === "string" ? body.event : null;
      reference = typeof body.data?.reference === "string" ? body.data.reference : null;
      if (reference) eventKey = `${payloadHash}:${reference}:${eventType ?? "event"}`;
    }

    const existing = await this.prisma.paymentWebhookEvent.findUnique({ where: { eventKey } });
    if (
      existing &&
      existing.status !== "FAILED"
    ) {
      return { received: true, duplicate: true };
    }

    const attempt = reference
      ? await this.prisma.paymentAttempt.findUnique({ where: { providerReference: reference } })
      : null;
    let event = existing;
    if (!event) {
      try {
        event = await this.prisma.paymentWebhookEvent.create({
          data: {
            eventKey,
            provider: "PAYSTACK",
            paymentAttemptId: attempt?.id ?? null,
            providerReference: reference,
            payloadHash,
            signatureValid,
            status: signatureValid ? "RECEIVED" : "IGNORED",
            eventType,
          },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          return { received: true, duplicate: true };
        }
        throw error;
      }
    }
    if (!signatureValid) return { received: true, duplicate: false };
    if (!attempt) {
      await this.prisma.paymentWebhookEvent.update({
        where: { id: event.id },
        data: { status: "IGNORED", processedAt: new Date(), errorCode: "UNKNOWN_REFERENCE" },
      });
      return { received: true, duplicate: false };
    }

    try {
      await this.prisma.paymentWebhookEvent.update({
        where: { id: event.id },
        data: { status: "PROCESSING" },
      });
      const verification = await this.provider.verify(reference!);
      await this.reconcileAttempt(attempt.id, verification, "PAYSTACK_WEBHOOK");
      await this.prisma.paymentWebhookEvent.update({
        where: { id: event.id },
        data: { status: "PROCESSED", processedAt: new Date() },
      });
    } catch (error) {
      await this.prisma.paymentWebhookEvent.update({
        where: { id: event.id },
        data: {
          status: "FAILED",
          processedAt: new Date(),
          errorCode: error instanceof Error ? "RECONCILIATION_ERROR" : "UNKNOWN_ERROR",
        },
      });
      throw new ServiceUnavailableException("Webhook processing failed. Please retry.");
    }
    return { received: true, duplicate: false };
  }

  private async persistPreflightDiscrepancy(
    attemptId: string,
    verification: {
      status: string | null;
      reference: string | null;
      amountKobo: number | null;
      currency: string | null;
      transactionId: string | null;
    },
    source: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const attempt = await tx.paymentAttempt.findUnique({
        where: { id: attemptId },
        include: { order: true },
      });
      if (!attempt) return;

      let reasonCode: string | null = null;
      let details: Prisma.InputJsonObject = { source };
      if (verification.reference !== attempt.providerReference) {
        reasonCode = "REFERENCE_MISMATCH";
        details = { source, verificationReference: verification.reference };
      } else if (verification.currency !== "NGN") {
        reasonCode = "CURRENCY_MISMATCH";
        details = { source, currency: verification.currency };
      } else if (verification.amountKobo === null || BigInt(verification.amountKobo) !== attempt.amountKobo) {
        reasonCode = "AMOUNT_MISMATCH";
        details = { source, amountKobo: verification.amountKobo };
      } else if (
        attempt.providerTransactionId !== null &&
        verification.transactionId !== null &&
        verification.transactionId !== attempt.providerTransactionId
      ) {
        reasonCode = "TRANSACTION_ID_MISMATCH";
        details = {
          source,
          expectedTransactionId: attempt.providerTransactionId,
          actualTransactionId: verification.transactionId,
        };
      } else if (
        verification.status === "success" &&
        attempt.status !== PaymentAttemptStatus.SUCCESS &&
        (attempt.order.status !== "PENDING_PAYMENT" || attempt.order.paymentStatus === "PAID")
      ) {
        reasonCode = "DUPLICATE_SUCCESS";
        details = { source, orderStatus: attempt.order.status };
      }
      if (!reasonCode) return;

      const existing =
        typeof tx.paymentDiscrepancy.findFirst === "function"
          ? await tx.paymentDiscrepancy.findFirst({
              where: {
                paymentAttemptId: attempt.id,
                reasonCode,
                status: "OPEN",
              },
              orderBy: [{ detectedAt: "desc" }, { id: "desc" }],
            })
          : null;
      if (!existing) {
        await tx.paymentDiscrepancy.create({
          data: {
            orderId: attempt.orderId,
            customerId: attempt.customerId,
            paymentAttemptId: attempt.id,
            reasonCode,
            status: "OPEN",
            details,
          },
        });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async postVendorEarnings(
    tx: Prisma.TransactionClient,
    attempt: Prisma.PaymentAttemptGetPayload<{ include: { order: true } }>,
  ) {
    const now = new Date();
    const policy = await tx.commissionPolicy.findFirst({
      where: { activeFrom: { lte: now }, OR: [{ activeTo: null }, { activeTo: { gt: now } }] },
      orderBy: [{ activeFrom: "desc" }, { id: "desc" }],
    });

    const items = await tx.orderItem.findMany({
      where: { orderId: attempt.orderId },
      include: { suborder: true },
    });

    for (const item of items) {
      const override = await tx.vendorCommissionOverride.findFirst({
        where: {
          vendorId: item.vendorId,
          OR: [{ storeId: null }, { storeId: item.storeId }],
          activeFrom: { lte: now },
          AND: [{ OR: [{ activeTo: null }, { activeTo: { gt: now } }] }],
        },
        orderBy: [{ storeId: "desc" }, { activeFrom: "desc" }, { id: "desc" }],
      });
      const bps = override?.bps ?? policy?.defaultBps ?? 500;
      const basis = item.lineTotalKobo;
      const { commissionKobo: commission, vendorPayableKobo: payable } =
        calculateItemCommission(basis, bps);

      await tx.orderItem.update({
        where: { id: item.id },
        data: {
          commissionBasisKobo: basis,
          commissionBps: bps,
          commissionKobo: commission,
          vendorPayableKobo: payable,
        },
      });

      const saleKey = `SALE:${attempt.id}:${item.id}`;
      const existingSale = await tx.vendorLedgerEntry.findUnique({ where: { idempotencyKey: saleKey } });
      if (!existingSale) {
        await tx.vendorLedgerEntry.create({
          data: {
            vendorId: item.vendorId,
            storeId: item.storeId,
            orderId: attempt.orderId,
            suborderId: item.suborderId,
            orderItemId: item.id,
            paymentAttemptId: attempt.id,
            entryType: "SALE_EARNINGS",
            financialEvent: "PAYMENT_CONFIRMED",
            amountKobo: basis,
            currency: "NGN",
            direction: "CREDIT",
            sourceReference: attempt.providerReference,
            idempotencyKey: saleKey,
            metadata: { commissionBps: bps } as Prisma.InputJsonObject,
          },
        });
      }

      if (commission > BigInt(0)) {
        const commissionKey = `COMMISSION:${attempt.id}:${item.id}`;
        const existingCommission = await tx.vendorLedgerEntry.findUnique({ where: { idempotencyKey: commissionKey } });
        if (!existingCommission) {
          await tx.vendorLedgerEntry.create({
            data: {
              vendorId: item.vendorId,
              storeId: item.storeId,
              orderId: attempt.orderId,
              suborderId: item.suborderId,
              orderItemId: item.id,
              paymentAttemptId: attempt.id,
              entryType: "MARKETPLACE_COMMISSION",
              financialEvent: "PAYMENT_CONFIRMED",
              amountKobo: commission,
              currency: "NGN",
              direction: "DEBIT",
              sourceReference: attempt.providerReference,
              idempotencyKey: commissionKey,
              metadata: { commissionBps: bps } as Prisma.InputJsonObject,
            },
          });
        }
      }
    }
  }

  private async consumeReservations(
    tx: Prisma.TransactionClient,
    orderId: string,
    attemptId: string,
  ) {
    const reservations = await tx.inventoryReservation.findMany({
      where: { orderId, status: "ACTIVE" },
      include: { inventoryBalance: true },
    });
    for (const reservation of reservations) {
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "inventory_balances" WHERE "id" = ${reservation.inventoryBalanceId}::uuid FOR UPDATE
      `);
      const balance = await tx.inventoryBalance.findUniqueOrThrow({
        where: { id: reservation.inventoryBalanceId },
      });
      const before = balance.onHandQuantity;
      await tx.inventoryBalance.update({
        where: { id: balance.id },
        data: {
          reservedQuantity: { decrement: reservation.quantity },
          onHandQuantity: { decrement: reservation.quantity },
        },
      });
      await tx.inventoryReservation.update({
        where: { id: reservation.id },
        data: { status: "CONSUMED", consumedAt: new Date() },
      });
      await tx.inventoryMovement.create({
        data: {
          inventoryLocationId: reservation.inventoryLocationId,
          listingVariantId: reservation.listingVariantId,
          movementType: InventoryMovementType.SALE,
          quantityDelta: -reservation.quantity,
          onHandBefore: before,
          onHandAfter: before - reservation.quantity,
          reason: "Verified payment inventory consumption",
          sourceType: InventoryMovementSourceType.ORDER,
          sourceId: orderId,
          idempotencyKey: `PAYMENT_SALE_${attemptId}_${reservation.id}`,
        },
      });
    }
  }

  private serializeAttempt(attempt: {
    id: string;
    orderId: string;
    providerReference: string;
    providerTransactionId: string | null;
    amountKobo: bigint;
    currency: string;
    status: string;
    authorizationUrl: string | null;
    initiatedAt: Date;
    verifiedAt: Date | null;
    failedAt: Date | null;
  }) {
    return {
      id: attempt.id,
      orderId: attempt.orderId,
      reference: attempt.providerReference,
      providerTransactionId: attempt.providerTransactionId,
      amountKobo: attempt.amountKobo.toString(),
      currency: attempt.currency,
      status: attempt.status,
      authorizationUrl: attempt.authorizationUrl,
      initiatedAt: attempt.initiatedAt,
      verifiedAt: attempt.verifiedAt,
      failedAt: attempt.failedAt,
    };
  }
}

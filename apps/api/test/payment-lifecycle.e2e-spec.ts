import { jest } from "@jest/globals";
import {
  ConflictException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "../src/generated/prisma/client.js";
import { PaymentsService } from "../src/payments/payments.service.js";

const customerId = "10000000-0000-4000-8000-000000000001";
const orderId = "20000000-0000-4000-8000-000000000001";
const attemptId = "30000000-0000-4000-8000-000000000001";
const reference = "SPM_" + "A".repeat(32);

function makeService(prisma: Record<string, unknown>, provider: Record<string, unknown> = {}) {
  return new PaymentsService(
    prisma as never,
    { record: jest.fn() } as never,
    provider as never,
  );
}

function makeReconciliationHarness(provider: Record<string, unknown> = {}) {
  const attempt = {
    id: attemptId,
    orderId,
    customerId,
    providerReference: reference,
    providerTransactionId: null as string | null,
    amountKobo: 125000n,
    currency: "NGN",
    status: "PENDING",
    authorizationUrl: null,
    initiatedAt: new Date("2026-12-01T09:00:00Z"),
    verifiedAt: null as Date | null,
    failedAt: null as Date | null,
    order: {
      id: orderId,
      status: "PENDING_PAYMENT",
      paymentStatus: "PENDING",
    },
  };
  const tx = {
    paymentAttempt: {
      findUnique: jest.fn(async () => attempt),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(attempt, data);
        return attempt;
      }),
      findUniqueOrThrow: jest.fn(async () => attempt),
    },
    marketplaceOrder: {
      updateMany: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(attempt.order, data);
        return { count: 1 };
      }),
    },
    vendorSuborder: {
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
    inventoryReservation: {
      findMany: jest.fn(async () => []),
    },
    commissionPolicy: {
      findFirst: jest.fn(async () => null),
    },
    orderItem: {
      findMany: jest.fn(async () => []),
    },
    paymentDiscrepancy: {
      create: jest.fn(),
      findFirst: jest.fn(async () => null),
    },
  };
  const prisma = {
    paymentAttempt: {
      findUnique: jest.fn(async () => attempt),
    },
    $transaction: jest.fn(async (callback: (transaction: typeof tx) => unknown) =>
      callback(tx),
    ),
  };

  return {
    attempt,
    tx,
    service: makeService(prisma, provider),
  };
}

describe("Payment lifecycle integrity", () => {
  it("replays an initialized attempt instead of creating a duplicate attempt", async () => {
    const existing = {
      id: attemptId,
      orderId,
      providerReference: reference,
      providerTransactionId: null,
      amountKobo: 125000n,
      currency: "NGN",
      status: "PENDING",
      authorizationUrl: "https://checkout.example.test/pay",
      initiatedAt: new Date("2026-12-01T09:00:00Z"),
      verifiedAt: null,
      failedAt: null,
    };
    const tx = {
      $queryRaw: jest.fn(),
      marketplaceOrder: {
        findFirst: jest.fn(async () => ({
          id: orderId,
          customerId,
          status: "PENDING_PAYMENT",
          paymentStatus: "PENDING",
          currency: "NGN",
          totalPayableKobo: 125000n,
          reservationExpiresAt: new Date("2099-12-01T09:00:00Z"),
          customer: { email: "customer@example.test" },
          reservations: [{ status: "ACTIVE" }],
        })),
      },
      paymentAttempt: {
        findFirst: jest.fn(async () => existing),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const initialize = jest.fn();
    const service = makeService(prisma, { initialize });

    await expect(service.initialize(customerId, orderId)).resolves.toMatchObject({
      id: attemptId,
      reference,
      authorizationUrl: "https://checkout.example.test/pay",
    });
    expect(initialize).not.toHaveBeenCalled();
  });

  it("recovers an ambiguous initiation through verification instead of reinitializing", async () => {
    const existing = {
      id: attemptId,
      orderId,
      customerId,
      providerReference: reference,
      providerTransactionId: null,
      amountKobo: 125000n,
      currency: "NGN",
      status: "INITIATED",
      authorizationUrl: null,
      initiatedAt: new Date("2026-12-01T09:00:00Z"),
      verifiedAt: null,
      failedAt: null,
    };
    const tx = {
      $queryRaw: jest.fn(),
      paymentAttempt: {
        findFirst: jest.fn(async () => existing),
        findUnique: jest.fn(async () => ({
          ...existing,
          order: {
            id: orderId,
            status: "PENDING_PAYMENT",
            paymentStatus: "PENDING",
          },
        })),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          Object.assign(existing, data);
          return existing;
        }),
        findUniqueOrThrow: jest.fn(async () => existing),
      },
      marketplaceOrder: {
        findFirst: jest.fn(async () => ({
          id: orderId,
          customerId,
          status: "PENDING_PAYMENT",
          paymentStatus: "PENDING",
          currency: "NGN",
          totalPayableKobo: 125000n,
          reservationExpiresAt: new Date("2099-12-01T09:00:00Z"),
          customer: { email: "customer@example.test" },
          reservations: [{ status: "ACTIVE" }],
        })),
        updateMany: jest.fn(),
      },
      vendorSuborder: { updateMany: jest.fn() },
      inventoryReservation: { findMany: jest.fn(async () => []) },
      commissionPolicy: { findFirst: jest.fn(async () => null) },
      orderItem: { findMany: jest.fn(async () => []) },
      paymentDiscrepancy: {
        findFirst: jest.fn(async () => null),
        create: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const provider = {
      verify: jest.fn(async () => ({
        status: "success",
        reference,
        amountKobo: 125000,
        currency: "NGN",
        transactionId: "tx-recovered",
      })),
      initialize: jest.fn(),
    };
    const service = makeService(prisma, provider);

    await expect(service.initialize(customerId, orderId)).resolves.toMatchObject({
      id: attemptId,
      reference,
      status: "SUCCESS",
      providerTransactionId: "tx-recovered",
    });
    expect(provider.verify).toHaveBeenCalledWith(reference);
    expect(provider.initialize).not.toHaveBeenCalled();
  });

  it("does not permanently fail an order after a failed verification", async () => {
    const attempt = {
      id: attemptId,
      orderId,
      customerId,
      providerReference: reference,
      amountKobo: 125000n,
      currency: "NGN",
      status: "PENDING",
      order: {
        id: orderId,
        status: "PENDING_PAYMENT",
        paymentStatus: "PENDING",
      },
      providerTransactionId: null,
    };
    const tx = {
      paymentAttempt: {
        findUnique: jest.fn(async () => attempt),
        update: jest.fn(async () => {
          return { ...attempt, status: "FAILED" };
        }),
        findUniqueOrThrow: jest.fn(async () => ({ ...attempt, status: "FAILED" })),
      },
      marketplaceOrder: {
        update: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    await expect(
      service.reconcileAttempt(attemptId, {
        status: "failed",
        reference,
        amountKobo: 125000,
        currency: "NGN",
        transactionId: "tx-1",
      }, "CUSTOMER_VERIFICATION"),
    ).resolves.toMatchObject({ status: "FAILED" });
    expect(tx.marketplaceOrder.update).not.toHaveBeenCalled();
  });

  it.each(["failed", "pending"])(
    "does not regress a successful attempt when a later provider response is %s",
    async (status) => {
      const attempt = {
        id: attemptId,
        orderId,
        customerId,
        providerReference: reference,
        providerTransactionId: null,
        amountKobo: 125000n,
        currency: "NGN",
        status: "SUCCESS",
        authorizationUrl: null,
        initiatedAt: new Date("2026-12-01T09:00:00Z"),
        verifiedAt: new Date("2026-12-01T09:01:00Z"),
        failedAt: null,
        order: {
          id: orderId,
          status: "CONFIRMED",
          paymentStatus: "PAID",
        },
      };
      const tx = {
        paymentAttempt: {
          findUnique: jest.fn(async () => attempt),
          update: jest.fn(),
        },
      };
      const prisma = {
        $transaction: jest.fn(async (callback: (transaction: typeof tx) => unknown) =>
          callback(tx),
        ),
      };
      const service = makeService(prisma);

      await expect(
        service.reconcileAttempt(attemptId, {
          status,
          reference,
          amountKobo: 125000,
          currency: "NGN",
          transactionId: "tx-1",
        }, "CUSTOMER_VERIFICATION"),
      ).resolves.toMatchObject({ status: "SUCCESS" });
      expect(tx.paymentAttempt.update).not.toHaveBeenCalled();
    },
  );

  it("keeps an unknown provider outcome pending and reconciles it on a later verification", async () => {
    const verification = {
      status: "success",
      reference,
      amountKobo: 125000,
      currency: "NGN",
      transactionId: "tx-recovered",
    };
    const verify = jest.fn<(...args: unknown[]) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error("provider timeout"))
      .mockResolvedValueOnce(verification);
    const provider = {
      verify,
      initialize: jest.fn(),
    };
    const { attempt, service, tx } = makeReconciliationHarness(provider);

    await expect(service.verify(customerId, reference)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(attempt.status).toBe("PENDING");
    await expect(service.verify(customerId, reference)).resolves.toMatchObject({
      status: "SUCCESS",
      providerTransactionId: "tx-recovered",
    });

    expect(provider.verify).toHaveBeenCalledTimes(2);
    expect(provider.initialize).not.toHaveBeenCalled();
    expect(tx.inventoryReservation.findMany).toHaveBeenCalledTimes(1);
    expect(tx.orderItem.findMany).toHaveBeenCalledTimes(1);
  });

  it("does not consume or post financial entries for repeated pending reconciliation", async () => {
    const { attempt, service, tx } = makeReconciliationHarness();
    const pending = {
      status: "pending",
      reference,
      amountKobo: 125000,
      currency: "NGN",
      transactionId: null,
    };

    await service.reconcileAttempt(attemptId, pending, "CUSTOMER_VERIFICATION");
    await service.reconcileAttempt(attemptId, pending, "CUSTOMER_VERIFICATION");

    expect(attempt.status).toBe("PENDING");
    expect(tx.inventoryReservation.findMany).not.toHaveBeenCalled();
    expect(tx.orderItem.findMany).not.toHaveBeenCalled();
    expect(tx.marketplaceOrder.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a provider transaction ID that conflicts with the stored attempt", async () => {
    const { attempt, service, tx } = makeReconciliationHarness();
    attempt.providerTransactionId = "tx-original";

    await expect(
      service.reconcileAttempt(attemptId, {
        status: "success",
        reference,
        amountKobo: 125000,
        currency: "NGN",
        transactionId: "tx-conflicting",
      }, "CUSTOMER_VERIFICATION"),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(attempt.status).toBe("PENDING");
    expect(attempt.providerTransactionId).toBe("tx-original");
    expect(tx.paymentAttempt.update).not.toHaveBeenCalled();
    expect(tx.paymentDiscrepancy.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ reasonCode: "TRANSACTION_ID_MISMATCH" }),
      }),
    );
  });

  it("does not confirm a delayed success for an order whose reservation expired", async () => {
    const { attempt, service, tx } = makeReconciliationHarness();
    attempt.order.status = "CANCELLED";
    attempt.order.paymentStatus = "FAILED";

    await expect(
      service.reconcileAttempt(attemptId, {
        status: "success",
        reference,
        amountKobo: 125000,
        currency: "NGN",
        transactionId: "tx-late",
      }, "CUSTOMER_VERIFICATION"),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(attempt.status).toBe("PENDING");
    expect(tx.paymentAttempt.update).not.toHaveBeenCalled();
    expect(tx.inventoryReservation.findMany).not.toHaveBeenCalled();
    expect(tx.orderItem.findMany).not.toHaveBeenCalled();
    expect(tx.paymentDiscrepancy.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ reasonCode: "DUPLICATE_SUCCESS" }),
      }),
    );
  });

  it("records later success as a duplicate-success exception without confirming or refunding", async () => {
    const { attempt, service, tx } = makeReconciliationHarness();
    attempt.status = "PENDING";
    attempt.order.status = "CONFIRMED";
    attempt.order.paymentStatus = "PAID";

    await expect(
      service.reconcileAttempt(attemptId, {
        status: "success",
        reference,
        amountKobo: 125000,
        currency: "NGN",
        transactionId: "tx-competing",
      }, "CUSTOMER_VERIFICATION"),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(attempt.status).toBe("PENDING");
    expect(tx.paymentAttempt.update).not.toHaveBeenCalled();
    expect(tx.marketplaceOrder.updateMany).not.toHaveBeenCalled();
    expect(tx.vendorSuborder.updateMany).not.toHaveBeenCalled();
    expect(tx.inventoryReservation.findMany).not.toHaveBeenCalled();
    expect(tx.orderItem.findMany).not.toHaveBeenCalled();
    expect(tx.paymentDiscrepancy.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ reasonCode: "DUPLICATE_SUCCESS" }),
      }),
    );
  });

  it("records a verified amount mismatch and rejects it", async () => {
    const attempt = {
      id: attemptId,
      orderId,
      customerId,
      providerReference: reference,
      amountKobo: 125000n,
      currency: "NGN",
      status: "PENDING",
      order: {
        id: orderId,
        status: "PENDING_PAYMENT",
        paymentStatus: "PENDING",
      },
    };
    const tx = {
      paymentAttempt: {
        findUnique: jest.fn(async () => attempt),
      },
      paymentDiscrepancy: {
        create: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    await expect(
      service.reconcileAttempt(attemptId, {
        status: "success",
        reference,
        amountKobo: 125001,
        currency: "NGN",
        transactionId: "tx-1",
      }, "CUSTOMER_VERIFICATION"),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.paymentDiscrepancy.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ reasonCode: "AMOUNT_MISMATCH" }),
      }),
    );
  });

  it("reuses an identical open discrepancy instead of creating a duplicate", async () => {
    const attempt = {
      id: attemptId,
      orderId,
      customerId,
      providerReference: reference,
      providerTransactionId: null,
      amountKobo: 125000n,
      currency: "NGN",
      status: "PENDING",
      order: {
        id: orderId,
        status: "PENDING_PAYMENT",
        paymentStatus: "PENDING",
      },
    };
    const tx = {
      paymentAttempt: {
        findUnique: jest.fn(async () => attempt),
      },
      paymentDiscrepancy: {
        findFirst: jest.fn(async () => ({ id: "50000000-0000-4000-8000-000000000001" })),
        create: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);
    const mismatch = {
      status: "success",
      reference,
      amountKobo: 125001,
      currency: "NGN",
      transactionId: "tx-1",
    };

    await expect(service.reconcileAttempt(attemptId, mismatch, "CUSTOMER_VERIFICATION"))
      .rejects.toBeInstanceOf(ConflictException);
    await expect(service.reconcileAttempt(attemptId, mismatch, "CUSTOMER_VERIFICATION"))
      .rejects.toBeInstanceOf(ConflictException);

    expect(tx.paymentDiscrepancy.create).not.toHaveBeenCalled();
  });

  it("returns duplicate for a concurrent unique webhook event collision", async () => {
    const uniquenessError = new Prisma.PrismaClientKnownRequestError(
      "Unique constraint failed",
      { code: "P2002", clientVersion: "test", meta: { target: ["event_key"] } },
    );
    const prisma = {
      paymentWebhookEvent: {
        findUnique: jest.fn(async () => null),
        create: jest.fn(async () => { throw uniquenessError; }),
      },
      paymentAttempt: {
        findUnique: jest.fn(async () => null),
      },
    };
    const service = makeService(prisma);

    await expect(
      service.processWebhook(
        Buffer.from(JSON.stringify({ event: "charge.success", data: { reference } })),
        true,
        { event: "charge.success", data: { reference } },
      ),
    ).resolves.toEqual({ received: true, duplicate: true });
  });

  it("keeps a webhook failed and asks the provider to retry it", async () => {
    const event = {
      id: "40000000-0000-4000-8000-000000000001",
    };
    const prisma = {
      paymentWebhookEvent: {
        findUnique: jest.fn(async () => null),
        create: jest.fn(async () => event),
        update: jest.fn(),
      },
      paymentAttempt: {
        findUnique: jest.fn(async () => ({ id: attemptId })),
      },
    };
    const provider = {
      verify: jest.fn(async () => { throw new Error("provider timeout"); }),
    };
    const service = makeService(prisma, provider);

    await expect(
      service.processWebhook(
        Buffer.from(JSON.stringify({ event: "charge.success", data: { reference } })),
        true,
        { event: "charge.success", data: { reference } },
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.paymentWebhookEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
  });
});

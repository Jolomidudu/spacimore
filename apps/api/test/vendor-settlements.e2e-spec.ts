import { ExecutionContext, ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it, jest } from "@jest/globals";
import { PrismaService } from "../src/database/prisma.service.js";
import { FinanceController } from "../src/finance/finance.controller.js";
import { MockPayoutProvider } from "../src/finance/mock-payout.provider.js";
import { VendorSettlementService } from "../src/finance/vendor-settlement.service.js";
import {
  PermissionGuard,
} from "../src/identity/security/permission.guard.js";
import { calculateItemCommission, isSettlementHoldComplete } from "../src/finance/vendor-finance.policy.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";

const ACTOR_ID = "123e4567-e89b-42d3-a456-426614174000";
const STORE_ID = "123e4567-e89b-42d3-a456-426614174001";
const DESTINATION_ID = "123e4567-e89b-42d3-a456-426614174002";
const SETTLEMENT_ID = "123e4567-e89b-42d3-a456-426614174003";
const OTHER_SETTLEMENT_ID = "123e4567-e89b-42d3-a456-426614174004";

type TestPayout = {
  id: string;
  payoutNumber: string;
  settlementId: string;
  storeId: string;
  destinationId: string;
  amountKobo: bigint;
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
};

function makeSettlement(id: string) {
  const ledgerEntry = {
    id: `ledger-${id}`,
    storeId: STORE_ID,
    amountKobo: 25000n,
    direction: "CREDIT",
    createdAt: new Date("2026-10-01T00:00:00.000Z"),
    settlementEntries: [{ settlementId: id }],
    suborder: {
      shipment: {
        status: "DELIVERED",
        deliveredAt: new Date("2026-10-01T00:00:00.000Z"),
      },
      order: { paymentStatus: "PAID" },
    },
  };
  return {
    id,
    storeId: STORE_ID,
    amountKobo: 25000n,
    currency: "NGN",
    status: "APPROVED",
    entries: [{ amountKobo: 25000n, ledgerEntry }],
    payouts: [] as TestPayout[],
    store: { id: STORE_ID },
  };
}

function createHarness(options?: {
  settlementIds?: string[];
  initialReadBarrier?: number;
}) {
  const settlements = new Map(
    (options?.settlementIds ?? [SETTLEMENT_ID]).map((id) => [
      id,
      makeSettlement(id),
    ]),
  );
  const payouts = new Map<string, TestPayout>();
  const auditEvents: Array<Record<string, unknown>> = [];
  let initialReads = 0;
  let releaseInitialReads: (() => void) | undefined;
  const initialReadsReady = new Promise<void>((resolve) => {
    releaseInitialReads = resolve;
  });

  const tx = {
    vendorSettlement: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
        const settlement = settlements.get(where.id);
        if (!settlement) return null;
        const snapshot = {
          ...settlement,
          payouts: [...settlement.payouts],
        };
        if (
          options?.initialReadBarrier &&
          settlement.status === "APPROVED" &&
          initialReads < options.initialReadBarrier
        ) {
          initialReads += 1;
          if (initialReads === options.initialReadBarrier) {
            releaseInitialReads?.();
          }
          await initialReadsReady;
        }
        return snapshot;
      }),
      updateMany: jest.fn(async ({
        where,
        data,
      }: {
        where: { id: string; status: string };
        data: Record<string, unknown>;
      }) => {
        const settlement = settlements.get(where.id);
        if (!settlement || settlement.status !== where.status) return { count: 0 };
        Object.assign(settlement, data);
        return { count: 1 };
      }),
    },
    vendorPayoutDestination: {
      findFirst: jest.fn(async () => ({
        id: DESTINATION_ID,
        storeId: STORE_ID,
        status: "VERIFIED",
      })),
    },
    vendorPayout: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const settlementId = String(data.settlementId);
        const payout: TestPayout = {
          id: `payout-${settlementId}`,
          payoutNumber: String(data.payoutNumber),
          settlementId,
          storeId: String(data.storeId),
          destinationId: String(data.destinationId),
          amountKobo: data.amountKobo as bigint,
          currency: String(data.currency),
          status: String(data.status),
          provider: String(data.provider),
          providerReference: null,
          idempotencyKey: String(data.idempotencyKey),
          failureReason: null,
          createdAt: new Date(),
          approvedAt: null,
          processingStartedAt: data.processingStartedAt as Date,
          completedAt: null,
          failedAt: null,
          cancelledAt: null,
        };
        payouts.set(payout.id, payout);
        settlements.get(settlementId)?.payouts.push(payout);
        return { ...payout };
      }),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
        const payout = payouts.get(where.id);
        return payout ? { ...payout } : null;
      }),
      findUniqueOrThrow: jest.fn(async ({ where }: { where: { id: string } }) => {
        const payout = payouts.get(where.id);
        if (!payout) throw new Error("Payout not found");
        return { ...payout };
      }),
      update: jest.fn(async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const payout = payouts.get(where.id);
        if (!payout) throw new Error("Payout not found");
        Object.assign(payout, data);
        return { ...payout };
      }),
      updateMany: jest.fn(async ({
        where,
        data,
      }: {
        where: { id: string; status: string | { in: string[] } };
        data: Record<string, unknown>;
      }) => {
        const payout = payouts.get(where.id);
        const statusMatches =
          typeof where.status === "string"
            ? payout?.status === where.status
            : Boolean(payout && where.status.in.includes(payout.status));
        if (!payout || !statusMatches) return { count: 0 };
        Object.assign(payout, data);
        return { count: 1 };
      }),
    },
    auditLog: {
      create: jest.fn(async () => ({})),
    },
  };
  const audit = {
    record: jest.fn(async (event: Record<string, unknown>) => {
      auditEvents.push(event);
    }),
  };
  const prisma = {
    vendorPayout: {
      findUnique: tx.vendorPayout.findUnique,
    },
    $transaction: jest.fn(async <T>(callback: (client: typeof tx) => Promise<T>) =>
      callback(tx),
    ),
  };
  const provider = new MockPayoutProvider();
  const service = new VendorSettlementService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditLogService,
    provider,
  );

  return { service, provider, prisma, tx, payouts, settlements, auditEvents };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("vendor settlement financial policy", () => {
  it("calculates integer-kobo commission and vendor payable with floor rounding", () => {
    const result = calculateItemCommission(10001n, 500);
    expect(result.commissionKobo).toBe(500n);
    expect(result.vendorPayableKobo).toBe(9501n);
  });

  it("rejects invalid commission configurations", () => {
    expect(() => calculateItemCommission(100n, -1)).toThrow();
    expect(() => calculateItemCommission(100n, 10001)).toThrow();
  });

  it("requires the delivery hold period to expire", () => {
    const deliveredAt = new Date("2026-11-01T00:00:00.000Z");
    expect(isSettlementHoldComplete(deliveredAt, new Date("2026-11-07T23:59:59.000Z"))).toBe(false);
    expect(isSettlementHoldComplete(deliveredAt, new Date("2026-11-08T00:00:00.000Z"))).toBe(true);
  });
});

describe("vendor payout processing concurrency", () => {
  it("allows only one provider initiation when a duplicate request arrives during initiation", async () => {
    const { service, provider } = createHarness();
    const initiationStarted = deferred();
    const allowProviderResponse = deferred();
    const initiate = jest.spyOn(provider, "initiate").mockImplementation(async (input) => {
      initiationStarted.resolve();
      await allowProviderResponse.promise;
      return {
        providerReference: `ref-${input.idempotencyKey}`,
        status: "processing",
      };
    });

    const first = service.processSettlement(ACTOR_ID, SETTLEMENT_ID);
    await initiationStarted.promise;
    const duplicate = await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);

    expect(duplicate.status).toBe("PROCESSING");
    expect(initiate).toHaveBeenCalledTimes(1);
    allowProviderResponse.resolve();
    await first;
    await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);
    expect(initiate).toHaveBeenCalledTimes(1);
  });

  it("claims a settlement once when three or more requests race from the approved state", async () => {
    const { service, provider, tx } = createHarness({ initialReadBarrier: 5 });
    const initiationStarted = deferred();
    const allowProviderResponse = deferred();
    const initiate = jest.spyOn(provider, "initiate").mockImplementation(async (input) => {
      initiationStarted.resolve();
      await allowProviderResponse.promise;
      return {
        providerReference: `ref-${input.idempotencyKey}`,
        status: "processing",
      };
    });
    const requests = Array.from({ length: 5 }, () =>
      service.processSettlement(ACTOR_ID, SETTLEMENT_ID),
    );

    await initiationStarted.promise;
    allowProviderResponse.resolve();
    const outcomes = await Promise.allSettled(requests);

    expect(initiate).toHaveBeenCalledTimes(1);
    expect(tx.vendorSettlement.updateMany).toHaveBeenCalledTimes(5);
    expect(outcomes.some((outcome) => outcome.status === "fulfilled")).toBe(true);
  });

  it("uses the persisted payout idempotency key and rejects changed payout details", async () => {
    const provider = new MockPayoutProvider();
    const input = {
      payoutId: "payout-1",
      amountKobo: 25000n,
      destinationId: DESTINATION_ID,
      idempotencyKey: `PAYOUT:${SETTLEMENT_ID}`,
    };
    const first = await provider.initiate(input);
    const retry = await provider.initiate(input);

    expect(retry).toEqual(first);
    await expect(provider.initiate({ ...input, amountKobo: 26000n })).rejects.toThrow(
      "different details",
    );
  });

  it("does not re-initiate a completed payout", async () => {
    const { service, provider, payouts, settlements } = createHarness();
    const first = await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);
    const payout = payouts.get(first.id);
    if (!payout) throw new Error("Expected persisted payout");
    payout.status = "COMPLETED";
    payout.providerReference = "confirmed-reference";
    settlements.get(SETTLEMENT_ID)!.status = "COMPLETED";

    const initiate = jest.spyOn(provider, "initiate");
    const repeated = await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);

    expect(repeated.status).toBe("COMPLETED");
    expect(initiate).not.toHaveBeenCalled();
  });

  it("keeps an ambiguous provider timeout processing and reconciles by the same key", async () => {
    const { service, provider, payouts } = createHarness();
    const initiate = jest.spyOn(provider, "initiate").mockImplementation(async (input) => {
      await MockPayoutProvider.prototype.initiate.call(provider, input);
      throw new Error("Simulated timeout after provider acceptance");
    });

    await expect(service.processSettlement(ACTOR_ID, SETTLEMENT_ID)).rejects.toThrow(
      "outcome is unknown",
    );
    const payout = [...payouts.values()][0];
    if (!payout) throw new Error("Expected persisted payout");

    await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);
    expect(initiate).toHaveBeenCalledTimes(1);
    expect(payout.status).toBe("PROCESSING");
    expect(payout.failureReason).toMatch(/outcome is unknown/i);

    const reconciled = await service.reconcilePayout(ACTOR_ID, payout.id);
    expect(reconciled.status).toBe("COMPLETED");
    expect(reconciled.providerReference).toBeTruthy();
  });

  it("records a definitive provider failure and does not retry without a retry policy", async () => {
    const { service, provider, payouts, settlements } = createHarness();
    const initiate = jest.spyOn(provider, "initiate").mockResolvedValue({
      providerReference: "rejected-reference",
      status: "failed",
    });

    const failed = await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);
    const repeated = await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);

    expect(failed.status).toBe("FAILED");
    expect(repeated.status).toBe("FAILED");
    expect([...payouts.values()]).toHaveLength(1);
    expect(settlements.get(SETTLEMENT_ID)?.status).toBe("PROCESSING");
    expect(initiate).toHaveBeenCalledTimes(1);
  });

  it("does not create concurrent retries after a definitive provider failure", async () => {
    const { service, provider, payouts } = createHarness();
    const initiate = jest.spyOn(provider, "initiate").mockResolvedValue({
      providerReference: "rejected-reference",
      status: "failed",
    });
    await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);

    await Promise.all(
      Array.from({ length: 4 }, () =>
        service.processSettlement(ACTOR_ID, SETTLEMENT_ID),
      ),
    );

    expect(initiate).toHaveBeenCalledTimes(1);
    expect(payouts).toHaveProperty("size", 1);
  });

  it("records confirmed provider completion without allowing a later status regression", async () => {
    const { service, provider, payouts, settlements } = createHarness();
    const processed = await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);
    const payout = payouts.get(processed.id);
    if (!payout) throw new Error("Expected persisted payout");
    jest.spyOn(provider, "verify").mockResolvedValue({
      providerReference: payout.providerReference,
      status: "completed",
    });

    const completed = await service.reconcilePayout(ACTOR_ID, payout.id);
    const repeated = await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);

    expect(completed.status).toBe("COMPLETED");
    expect(completed.providerReference).toBe(payout.providerReference);
    expect(repeated.status).toBe("COMPLETED");
    expect(settlements.get(SETTLEMENT_ID)?.status).toBe("COMPLETED");
  });

  it("reconciles an earlier pending payout by its stable key without resubmitting", async () => {
    const { service, provider, payouts } = createHarness();
    const initiate = jest.spyOn(provider, "initiate");
    const initiated = await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);
    const payout = payouts.get(initiated.id);
    if (!payout) throw new Error("Expected persisted payout");
    payout.status = "PENDING_APPROVAL";

    await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);
    const reconciled = await service.reconcilePayout(ACTOR_ID, payout.id);

    expect(initiate).toHaveBeenCalledTimes(1);
    expect(reconciled.status).toBe("COMPLETED");
  });

  it("does not process a settlement that has not been approved", async () => {
    const { service, provider, settlements, payouts } = createHarness();
    settlements.get(SETTLEMENT_ID)!.status = "PENDING_REVIEW";
    const initiate = jest.spyOn(provider, "initiate");

    await expect(
      service.processSettlement(ACTOR_ID, SETTLEMENT_ID),
    ).rejects.toThrow("Only approved settlements");

    expect(initiate).not.toHaveBeenCalled();
    expect(payouts.size).toBe(0);
  });

  it("revalidates financial entry eligibility and amount before claiming", async () => {
    const { service, provider, settlements, payouts } = createHarness();
    const settlement = settlements.get(SETTLEMENT_ID);
    if (!settlement) throw new Error("Expected settlement fixture");
    settlement.entries[0]!.ledgerEntry.suborder!.order!.paymentStatus = "UNPAID";
    const initiate = jest.spyOn(provider, "initiate");

    await expect(
      service.processSettlement(ACTOR_ID, SETTLEMENT_ID),
    ).rejects.toThrow("financial eligibility");
    expect(initiate).not.toHaveBeenCalled();
    expect(payouts.size).toBe(0);

    settlement.entries[0]!.ledgerEntry.suborder!.order!.paymentStatus = "PAID";
    settlement.amountKobo = 26000n;
    await expect(
      service.processSettlement(ACTOR_ID, SETTLEMENT_ID),
    ).rejects.toThrow("does not match");
    expect(initiate).not.toHaveBeenCalled();
  });

  it("keeps an unresolved provider lookup processing instead of marking it failed", async () => {
    const { service, provider, payouts } = createHarness();
    const initiate = jest.spyOn(provider, "initiate").mockRejectedValue(new Error("timeout"));
    await expect(service.processSettlement(ACTOR_ID, SETTLEMENT_ID)).rejects.toThrow();
    initiate.mockRestore();
    jest.spyOn(provider, "verify").mockResolvedValue({
      providerReference: null,
      status: "not_found",
    });

    const payout = [...payouts.values()][0];
    if (!payout) throw new Error("Expected persisted payout");
    const result = await service.reconcilePayout(ACTOR_ID, payout.id);

    expect(result.status).toBe("PROCESSING");
    expect(result.failureReason).toMatch(/has not confirmed/i);
  });

  it("processes different approved settlements independently", async () => {
    const { service, provider, payouts } = createHarness({
      settlementIds: [SETTLEMENT_ID, OTHER_SETTLEMENT_ID],
    });
    const initiate = jest.spyOn(provider, "initiate");

    await Promise.all([
      service.processSettlement(ACTOR_ID, SETTLEMENT_ID),
      service.processSettlement(ACTOR_ID, OTHER_SETTLEMENT_ID),
    ]);

    expect(initiate).toHaveBeenCalledTimes(2);
    expect(payouts.size).toBe(2);
    expect(new Set([...payouts.values()].map((payout) => payout.idempotencyKey)).size).toBe(2);
  });

  it("persists one payout, stable amount/destination, and processing audit events", async () => {
    const { service, payouts, settlements, auditEvents } = createHarness();
    const result = await service.processSettlement(ACTOR_ID, SETTLEMENT_ID);
    const payout = payouts.get(result.id);

    expect(payout).toMatchObject({
      settlementId: SETTLEMENT_ID,
      storeId: STORE_ID,
      destinationId: DESTINATION_ID,
      amountKobo: 25000n,
      idempotencyKey: `PAYOUT:${SETTLEMENT_ID}`,
    });
    expect(settlements.get(SETTLEMENT_ID)?.status).toBe("PROCESSING");
    expect(auditEvents.map((event) => event.action)).toEqual([
      "PAYOUT.CREATED",
      "PAYOUT.PROVIDER_INITIATED",
    ]);
  });

  it("does not add or mutate ledger entries when processing is retried", async () => {
    const { service, tx, payouts } = createHarness();
    await Promise.all([
      service.processSettlement(ACTOR_ID, SETTLEMENT_ID),
      service.processSettlement(ACTOR_ID, SETTLEMENT_ID),
    ]);

    expect(payouts.size).toBe(1);
    expect(tx).not.toHaveProperty("vendorLedgerEntry");
  });

  it("requires PAYOUT_MANAGE permission on the processing endpoint", async () => {
    const { REQUIRED_PERMISSION } = await import(
      "../src/identity/security/permission.decorator.js"
    );
    const prisma = {
      userRole: { findMany: jest.fn(async () => []) },
    };
    const guard = new PermissionGuard(
      new Reflector(),
      prisma as unknown as PrismaService,
    );
    const context = {
      getHandler: () => FinanceController.prototype.processSettlement,
      getClass: () => FinanceController,
      switchToHttp: () => ({ getRequest: () => ({ user: { id: ACTOR_ID } }) }),
    } as unknown as ExecutionContext;

    expect(
      Reflect.getMetadata(
        REQUIRED_PERMISSION,
        FinanceController.prototype.processSettlement,
      ),
    ).toBe("PAYOUT_MANAGE");
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

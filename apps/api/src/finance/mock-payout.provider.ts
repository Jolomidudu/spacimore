import { Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";

export interface PayoutProviderInitiation {
  providerReference: string;
  status: "processing" | "completed" | "failed";
}

export interface PayoutProviderResult {
  providerReference: string | null;
  status: "processing" | "completed" | "failed" | "not_found";
}

export interface PayoutProvider {
  initiate(input: {
    payoutId: string;
    amountKobo: bigint;
    destinationId: string;
    idempotencyKey: string;
  }): Promise<PayoutProviderInitiation>;
  verify(input: {
    providerReference: string | null;
    idempotencyKey: string;
  }): Promise<PayoutProviderResult>;
}

export const PAYOUT_PROVIDER = Symbol("PAYOUT_PROVIDER");

@Injectable()
export class MockPayoutProvider implements PayoutProvider {
  private readonly initiations = new Map<
    string,
    {
      amountKobo: bigint;
      destinationId: string;
      result: PayoutProviderInitiation;
    }
  >();

  async initiate(input: {
    payoutId: string;
    amountKobo: bigint;
    destinationId: string;
    idempotencyKey: string;
  }): Promise<PayoutProviderInitiation> {
    const existing = this.initiations.get(input.idempotencyKey);
    if (existing) {
      if (
        existing.amountKobo !== input.amountKobo ||
        existing.destinationId !== input.destinationId
      ) {
        throw new Error("Payout idempotency key was reused with different details.");
      }
      return existing.result;
    }

    const result = {
      providerReference: `MOCK_PAYOUT_${createHash("sha256")
        .update(input.idempotencyKey)
        .digest("hex")
        .slice(0, 24)
        .toUpperCase()}`,
      status: "processing",
    } as const;
    this.initiations.set(input.idempotencyKey, {
      amountKobo: input.amountKobo,
      destinationId: input.destinationId,
      result,
    });
    return result;
  }

  async verify(input: {
    providerReference: string | null;
    idempotencyKey: string;
  }): Promise<PayoutProviderResult> {
    const initiation = this.initiations.get(input.idempotencyKey);
    if (!initiation) {
      return { providerReference: null, status: "not_found" };
    }
    if (
      input.providerReference &&
      initiation.result.providerReference !== input.providerReference
    ) {
      throw new Error("Payout provider reference does not match the idempotency key.");
    }
    return {
      providerReference: initiation.result.providerReference,
      status: "completed",
    };
  }
}

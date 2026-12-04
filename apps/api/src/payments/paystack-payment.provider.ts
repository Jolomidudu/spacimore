import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { PaymentConfig } from "./payment.config.js";

export interface PaystackInitialization {
  authorizationUrl: string;
  providerReference: string;
  providerTransactionId: string | null;
}

export interface PaystackVerification {
  status: string | null;
  reference: string | null;
  amountKobo: number | null;
  currency: string | null;
  transactionId: string | null;
  gatewayResponse: string | null;
}

export interface PaystackRefundInitiation {
  providerReference: string | null;
  providerTransactionId: string | null;
  status: "pending" | "processed" | "failed" | "unknown";
}

@Injectable()
export class PaystackPaymentProvider {
  constructor(private readonly config: ConfigService) {}

  private get settings(): PaymentConfig {
    return this.config.getOrThrow<PaymentConfig>("payment");
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`${this.settings.apiBaseUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${this.settings.secretKey}`,
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    const body = await response.json() as { status?: boolean; message?: string; data?: T };
    if (!response.ok || body.status === false) {
      throw new Error(body.message ?? `Paystack request failed with HTTP ${response.status}.`);
    }
    return body.data as T;
  }

  async initialize(input: {
    email: string;
    amountKobo: bigint;
    reference: string;
    orderId: string;
    attemptId: string;
  }): Promise<PaystackInitialization> {
    const amount = input.amountKobo > BigInt(Number.MAX_SAFE_INTEGER)
      ? null
      : Number(input.amountKobo);
    if (amount === null) throw new Error("Payment amount exceeds the supported provider range.");

    const data = await this.request<{
      authorization_url: string;
      reference: string;
      access_code?: string;
    }>("/transaction/initialize", {
      method: "POST",
      body: JSON.stringify({
        email: input.email,
        amount,
        currency: "NGN",
        reference: input.reference,
        callback_url: this.settings.callbackUrl ?? undefined,
        metadata: {
          orderId: input.orderId,
          paymentAttemptId: input.attemptId,
          marketplace: "Spacimore",
        },
      }),
    });
    return {
      authorizationUrl: data.authorization_url,
      providerReference: data.reference,
      providerTransactionId: null,
    };
  }

  async verify(reference: string): Promise<PaystackVerification> {
    const encoded = encodeURIComponent(reference);
    const data = await this.request<{
      id?: number;
      status?: string;
      reference?: string;
      amount?: number;
      currency?: string;
      gateway_response?: string;
    }>(`/transaction/verify/${encoded}`);
    return {
      status: data.status ?? null,
      reference: data.reference ?? null,
      amountKobo: typeof data.amount === "number" ? data.amount : null,
      currency: data.currency ?? null,
      transactionId: typeof data.id === "number" ? String(data.id) : null,
      gatewayResponse: data.gateway_response ?? null,
    };
  }

  async initiateRefund(input: {
    providerReference: string;
    providerTransactionId: string | null;
    amountKobo: bigint;
    internalReference: string;
  }): Promise<PaystackRefundInitiation> {
    const amount = input.amountKobo > BigInt(Number.MAX_SAFE_INTEGER)
      ? null
      : Number(input.amountKobo);
    if (amount === null) throw new Error("Refund amount exceeds the supported provider range.");

    const target = input.providerTransactionId ?? input.providerReference;
    const data = await this.request<{
      id?: number;
      status?: string;
      domain?: string;
      transaction?: number;
      customer_note?: string;
      merchant_note?: string;
      refund_reference?: string;
      reference?: string;
    }>(`/refund/transaction/${encodeURIComponent(target)}`, {
      method: "POST",
      body: JSON.stringify({
        amount,
        currency: "NGN",
        reference: input.internalReference,
      }),
    });
    const providerStatus = data.status?.toLowerCase();
    return {
      providerReference:
        data.refund_reference ??
        data.reference ??
        (typeof data.id === "number" ? String(data.id) : null),
      providerTransactionId:
        typeof data.transaction === "number"
          ? String(data.transaction)
          : input.providerTransactionId,
      status:
        providerStatus === "processed"
          ? "processed"
          : providerStatus === "failed"
            ? "failed"
            : providerStatus === "pending"
              ? "pending"
              : "unknown",
    };
  }
}

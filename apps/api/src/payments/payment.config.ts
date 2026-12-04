import { registerAs } from "@nestjs/config";

export interface PaymentConfig {
  secretKey: string;
  publicKey: string | null;
  apiBaseUrl: string;
  callbackUrl: string | null;
  expiryPollIntervalMs: number;
}

export function validatePaymentConfig(environment: NodeJS.ProcessEnv): PaymentConfig {
  const secretKey = environment.PAYSTACK_SECRET_KEY?.trim();
  if (!secretKey) {
    if (environment.NODE_ENV === "test") {
      return {
        secretKey: "test-only-paystack-secret",
        publicKey: null,
        apiBaseUrl: "https://api.paystack.co",
        callbackUrl: null,
        expiryPollIntervalMs: 60_000,
      };
    }
    throw new Error("PAYSTACK_SECRET_KEY must be configured.");
  }

  const apiBaseUrl = (environment.PAYSTACK_API_BASE_URL?.trim() ?? "https://api.paystack.co")
    .replace(/\/+$/, "");
  try {
    const parsed = new URL(apiBaseUrl);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") {
      throw new Error("Paystack API base URL must use HTTPS.");
    }
  } catch {
    throw new Error("PAYSTACK_API_BASE_URL must be a valid URL.");
  }

  const callbackUrl = environment.PAYSTACK_CALLBACK_URL?.trim() || null;
  if (callbackUrl) {
    try {
      const parsed = new URL(callbackUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new Error("PAYSTACK_CALLBACK_URL must use HTTP or HTTPS.");
      }
    } catch {
      throw new Error("PAYSTACK_CALLBACK_URL must be a valid URL.");
    }
  }

  const expiryPollIntervalMs = environment.PAYMENT_RESERVATION_POLL_INTERVAL_MS
    ? Number(environment.PAYMENT_RESERVATION_POLL_INTERVAL_MS)
    : 60_000;
  if (!Number.isInteger(expiryPollIntervalMs) || expiryPollIntervalMs < 10_000) {
    throw new Error("PAYMENT_RESERVATION_POLL_INTERVAL_MS must be an integer of at least 10000.");
  }

  return {
    secretKey,
    publicKey: environment.PAYSTACK_PUBLIC_KEY?.trim() || null,
    apiBaseUrl,
    callbackUrl,
    expiryPollIntervalMs,
  };
}

export const paymentConfig = registerAs(
  "payment",
  (): PaymentConfig => validatePaymentConfig(process.env),
);

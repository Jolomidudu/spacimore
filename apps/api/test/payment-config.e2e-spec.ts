import { describe, expect, it } from "@jest/globals";
import { validatePaymentConfig } from "../src/payments/payment.config.js";

describe("Paystack payment configuration", () => {
  it("uses an isolated test fallback without requiring live credentials", () => {
    const config = validatePaymentConfig({
      NODE_ENV: "test",
    });
    expect(config.secretKey).toBe("test-only-paystack-secret");
  });

  it("requires a configured secret outside test mode", () => {
    expect(() => validatePaymentConfig({ NODE_ENV: "production" })).toThrow(
      "PAYSTACK_SECRET_KEY must be configured.",
    );
  });

  it("rejects invalid API base URLs", () => {
    expect(() => validatePaymentConfig({
      NODE_ENV: "test",
      PAYSTACK_SECRET_KEY: "test-secret",
      PAYSTACK_API_BASE_URL: "http://example.com",
    })).toThrow("PAYSTACK_API_BASE_URL");
  });
});

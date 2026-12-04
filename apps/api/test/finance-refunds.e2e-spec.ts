import { describe, expect, it, jest } from "@jest/globals";
import { PaystackPaymentProvider } from "../src/payments/paystack-payment.provider.js";

describe("Phase 3.7 refund provider boundary", () => {
  it("initiates a refund with integer kobo and an isolated provider reference", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: true,
        data: {
          id: 987,
          status: "processed",
          refund_reference: "RF_PROVIDER_123",
          transaction: 456,
        },
      }),
    } as Response);
    const config = {
      getOrThrow: () => ({
        secretKey: "test-only-paystack-secret",
        apiBaseUrl: "https://api.paystack.co",
        callbackUrl: null,
      }),
    };
    const provider = new PaystackPaymentProvider(config as never);

    const result = await provider.initiateRefund({
      providerReference: "SPM_TEST",
      providerTransactionId: "456",
      amountKobo: BigInt(12500),
      internalReference: "SPM_RF_TEST",
    });

    expect(result).toEqual({
      providerReference: "RF_PROVIDER_123",
      providerTransactionId: "456",
      status: "processed",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toMatchObject({
      amount: 12500,
      currency: "NGN",
      reference: "SPM_RF_TEST",
    });
    fetchMock.mockRestore();
  });

  it("rejects provider amounts above the JavaScript safe integer range", async () => {
    const config = {
      getOrThrow: () => ({
        secretKey: "test-only-paystack-secret",
        apiBaseUrl: "https://api.paystack.co",
        callbackUrl: null,
      }),
    };
    const provider = new PaystackPaymentProvider(config as never);

    await expect(provider.initiateRefund({
      providerReference: "SPM_TEST",
      providerTransactionId: null,
      amountKobo: BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1),
      internalReference: "SPM_RF_TEST",
    })).rejects.toThrow("Refund amount exceeds");
  });
});

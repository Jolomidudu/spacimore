"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { refreshAccessToken } from "@/lib/auth-client";
import { verifyOrderPayment, type PaymentAttempt } from "@/lib/checkout-client";

function PaymentReturnContent() {
  const searchParams = useSearchParams();
  const reference = searchParams.get("reference") ?? searchParams.get("trxref");
  const [attempt, setAttempt] = useState<PaymentAttempt | null>(null);
  const [error, setError] = useState("");
  const [rechecking, setRechecking] = useState(false);

  useEffect(() => {
    let active = true;
    async function verify() {
      if (!reference) {
        setError("No payment reference was returned.");
        return;
      }
      try {
        await refreshAccessToken();
        const result = await verifyOrderPayment(reference);
        if (active) setAttempt(result);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not verify payment.");
      }
    }
    void verify();
    return () => { active = false; };
  }, [reference]);

  async function recheck() {
    if (!reference) return;
    setRechecking(true);
    setError("");
    try {
      await refreshAccessToken();
      setAttempt(await verifyOrderPayment(reference));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not verify payment.");
    } finally {
      setRechecking(false);
    }
  }

  return (
    <main className="shell py-12">
      <h1 className="text-3xl font-semibold">Payment status</h1>
      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-red-800">{error}</p>}
      {!attempt && !error && <p className="mt-5">Verifying payment with Spacimore...</p>}
      {attempt && (
        <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-6">
          <p className="font-semibold">{attempt.status}</p>
          {attempt.status === "SUCCESS" && <p className="mt-2 text-emerald-800">Payment verified and order confirmed.</p>}
          {attempt.status === "PENDING" && (
            <>
              <p className="mt-2">Payment is still pending. You can recheck it safely.</p>
              <button
                type="button"
                onClick={() => void recheck()}
                disabled={rechecking}
                className="mt-4 rounded-lg border border-emerald-800 px-4 py-2 font-semibold text-emerald-800 disabled:opacity-60"
              >
                {rechecking ? "Rechecking..." : "Recheck payment"}
              </button>
            </>
          )}
          {attempt.status === "FAILED" && <p className="mt-2 text-red-700">Payment failed. You can retry from the order page.</p>}
          {attempt.status === "ABANDONED" && <p className="mt-2">Payment was abandoned. You can retry from the order page.</p>}
          <Link href={`/account/orders/${attempt.orderId}`} className="mt-5 inline-block font-semibold text-emerald-800 underline">
            View order
          </Link>
        </div>
      )}
    </main>
  );
}

export default function PaymentReturnPage() {
  return (
    <Suspense fallback={<main className="shell py-12">Loading payment status...</main>}>
      <PaymentReturnContent />
    </Suspense>
  );
}

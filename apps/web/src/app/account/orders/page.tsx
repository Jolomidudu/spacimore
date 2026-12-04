"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { refreshAccessToken } from "@/lib/auth-client";
import { listOrders, type OrderList } from "@/lib/checkout-client";
import { formatKobo } from "@/lib/marketplace-api";

function statusLabel(status: string) {
  return status.replaceAll("_", " ");
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<OrderList | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        await refreshAccessToken();
      } catch {
        window.location.replace("/login");
        return;
      }

      try {
        const result = await listOrders(page);
        if (active) setOrders(result);
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load orders.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [page, retry]);

  return (
    <main className="shell min-h-[60vh] py-8 sm:py-12">
      <p className="text-sm font-semibold uppercase tracking-wide text-emerald-800">Your account</p>
      <h1 className="mt-1 text-3xl font-semibold">Orders</h1>
      {error && (
        <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setRetry((current) => current + 1)}
            className="mt-2 text-sm font-semibold underline"
          >
            Try again
          </button>
        </div>
      )}

      {loading ? (
        <p role="status" className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 text-slate-600">
          Loading orders...
        </p>
      ) : !error && orders?.items.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
          <p>You have not placed an order yet.</p>
          <Link href="/search" className="mt-3 inline-block font-semibold text-emerald-800 underline">
            Continue shopping
          </Link>
        </div>
      ) : !error && orders && (
        <>
          <div className="mt-6 space-y-3">
            {orders.items.map((order) => (
              <Link
                key={order.id}
                href={`/account/orders/${encodeURIComponent(order.id)}`}
                className="block rounded-2xl border border-slate-200 bg-white p-5 hover:border-emerald-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-800"
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <strong>{order.orderNumber}</strong>
                    <p className="text-sm text-slate-600">{new Date(order.createdAt).toLocaleString()}</p>
                  </div>
                  <div className="sm:text-right">
                    <p>{statusLabel(order.status)} · Payment {statusLabel(order.paymentStatus)}</p>
                    <strong>{formatKobo(order.totalPayableKobo)}</strong>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  <span>{order.itemCount} {order.itemCount === 1 ? "item" : "items"}</span>
                  <span aria-hidden="true">·</span>
                  <span>{order.suborderCount} {order.suborderCount === 1 ? "vendor order" : "vendor orders"}</span>
                  {order.fulfilmentStatuses.map((status) => (
                    <span key={status} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                      {statusLabel(status)}
                    </span>
                  ))}
                </div>
                {order.suborderCount > 1 && (
                  <p className="mt-2 text-sm font-medium text-emerald-900">
                    Items from different vendors may arrive separately.
                  </p>
                )}
              </Link>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Page {orders.pagination.page} of {Math.max(orders.pagination.totalPages, 1)}
              {" · "}{orders.pagination.total} {orders.pagination.total === 1 ? "order" : "orders"}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={loading || page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={loading || page >= orders.pagination.totalPages}
                onClick={() => setPage((current) => current + 1)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </main>
  );
}

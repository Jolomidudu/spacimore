"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  beginVendorOrderProcessing,
  getVendorOrder,
  getVendorOrderById,
  markVendorOrderReady,
  type VendorOrderDetail,
} from "@/lib/auth-client";
import { formatDate, formatKobo, formatStatus } from "./order-format";

export function VendorOrderDetailPage({
  vendorOrderId,
  storeId,
}: {
  vendorOrderId: string;
  storeId?: string;
}) {
  const [order, setOrder] = useState<VendorOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const fetchOrder = useCallback(
    () => storeId
      ? getVendorOrder(storeId, vendorOrderId)
      : getVendorOrderById(vendorOrderId),
    [storeId, vendorOrderId],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setOrder(await fetchOrder());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the vendor order.");
    } finally {
      setLoading(false);
    }
  }, [fetchOrder]);

  useEffect(() => {
    let active = true;
    void fetchOrder()
      .then((result) => {
        if (active) {
          setOrder(result);
          setError("");
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Unable to load the vendor order.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchOrder]);

  async function act(action: "process" | "ready") {
    if (!order) return;
    const confirmed = window.confirm(
      action === "process"
        ? "Begin processing this paid vendor suborder?"
        : "Mark this vendor suborder ready for dispatch?",
    );
    if (!confirmed) return;

    setActing(true);
    setError("");
    setMessage("");
    try {
      if (action === "process") {
        await beginVendorOrderProcessing(order.storeId, vendorOrderId);
        setMessage("Order processing started.");
      } else {
        await markVendorOrderReady(order.storeId, vendorOrderId);
        setMessage("Order marked ready for dispatch.");
      }
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update the vendor order.");
    } finally {
      setActing(false);
    }
  }

  if (loading) return <p role="status">Loading vendor order...</p>;
  if (error && !order) {
    return (
      <div>
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p>
        <button type="button" onClick={() => void reload()} className="mt-4 rounded-lg border px-4 py-2">
          Try again
        </button>
      </div>
    );
  }
  if (!order) return <p>Vendor order not found.</p>;

  const paidAndActive =
    order.parentOrder.paymentStatus === "PAID" &&
    order.parentOrder.status !== "CANCELLED";
  const canProcess = paidAndActive && order.status === "CONFIRMED";
  const canMarkReady = paidAndActive && order.status === "PROCESSING";
  const address = order.customer.address;

  return (
    <section>
      <Link href="/vendor/orders" className="text-sm font-medium text-indigo-700 hover:underline">
        Back to vendor orders
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{order.suborderNumber}</h1>
      <p className="mt-2 text-sm text-slate-600">
        Vendor suborder · Parent customer order {order.parentOrder.orderNumber}
      </p>
      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-700">
          {message}
        </p>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid content-start gap-5">
          <article className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold">Purchased items</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Snapshot prices are fixed at purchase.
                </p>
              </div>
              <p className="font-semibold">{formatKobo(order.subtotalKobo, order.currency)}</p>
            </div>
            <div className="mt-4 divide-y divide-slate-100">
              {order.items.map((item) => (
                <div key={item.id} className="flex flex-wrap justify-between gap-4 py-4 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="font-medium">{item.listingTitle || item.productName}</p>
                    {item.variantDescription != null && (
                      <p className="mt-1 text-sm text-slate-500">
                        {typeof item.variantDescription === "string"
                          ? item.variantDescription
                          : JSON.stringify(item.variantDescription)}
                      </p>
                    )}
                    <p className="mt-1 text-sm text-slate-500">
                      SKU: {item.vendorSku || "Not set"}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      {item.quantity} × {formatKobo(item.unitPriceKobo, order.currency)}
                    </p>
                  </div>
                  <p className="font-medium">{formatKobo(item.lineTotalKobo, order.currency)}</p>
                </div>
              ))}
            </div>
          </article>

          <article className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-semibold">Vendor fulfilment history</h2>
            {order.history.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No fulfilment actions recorded.</p>
            ) : (
              <ol className="mt-4 grid gap-4 border-l border-slate-200 pl-4">
                {order.history.map((event, index) => {
                  const previous = event.statusTransition?.previousStatus;
                  const next = event.statusTransition?.newStatus;
                  return (
                    <li key={`${event.action}-${event.occurredAt}-${index}`} className="relative text-sm">
                      <span className="absolute -left-[1.32rem] top-1 h-2 w-2 rounded-full bg-indigo-600" />
                      <p className="font-medium">{formatStatus(event.action.replaceAll(".", " "))}</p>
                      {typeof previous === "string" && typeof next === "string" && (
                        <p className="text-slate-600">
                          {formatStatus(previous)} → {formatStatus(next)}
                        </p>
                      )}
                      <p className="mt-1 text-slate-500">{formatDate(event.occurredAt)}</p>
                    </li>
                  );
                })}
              </ol>
            )}
          </article>

          {order.logistics && (
            <article className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="font-semibold">Shipment and delivery progress</h2>
              <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div><dt className="text-slate-500">Shipment</dt><dd>{formatStatus(order.logistics.status)}</dd></div>
                <div><dt className="text-slate-500">Pickup</dt><dd>{formatStatus(order.logistics.pickupStatus)}</dd></div>
                <div><dt className="text-slate-500">Delivery</dt><dd>{formatStatus(order.logistics.deliveryStatus)}</dd></div>
                {order.logistics.trackingReference && (
                  <div><dt className="text-slate-500">Tracking reference</dt><dd>{order.logistics.trackingReference}</dd></div>
                )}
                {order.logistics.logisticsProviderName && (
                  <div><dt className="text-slate-500">Delivery provider</dt><dd>{order.logistics.logisticsProviderName}</dd></div>
                )}
                {order.logistics.pickupScheduledAt && (
                  <div><dt className="text-slate-500">Pickup scheduled</dt><dd>{formatDate(order.logistics.pickupScheduledAt)}</dd></div>
                )}
                {order.logistics.pickupConfirmedAt && (
                  <div><dt className="text-slate-500">Collected</dt><dd>{formatDate(order.logistics.pickupConfirmedAt)}</dd></div>
                )}
              </dl>
              {order.logistics.events && order.logistics.events.length > 0 && (
                <ol className="mt-5 grid gap-3 border-l border-slate-200 pl-4">
                  {order.logistics.events.map((event, index) => (
                    <li key={`${event.eventType}-${event.occurredAt}-${index}`} className="relative text-sm">
                      <span className="absolute -left-[1.32rem] top-1 h-2 w-2 rounded-full bg-slate-500" />
                      <p className="font-medium">{formatStatus(event.eventType.replaceAll("_", " "))}</p>
                      <p className="text-slate-500">{formatDate(event.occurredAt)}</p>
                      {event.trackingReference && (
                        <p className="text-slate-500">Tracking: {event.trackingReference}</p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {order.logistics.dispatchedAt && (
                <p className="mt-4 text-sm text-slate-600">Dispatched {formatDate(order.logistics.dispatchedAt)}</p>
              )}
              {order.logistics.inTransitAt && (
                <p className="mt-2 text-sm text-slate-600">In transit {formatDate(order.logistics.inTransitAt)}</p>
              )}
              {order.logistics.outForDeliveryAt && (
                <p className="mt-2 text-sm text-slate-600">Out for delivery {formatDate(order.logistics.outForDeliveryAt)}</p>
              )}
              {order.logistics.deliveredAt && (
                <p className="mt-2 text-sm text-slate-600">Delivered {formatDate(order.logistics.deliveredAt)}</p>
              )}
              {order.logistics.deliveryFailedAt && (
                <p className="mt-2 text-sm text-amber-700">A delivery attempt failed {formatDate(order.logistics.deliveryFailedAt)}.</p>
              )}
            </article>
          )}
        </div>

        <aside className="grid content-start gap-5">
          <article className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-semibold">Order status</h2>
            <p className="mt-3">{formatStatus(order.status)}</p>
            <p className="mt-2 text-sm text-slate-600">
              Parent payment: {formatStatus(order.parentOrder.paymentStatus)}
            </p>
            {order.parentOrder.status === "CANCELLED" && (
              <p className="mt-3 text-sm text-red-700">This parent order was cancelled; fulfilment is unavailable.</p>
            )}
            {order.parentOrder.paymentStatus !== "PAID" && (
              <p className="mt-3 text-sm text-amber-700">Fulfilment actions are available only after payment is confirmed.</p>
            )}
            <div className="mt-5 grid gap-2">
              {order.status === "CONFIRMED" && (
                <button
                  type="button"
                  disabled={acting || !canProcess}
                  onClick={() => void act("process")}
                  className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {acting ? "Updating..." : "Begin processing"}
                </button>
              )}
              {order.status === "PROCESSING" && (
                <button
                  type="button"
                  disabled={acting || !canMarkReady}
                  onClick={() => void act("ready")}
                  className="rounded-lg border border-indigo-700 px-4 py-2 text-sm font-semibold text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {acting ? "Updating..." : "Mark ready for dispatch"}
                </button>
              )}
              {order.status === "FULFILLED" && (
                <p className="text-sm text-slate-600">
                  The vendor has marked this suborder ready. Shipment handling is managed by operations.
                </p>
              )}
            </div>
          </article>

          <article className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-semibold">Delivery details</h2>
            <div className="mt-3 space-y-1 text-sm leading-6 text-slate-700">
              <p>{order.customer.recipientName}</p>
              <p>{order.customer.recipientPhone}</p>
              <p>{address.streetAddress}{address.buildingDetails ? `, ${address.buildingDetails}` : ""}</p>
              <p>
                {[address.neighborhood, address.lga, address.city, address.state]
                  .filter((value): value is string => Boolean(value))
                  .join(", ")}
              </p>
              {address.landmark && <p>Landmark: {address.landmark}</p>}
              {address.deliveryInstructions && <p>Instructions: {address.deliveryInstructions}</p>}
            </div>
          </article>
        </aside>
      </div>
    </section>
  );
}

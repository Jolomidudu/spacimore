"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { refreshAccessToken } from "@/lib/auth-client";
import { getOrder, type CheckoutOrder } from "@/lib/checkout-client";
import { formatKobo } from "@/lib/marketplace-api";

function statusLabel(status: string) {
  return status.replaceAll("_", " ");
}

function dateLabel(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString() : "—";
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default function OrderDetailPage() {
  const params = useParams<{ orderId: string }>();
  const [order, setOrder] = useState<CheckoutOrder | null>(null);
  const [loadedOrderId, setLoadedOrderId] = useState("");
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
        const result = await getOrder(params.orderId);
        if (active) setOrder(result);
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load this order.");
        }
      } finally {
        if (active) {
          setLoadedOrderId(params.orderId);
          setLoading(false);
        }
      }
    }
    void load();
    return () => { active = false; };
  }, [params.orderId, retry]);

  if (loading || loadedOrderId !== params.orderId) {
    return (
      <main className="shell min-h-[60vh] py-12">
        <p role="status">Loading order...</p>
      </main>
    );
  }

  if (error || !order) {
    return (
      <main className="shell min-h-[60vh] py-8 sm:py-12">
        <Link href="/account/orders" className="text-sm font-semibold text-emerald-800 underline">
          All orders
        </Link>
        <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          <p>{error || "Order not found."}</p>
          <button
            type="button"
            onClick={() => setRetry((current) => current + 1)}
            className="mt-2 text-sm font-semibold underline"
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="shell min-h-[60vh] py-8 sm:py-12">
      <Link href="/account/orders" className="text-sm font-semibold text-emerald-800 underline">
        All orders
      </Link>
      <div className="mt-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm text-slate-600">Placed {dateLabel(order.createdAt)}</p>
          <h1 className="text-3xl font-semibold">{order.orderNumber}</h1>
        </div>
        <div className="flex flex-wrap gap-2 text-sm font-semibold">
          <span className="rounded-full bg-slate-100 px-3 py-1">{statusLabel(order.status)}</span>
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-900">
            Payment {statusLabel(order.paymentStatus)}
          </span>
        </div>
      </div>

      {order.suborders.length > 1 && (
        <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
          This order includes items from {order.suborders.length} vendors. Each vendor order is tracked separately, so items may arrive in separate deliveries.
        </p>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <Section title="Vendor orders and delivery tracking">
            <div className="space-y-5">
              {order.suborders.map((suborder) => (
                <article key={suborder.id} className="rounded-xl border border-slate-200 p-4 sm:p-5">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                        Vendor order {suborder.suborderNumber}
                      </p>
                      <h3 className="mt-1 font-semibold">{suborder.store.name}</h3>
                      <p className="text-sm text-slate-600">{suborder.vendor.displayName}</p>
                    </div>
                    <span className="w-fit rounded-full bg-slate-100 px-3 py-1 text-sm">
                      {statusLabel(suborder.status)}
                    </span>
                  </div>

                  {suborder.logistics ? (
                    <div className="mt-4 rounded-lg bg-slate-50 p-4">
                      <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-start">
                        <div>
                          <h4 className="font-semibold">Shipment {suborder.logistics.shipmentNumber}</h4>
                          {suborder.logistics.logisticsProviderName && (
                            <p className="text-sm text-slate-600">{suborder.logistics.logisticsProviderName}</p>
                          )}
                        </div>
                        <span className="w-fit rounded-full bg-white px-3 py-1 text-sm font-medium">
                          {statusLabel(suborder.logistics.status)}
                        </span>
                      </div>
                      {suborder.logistics.trackingReference && (
                        <p className="mt-3 break-all text-sm">
                          Tracking reference: <strong>{suborder.logistics.trackingReference}</strong>
                        </p>
                      )}
                      <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                        <div>
                          <dt className="text-slate-500">Pickup</dt>
                          <dd className="font-medium">{statusLabel(suborder.logistics.pickupStatus)}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Delivery</dt>
                          <dd className="font-medium">{statusLabel(suborder.logistics.deliveryStatus)}</dd>
                        </div>
                        {suborder.logistics.pickupScheduledAt && (
                          <div>
                            <dt className="text-slate-500">Pickup scheduled</dt>
                            <dd className="font-medium">{dateLabel(suborder.logistics.pickupScheduledAt)}</dd>
                          </div>
                        )}
                        {suborder.logistics.deliveredAt && (
                          <div>
                            <dt className="text-slate-500">Delivered</dt>
                            <dd className="font-medium">{dateLabel(suborder.logistics.deliveredAt)}</dd>
                          </div>
                        )}
                        {suborder.logistics.deliveryFailureReason && (
                          <div className="sm:col-span-2">
                            <dt className="text-slate-500">Delivery update</dt>
                            <dd className="font-medium">{statusLabel(suborder.logistics.deliveryFailureReason)}</dd>
                          </div>
                        )}
                      </dl>
                      {suborder.logistics.events.length > 0 ? (
                        <ol className="mt-4 space-y-3 border-l-2 border-emerald-200 pl-4">
                          {suborder.logistics.events.map((event, index) => (
                            <li key={`${event.eventType}-${event.occurredAt}-${index}`} className="text-sm">
                              <p className="font-medium">{statusLabel(event.eventType)}</p>
                              <p className="text-xs text-slate-500">{dateLabel(event.occurredAt)}</p>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p className="mt-4 text-sm text-slate-600">No shipment events are available yet.</p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                      Shipment tracking is not available yet for this vendor order.
                    </p>
                  )}

                  <div className="mt-4 divide-y divide-slate-100">
                    {suborder.items.map((item) => (
                      <div key={item.id} className="flex flex-col justify-between gap-2 py-4 sm:flex-row sm:gap-4">
                        <div>
                          <strong>{item.listingTitle || item.productName}</strong>
                          {item.variantDescription !== null && (
                            <p className="text-sm text-slate-600">Selected variant</p>
                          )}
                          <p className="text-sm text-slate-600">Quantity: {item.quantity}</p>
                        </div>
                        <div className="sm:text-right">
                          <p className="text-sm">{formatKobo(item.unitPriceKobo)} each</p>
                          <strong>{formatKobo(item.lineTotalKobo)}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </Section>

          <Section title="Payment history">
            {(order.paymentHistory ?? []).length === 0 ? (
              <p className="text-sm text-slate-600">No payment attempts have been recorded.</p>
            ) : (
              <div className="space-y-3">
                {order.paymentHistory?.map((payment) => (
                  <article key={payment.id} className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center">
                    <div>
                      <p className="font-medium">{payment.provider} · {statusLabel(payment.status)}</p>
                      <p className="text-sm text-slate-600">Started {dateLabel(payment.initiatedAt)}</p>
                    </div>
                    <strong>{formatKobo(payment.amountKobo)}</strong>
                  </article>
                ))}
              </div>
            )}
          </Section>
        </div>

        <aside className="space-y-5">
          <Section title="Order summary">
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-3"><dt>Subtotal</dt><dd className="font-semibold">{formatKobo(order.subtotalKobo)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Delivery</dt><dd className="font-semibold">{formatKobo(order.deliveryFeeKobo)}</dd></div>
              <div className="flex justify-between gap-3 border-t border-slate-200 pt-3 text-base"><dt>Total</dt><dd className="font-semibold">{formatKobo(order.totalPayableKobo)}</dd></div>
            </dl>
          </Section>
          <Section title="Delivery address">
            <address className="not-italic text-sm leading-6">
              <strong>{order.addressSnapshot.recipientName}</strong><br />
              {order.addressSnapshot.recipientPhone}<br />
              {order.addressSnapshot.streetAddress}<br />
              {order.addressSnapshot.buildingDetails && <>{order.addressSnapshot.buildingDetails}<br /></>}
              {order.addressSnapshot.neighborhood && <>{order.addressSnapshot.neighborhood}, </>}
              {order.addressSnapshot.city}, {order.addressSnapshot.lga}, {order.addressSnapshot.state}
            </address>
          </Section>
          <Section title="Order dates">
            <dl className="space-y-3 text-sm">
              <div><dt className="text-slate-500">Placed</dt><dd>{dateLabel(order.createdAt)}</dd></div>
              {order.confirmedAt && <div><dt className="text-slate-500">Confirmed</dt><dd>{dateLabel(order.confirmedAt)}</dd></div>}
              {order.completedAt && <div><dt className="text-slate-500">Completed</dt><dd>{dateLabel(order.completedAt)}</dd></div>}
              {order.cancelledAt && <div><dt className="text-slate-500">Cancelled</dt><dd>{dateLabel(order.cancelledAt)}</dd></div>}
            </dl>
          </Section>
        </aside>
      </div>
    </main>
  );
}

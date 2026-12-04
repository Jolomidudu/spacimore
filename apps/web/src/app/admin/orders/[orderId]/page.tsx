"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { getAdminOrder, type AdminOrderDetail } from "@/lib/auth-client";
import { formatKobo } from "@/lib/marketplace-api";

function statusLabel(value: string) {
  return value.replaceAll("_", " ");
}

function dateLabel(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString() : "—";
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Detail({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap text-sm font-medium">{value || "—"}</dd>
    </div>
  );
}

export default function AdminOrderDetailPage() {
  const params = useParams<{ orderId: string }>();
  const [order, setOrder] = useState<AdminOrderDetail | null>(null);
  const [loadedOrderId, setLoadedOrderId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getAdminOrder(params.orderId)
      .then((result) => {
        if (!active) return;
        setOrder(result);
        setError("");
        setLoadedOrderId(params.orderId);
      })
      .catch((cause) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Could not load this order.");
        setLoadedOrderId(params.orderId);
      });
    return () => {
      active = false;
    };
  }, [params.orderId]);

  if (loadedOrderId !== params.orderId) {
    return <p role="status" className="p-4 text-sm text-slate-500">Loading order...</p>;
  }
  if (error || !order) {
    return (
      <section>
        <Link href="/admin/orders" className="text-sm font-semibold text-indigo-700 hover:underline">
          ← Back to orders
        </Link>
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
          {error || "Order not found."}
        </p>
      </section>
    );
  }

  const address = order.deliveryAddress;
  return (
    <section>
      <Link href="/admin/orders" className="text-sm font-semibold text-indigo-700 hover:underline">
        ← Back to orders
      </Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">{order.orderNumber}</h1>
          <p className="mt-1 text-sm text-slate-500">
            Created {dateLabel(order.createdAt)} · Updated {dateLabel(order.updatedAt)}
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-medium">
          {statusLabel(order.status)}
        </span>
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Section title="Customer and delivery information">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Detail label="Customer email" value={order.customer.email} />
            <Detail label="Customer status" value={statusLabel(order.customer.status)} />
            <Detail label="Recipient" value={address.recipientName} />
            <Detail label="Recipient phone" value={address.recipientPhone} />
            <Detail label="Delivery address" value={[
              address.streetAddress,
              address.buildingDetails,
              address.neighborhood,
              address.city,
              address.lga,
              address.state,
            ].filter(Boolean).join(", ")} />
            <Detail label="Landmark" value={address.landmark} />
            <Detail label="Address label" value={address.customLabel || statusLabel(address.label)} />
            <Detail label="Delivery instructions" value={address.deliveryInstructions} />
          </dl>
        </Section>

        <Section title="Parent order summary">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Detail label="Order status" value={statusLabel(order.status)} />
            <Detail label="Payment status" value={statusLabel(order.paymentStatus)} />
            <Detail label="Currency" value={order.currency} />
            <Detail label="Subtotal" value={formatKobo(order.totals.subtotalKobo)} />
            <Detail label="Delivery fee" value={formatKobo(order.totals.deliveryFeeKobo)} />
            <Detail label="Total payable" value={formatKobo(order.totals.totalPayableKobo)} />
            <Detail label="Confirmed" value={dateLabel(order.confirmedAt)} />
            <Detail label="Completed" value={dateLabel(order.completedAt)} />
          </dl>
        </Section>

        <Section title="Purchased items">
          {order.suborders.length === 0 ? (
            <p className="text-sm text-slate-500">No vendor items recorded.</p>
          ) : (
            <div className="grid gap-4">
              {order.suborders.map((suborder) => (
                <div key={suborder.id} className="rounded-lg border border-slate-200 p-4">
                  <p className="font-semibold">{suborder.store.name}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {suborder.vendor.displayName} · {suborder.suborderNumber}
                  </p>
                  <div className="mt-3 divide-y divide-slate-100">
                    {suborder.items.map((item) => (
                      <article key={item.id} className="flex flex-wrap justify-between gap-3 py-3 text-sm">
                        <div>
                          <p className="font-medium">{item.listingTitle || item.productName}</p>
                          <p className="mt-1 text-xs text-slate-500">
                            {item.productName} · Qty {item.quantity}
                            {item.vendorSku ? ` · SKU ${item.vendorSku}` : ""}
                          </p>
                          {item.variantDescription != null && (
                            <pre className="mt-2 whitespace-pre-wrap text-xs text-slate-500">
                              {JSON.stringify(item.variantDescription)}
                            </pre>
                          )}
                        </div>
                        <div className="text-right">
                          <p>{formatKobo(item.unitPriceKobo)} each</p>
                          <p className="font-semibold">{formatKobo(item.lineTotalKobo)}</p>
                        </div>
                      </article>
                    ))}
                    {suborder.items.length === 0 && (
                      <p className="py-3 text-sm text-slate-500">No item snapshots recorded.</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="Vendor suborders">
          {order.suborders.length === 0 ? (
            <p className="text-sm text-slate-500">No vendor suborders recorded.</p>
          ) : (
            <div className="grid gap-3">
              {order.suborders.map((suborder) => (
                <article key={suborder.id} className="rounded-lg border border-slate-200 p-4">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <p className="font-semibold">{suborder.suborderNumber}</p>
                      <p className="mt-1 text-sm text-slate-500">
                        {suborder.vendor.displayName} · {suborder.store.name}
                      </p>
                    </div>
                    <span className="text-sm font-medium">{statusLabel(suborder.status)}</span>
                  </div>
                  <p className="mt-3 text-sm">
                    Subtotal: <strong>{formatKobo(suborder.subtotalKobo)}</strong>
                  </p>
                </article>
              ))}
            </div>
          )}
        </Section>

        <Section title="Payment history">
          {order.paymentHistory.length === 0 ? (
            <p className="text-sm text-slate-500">No payment attempts recorded.</p>
          ) : (
            <div className="grid gap-3">
              {order.paymentHistory.map((payment) => (
                <article key={payment.id} className="rounded-lg border border-slate-200 p-4 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong>{payment.provider} · {statusLabel(payment.status)}</strong>
                    <span>{formatKobo(payment.amountKobo)}</span>
                  </div>
                  <dl className="mt-3 grid gap-2 break-all sm:grid-cols-2">
                    <Detail label="Provider reference" value={payment.providerReference} />
                    <Detail label="Internal reference" value={payment.internalReference} />
                    <Detail label="Transaction ID" value={payment.providerTransactionId} />
                    <Detail label="Initiated" value={dateLabel(payment.initiatedAt)} />
                    <Detail label="Verified" value={dateLabel(payment.verifiedAt)} />
                  </dl>
                  {payment.events.length > 0 && (
                    <ul className="mt-3 grid gap-2 border-t border-slate-100 pt-3">
                      {payment.events.map((event) => (
                        <li key={event.id} className="text-xs text-slate-600">
                          {statusLabel(event.eventType || event.status)} · {dateLabel(event.receivedAt)}
                          {event.errorCode ? ` · ${event.errorCode}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              ))}
            </div>
          )}
          {order.paymentDiscrepancies.length > 0 && (
            <div className="mt-4 border-t border-slate-200 pt-4">
              <h3 className="font-semibold">Payment discrepancies</h3>
              {order.paymentDiscrepancies.map((discrepancy) => (
                <p key={discrepancy.id} className="mt-2 text-sm text-amber-800">
                  {discrepancy.reasonCode} · {statusLabel(discrepancy.status)} · {dateLabel(discrepancy.detectedAt)}
                </p>
              ))}
            </div>
          )}
        </Section>

        <Section title="Refund history">
          {order.refundHistory.length === 0 ? (
            <p className="text-sm text-slate-500">No refunds recorded.</p>
          ) : (
            <div className="grid gap-3">
              {order.refundHistory.map((refund) => (
                <article key={refund.id} className="rounded-lg border border-slate-200 p-4 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong>{refund.refundNumber} · {statusLabel(refund.status)}</strong>
                    <span>{formatKobo(refund.amountKobo)}</span>
                  </div>
                  <p className="mt-2 text-slate-600">{refund.reasonCode} · {refund.reason}</p>
                  <p className="mt-2 break-all text-xs text-slate-500">
                    Payment reference: {refund.paymentAttempt.providerReference}
                    {refund.providerReference ? ` · Refund reference: ${refund.providerReference}` : ""}
                  </p>
                  <ul className="mt-3 grid gap-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
                    {refund.events.map((event) => (
                      <li key={event.id}>
                        {statusLabel(event.eventType)} · {statusLabel(event.toStatus)} · {dateLabel(event.occurredAt)}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </Section>

        <Section title="Shipments and delivery">
          {order.suborders.every((suborder) => !suborder.shipment) ? (
            <p className="text-sm text-slate-500">No shipment records created.</p>
          ) : (
            <div className="grid gap-3">
              {order.suborders.filter((suborder) => suborder.shipment).map((suborder) => {
                const shipment = suborder.shipment!;
                return (
                  <article key={shipment.id} className="rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-wrap justify-between gap-2">
                      <div>
                        <p className="font-semibold">{shipment.shipmentNumber}</p>
                        <p className="text-sm text-slate-500">
                          {suborder.store.name} · {suborder.suborderNumber}
                        </p>
                      </div>
                      <span className="text-sm font-medium">{statusLabel(shipment.status)}</span>
                    </div>
                    <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                      <Detail label="Pickup" value={statusLabel(shipment.pickupStatus)} />
                      <Detail label="Delivery" value={statusLabel(shipment.deliveryStatus)} />
                      <Detail label="Provider" value={shipment.logisticsProviderName} />
                      <Detail label="Tracking reference" value={shipment.trackingReference} />
                      <Detail label="Pickup scheduled" value={dateLabel(shipment.pickupScheduledAt)} />
                      <Detail label="Delivered" value={dateLabel(shipment.deliveredAt)} />
                      <Detail label="Delivery failure" value={shipment.deliveryFailureReason} />
                      <Detail label="Exception" value={shipment.exceptionNote} />
                    </dl>
                    {shipment.events.length > 0 && (
                      <ol className="mt-4 grid gap-3 border-l-2 border-slate-200 pl-4">
                        {shipment.events.map((event) => (
                          <li key={event.id} className="text-sm">
                            <p className="font-medium">{statusLabel(event.eventType)}</p>
                            <p className="text-xs text-slate-500">{dateLabel(event.occurredAt)}</p>
                            {event.notes && <p className="mt-1 text-xs text-slate-600">{event.notes}</p>}
                          </li>
                        ))}
                      </ol>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </Section>

        <Section title="Order activity timeline">
          {order.activity.length === 0 ? (
            <p className="text-sm text-slate-500">No audit activity recorded.</p>
          ) : (
            <ol className="grid gap-4 border-l-2 border-slate-200 pl-4">
              {order.activity.map((event) => (
                <li key={event.id}>
                  <p className="font-semibold">{statusLabel(event.action)}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {dateLabel(event.occurredAt)} · {event.actorEmail || "System"} · {statusLabel(event.outcome)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {event.targetType}{event.targetId ? ` · ${event.targetId}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>
    </section>
  );
}

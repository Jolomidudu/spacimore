"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  getAuthenticatedUser,
  getLogisticsShipment,
  hasPermission,
  refreshAccessToken,
  updateLogisticsShipment,
  type LogisticsShipmentDetail,
} from "@/lib/auth-client";

type ShipmentAction =
  | "schedule-pickup"
  | "confirm-pickup"
  | "fail-pickup"
  | "assign"
  | "reassign"
  | "dispatch"
  | "out-for-delivery"
  | "complete-delivery"
  | "fail-delivery"
  | "exception";

type ActionForm = {
  pickupScheduledAt: string;
  notes: string;
  reason: string;
  reattemptAt: string;
  recipientName: string;
  deliveryConfirmationReference: string;
  trackingReference: string;
  assignedToUserId: string;
  logisticsProviderName: string;
  exceptionNote: string;
};

const emptyActionForm: ActionForm = {
  pickupScheduledAt: "",
  notes: "",
  reason: "",
  reattemptAt: "",
  recipientName: "",
  deliveryConfirmationReference: "",
  trackingReference: "",
  assignedToUserId: "",
  logisticsProviderName: "",
  exceptionNote: "",
};

function label(value: string) {
  return value.replaceAll("_", " ");
}

function dateLabel(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString() : "—";
}

function Detail({ label: title, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{title}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-sm font-medium">{value || "—"}</dd>
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  variant = "plain",
}: {
  children: string;
  onClick: () => void;
  variant?: "plain" | "danger" | "success";
}) {
  const styles = {
    plain: "border-slate-300 text-slate-800",
    danger: "border-red-300 text-red-700",
    success: "border-emerald-700 bg-emerald-700 text-white",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg border px-3 py-2 text-sm font-medium ${styles[variant]}`}
    >
      {children}
    </button>
  );
}

export default function LogisticsShipmentDetailPage() {
  const params = useParams<{ shipmentId: string }>();
  const shipmentId = params.shipmentId;
  const [shipment, setShipment] = useState<LogisticsShipmentDetail | null>(null);
  const [loadedId, setLoadedId] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [action, setAction] = useState<ShipmentAction | null>(null);
  const [form, setForm] = useState<ActionForm>(emptyActionForm);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        await refreshAccessToken();
        const user = await getAuthenticatedUser();
        if (!hasPermission(user, "LOGISTICS_VIEW")) {
          throw new Error("You do not have permission to view this shipment.");
        }
        const details = await getLogisticsShipment(shipmentId);
        if (active) {
          setShipment(details);
          setCanManage(hasPermission(user, "LOGISTICS_MANAGE"));
          setError("");
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load shipment.");
          setShipment(null);
        }
      } finally {
        if (active) {
          setLoadedId(shipmentId);
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [shipmentId]);

  function openAction(nextAction: ShipmentAction) {
    setForm(emptyActionForm);
    setAction(nextAction);
    setError("");
    setMessage("");
  }

  function updateField<K extends keyof ActionForm>(key: K, value: ActionForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function actionBody(): Record<string, unknown> {
    const notes = form.notes.trim() || undefined;
    switch (action) {
      case "schedule-pickup": {
        const scheduledAt = new Date(form.pickupScheduledAt);
        if (!form.pickupScheduledAt || Number.isNaN(scheduledAt.getTime())) {
          throw new Error("Choose a valid pickup date and time.");
        }
        return { pickupScheduledAt: scheduledAt.toISOString(), notes };
      }
      case "confirm-pickup":
        return { notes };
      case "fail-pickup":
      case "fail-delivery":
        if (!form.reason.trim()) throw new Error("A failure reason is required.");
        return {
          reason: form.reason.trim(),
          notes,
          ...(action === "fail-delivery" && form.reattemptAt
            ? { reattemptAt: new Date(form.reattemptAt).toISOString() }
            : {}),
        };
      case "dispatch":
      case "out-for-delivery":
        return {
          notes,
          trackingReference: form.trackingReference.trim() || undefined,
        };
      case "complete-delivery":
        return {
          recipientName: form.recipientName.trim() || undefined,
          deliveryConfirmationReference:
            form.deliveryConfirmationReference.trim() || undefined,
          notes,
        };
      case "exception":
        if (!form.exceptionNote.trim()) throw new Error("Exception details are required.");
        return {
          note: form.exceptionNote.trim(),
          trackingReference: form.trackingReference.trim() || undefined,
        };
      case "assign":
      case "reassign": {
        const assignedToUserId = form.assignedToUserId.trim();
        const logisticsProviderName = form.logisticsProviderName.trim();
        if (!assignedToUserId && !logisticsProviderName) {
          throw new Error("Enter an authorized staff user ID or a provider name.");
        }
        return {
          ...(assignedToUserId ? { assignedToUserId } : {}),
          ...(logisticsProviderName ? { logisticsProviderName } : {}),
          trackingReference: form.trackingReference.trim() || undefined,
          reason: notes,
        };
      }
      default:
        throw new Error("Choose a shipment action.");
    }
  }

  async function submitAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!shipment || !action || !canManage) return;
    setError("");
    setMessage("");
    let body: Record<string, unknown>;
    try {
      body = actionBody();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Check the action details.");
      return;
    }
    const actionLabel = label(action);
    if (!window.confirm(`Confirm ${actionLabel} for ${shipment.shipmentNumber}?`)) return;
    setActing(true);
    try {
      const updated = await updateLogisticsShipment(shipment.id, action, body);
      setShipment(updated);
      setMessage(`${actionLabel} recorded successfully.`);
      setAction(null);
      setForm(emptyActionForm);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The shipment action failed.");
    } finally {
      setActing(false);
    }
  }

  if (loading || loadedId !== shipmentId) {
    return <p role="status" className="p-4 text-sm text-slate-500">Loading shipment...</p>;
  }

  if (error && !shipment) {
    return (
      <section>
        <Link href="/admin/logistics/shipments" className="text-sm font-semibold text-indigo-700 hover:underline">
          ← Back to shipments
        </Link>
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p>
      </section>
    );
  }
  if (!shipment) return null;

  const delivery = shipment.deliveryInformation;
  const canSchedule = ["AWAITING_PICKUP", "PICKUP_SCHEDULED", "DELIVERY_FAILED"].includes(shipment.status);
  const pickupScheduled = shipment.pickupStatus === "SCHEDULED";
  const canDispatch = shipment.status === "PICKED_UP" && shipment.pickupStatus === "CONFIRMED";
  const canFailDelivery = ["IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(shipment.status);
  const canAssign = shipment.status !== "DELIVERED";
  const nextAction = shipment.status === "AWAITING_PICKUP"
    ? "Schedule a pickup when the shipment is ready."
    : shipment.status === "PICKUP_SCHEDULED"
      ? "Confirm collection or record a pickup failure."
      : shipment.status === "PICKED_UP"
        ? "Dispatch the collected shipment."
        : shipment.status === "IN_TRANSIT"
          ? "Mark out for delivery or record a delivery failure."
          : shipment.status === "OUT_FOR_DELIVERY"
            ? "Record delivery success or failure."
            : shipment.status === "DELIVERY_FAILED"
              ? "No automatic reattempt policy is implemented."
              : shipment.status === "DELIVERED"
                ? "Delivery is complete."
                : "Review the shipment state and event history.";

  return (
    <section>
      <Link href="/admin/logistics/shipments" className="text-sm font-semibold text-indigo-700 hover:underline">
        ← Back to shipments
      </Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">{shipment.shipmentNumber}</h1>
          <p className="mt-1 text-sm text-slate-500">
            Order {shipment.suborder.parentOrder.orderNumber} · Vendor suborder {shipment.suborder.suborderNumber}
          </p>
        </div>
        <span className="rounded-full bg-slate-200 px-3 py-1 text-sm font-semibold">{label(shipment.status)}</span>
      </div>

      {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p>}
      {message && <p role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-800">{message}</p>}

      <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid content-start gap-4">
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold">Shipment and fulfilment</h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <Detail label="Shipment status" value={label(shipment.status)} />
              <Detail label="Pickup status" value={label(shipment.pickupStatus)} />
              <Detail label="Delivery status" value={label(shipment.deliveryStatus)} />
              <Detail label="Next action" value={nextAction} />
              <Detail label="Parent order" value={shipment.suborder.parentOrder.orderNumber} />
              <Detail label="Vendor suborder" value={shipment.suborder.suborderNumber} />
              <Detail label="Vendor" value={shipment.suborder.vendor?.displayName ?? null} />
              <Detail label="Store" value={shipment.suborder.store.name} />
              <Detail label="Tracking reference" value={shipment.trackingReference} />
              <Detail label="Logistics provider" value={shipment.logisticsProviderName} />
              <Detail label="Pickup scheduled" value={dateLabel(shipment.pickupScheduledAt)} />
              <Detail label="Pickup confirmed" value={dateLabel(shipment.pickupConfirmedAt)} />
              <Detail label="Delivered" value={dateLabel(shipment.deliveredAt)} />
              <Detail label="Delivery failure reason" value={shipment.deliveryFailureReason} />
              <Detail label="Exception" value={shipment.exceptionNote} />
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold">Delivery information</h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <Detail label="Recipient" value={delivery.recipientName} />
              <Detail label="Recipient phone" value={delivery.recipientPhone} />
              <Detail
                label="Delivery address"
                value={[
                  delivery.streetAddress,
                  delivery.buildingDetails,
                  delivery.neighborhood,
                  delivery.city,
                  delivery.lga,
                  delivery.state,
                ].filter(Boolean).join(", ")}
              />
              <Detail label="Landmark" value={delivery.landmark} />
              <Detail label="Delivery instructions" value={delivery.deliveryInstructions} />
              <Detail label="Delivery recipient recorded" value={shipment.recipientName} />
              <Detail label="Confirmation reference" value={shipment.deliveryConfirmationReference} />
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold">Shipment event history</h2>
            {shipment.events.length ? (
              <ol className="mt-4 grid gap-4 border-l-2 border-slate-200 pl-4">
                {shipment.events.map((event) => (
                  <li key={event.id} className="relative text-sm">
                    <span className="absolute -left-[1.32rem] top-1 h-2 w-2 rounded-full bg-indigo-600" />
                    <p className="font-semibold">{label(event.eventType)}</p>
                    <p className="mt-1 text-xs text-slate-500">{dateLabel(event.occurredAt)}</p>
                    {event.notes && <p className="mt-2 whitespace-pre-wrap text-slate-700">{event.notes}</p>}
                    {event.trackingReference && <p className="mt-1 text-xs text-slate-500">Tracking: {event.trackingReference}</p>}
                    {event.reattemptAt && (
                      <p className="mt-1 text-xs text-amber-800">
                        Reattempt information recorded: {dateLabel(event.reattemptAt)}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-3 text-sm text-slate-500">No shipment events have been recorded.</p>
            )}
          </section>
        </div>

        <aside className="h-fit rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">Operations actions</h2>
          {!canManage ? (
            <p className="mt-2 text-sm text-slate-600">Read-only access. LOGISTICS_MANAGE permission is required to change shipment state.</p>
          ) : (
            <>
              <div className="mt-4 flex flex-wrap gap-2">
                {canSchedule && (
                  <ActionButton onClick={() => openAction("schedule-pickup")}>
                    {pickupScheduled ? "Reschedule pickup" : "Schedule pickup"}
                  </ActionButton>
                )}
                {pickupScheduled && <>
                  <ActionButton onClick={() => openAction("confirm-pickup")}>Record collection</ActionButton>
                  <ActionButton variant="danger" onClick={() => openAction("fail-pickup")}>Fail pickup</ActionButton>
                </>}
                {canDispatch && <ActionButton onClick={() => openAction("dispatch")}>Record dispatch</ActionButton>}
                {shipment.status === "IN_TRANSIT" && (
                  <ActionButton onClick={() => openAction("out-for-delivery")}>Mark out for delivery</ActionButton>
                )}
                {shipment.status === "OUT_FOR_DELIVERY" && (
                  <ActionButton variant="success" onClick={() => openAction("complete-delivery")}>Record successful delivery</ActionButton>
                )}
                {canFailDelivery && (
                  <ActionButton variant="danger" onClick={() => openAction("fail-delivery")}>Record failed delivery</ActionButton>
                )}
                {canAssign && (
                  <ActionButton onClick={() => openAction(shipment.assignedTo || shipment.logisticsProviderName ? "reassign" : "assign")}>
                    {shipment.assignedTo || shipment.logisticsProviderName ? "Reassign" : "Assign"}
                  </ActionButton>
                )}
                <ActionButton onClick={() => openAction("exception")}>Report exception</ActionButton>
              </div>
              <p className="mt-4 text-xs text-slate-500">
                No courier integration or automatic delivery/reattempt assignment is available.
              </p>

              {action && (
                <form onSubmit={submitAction} className="mt-5 grid gap-3 border-t border-slate-200 pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold">{label(action)}</h3>
                    <button type="button" onClick={() => setAction(null)} className="text-xs text-slate-500 hover:underline">
                      Cancel
                    </button>
                  </div>

                  {action === "schedule-pickup" && (
                    <label className="text-xs font-medium text-slate-600">
                      Pickup date and time
                      <input required type="datetime-local" value={form.pickupScheduledAt} onChange={(event) => updateField("pickupScheduledAt", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </label>
                  )}
                  {(action === "fail-pickup" || action === "fail-delivery") && (
                    <label className="text-xs font-medium text-slate-600">
                      Failure reason
                      <input required maxLength={128} value={form.reason} onChange={(event) => updateField("reason", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </label>
                  )}
                  {action === "fail-delivery" && (
                    <label className="text-xs font-medium text-slate-600">
                      Reattempt date/time (optional)
                      <input type="datetime-local" value={form.reattemptAt} onChange={(event) => updateField("reattemptAt", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                      <span className="mt-1 block font-normal">Recorded as information only; this does not schedule another attempt.</span>
                    </label>
                  )}
                  {action === "complete-delivery" && <>
                    <label className="text-xs font-medium text-slate-600">
                      Recipient name (optional)
                      <input maxLength={150} value={form.recipientName} onChange={(event) => updateField("recipientName", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </label>
                    <label className="text-xs font-medium text-slate-600">
                      Confirmation reference (optional)
                      <input maxLength={128} value={form.deliveryConfirmationReference} onChange={(event) => updateField("deliveryConfirmationReference", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </label>
                  </>}
                  {(action === "dispatch" || action === "out-for-delivery" || action === "exception") && (
                    <label className="text-xs font-medium text-slate-600">
                      Tracking reference (optional)
                      <input maxLength={128} value={form.trackingReference} onChange={(event) => updateField("trackingReference", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </label>
                  )}
                  {action === "exception" && (
                    <label className="text-xs font-medium text-slate-600">
                      Exception details
                      <textarea required maxLength={2000} value={form.exceptionNote} onChange={(event) => updateField("exceptionNote", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" rows={3} />
                    </label>
                  )}
                  {(action === "assign" || action === "reassign") && <>
                    <label className="text-xs font-medium text-slate-600">
                      Authorized staff user ID (optional)
                      <input value={form.assignedToUserId} onChange={(event) => updateField("assignedToUserId", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </label>
                    <label className="text-xs font-medium text-slate-600">
                      Manual provider name (optional)
                      <input maxLength={160} value={form.logisticsProviderName} onChange={(event) => updateField("logisticsProviderName", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </label>
                    <label className="text-xs font-medium text-slate-600">
                      Tracking reference (optional)
                      <input maxLength={128} value={form.trackingReference} onChange={(event) => updateField("trackingReference", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </label>
                  </>}
                  {(action === "schedule-pickup" || action === "confirm-pickup" || action === "fail-pickup" || action === "dispatch" || action === "out-for-delivery" || action === "complete-delivery" || action === "fail-delivery" || action === "assign" || action === "reassign") && (
                    <label className="text-xs font-medium text-slate-600">
                      Notes (optional)
                      <textarea maxLength={2000} value={form.notes} onChange={(event) => updateField("notes", event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" rows={3} />
                    </label>
                  )}
                  <button
                    type="submit"
                    disabled={acting}
                    className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {acting ? "Recording..." : "Confirm action"}
                  </button>
                </form>
              )}
            </>
          )}
        </aside>
      </div>
    </section>
  );
}

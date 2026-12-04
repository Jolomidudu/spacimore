"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  getAuthenticatedUser,
  hasPermission,
  listLogisticsShipments,
  refreshAccessToken,
} from "@/lib/auth-client";

const cards = [
  {
    label: "Awaiting scheduling",
    metric: "awaitingScheduling",
    query: "pickupStatus=NOT_SCHEDULED",
  },
  {
    label: "Scheduled pickups",
    metric: "scheduledPickups",
    query: "pickupDue=UPCOMING",
  },
  {
    label: "Pickups awaiting collection",
    metric: "pickupsAwaitingCollection",
    query: "pickupDue=OVERDUE",
    hint: "Scheduled pickup time has passed",
  },
  { label: "In transit", metric: "inTransit", query: "status=IN_TRANSIT" },
  {
    label: "Out for delivery",
    metric: "outForDelivery",
    query: "status=OUT_FOR_DELIVERY",
  },
  { label: "Delivered", metric: "delivered", query: "status=DELIVERED" },
  {
    label: "Failed or exceptional",
    metric: "exceptions",
    query: "exceptionOnly=true",
  },
] as const;

export default function OperationsOverviewPage() {
  const [metrics, setMetrics] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        await refreshAccessToken();
        const user = await getAuthenticatedUser();
        if (!hasPermission(user, "LOGISTICS_VIEW")) {
          throw new Error("You do not have permission to view logistics operations.");
        }
        const result = await listLogisticsShipments({ page: 1, pageSize: 1 });
        if (active) setMetrics(result.metrics);
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load operations.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Operations overview</h1>
          <p className="mt-1 text-sm text-slate-500">
            Current shipment workload from the logistics service.
          </p>
        </div>
        <Link
          href="/admin/logistics/shipments"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          View shipments
        </Link>
      </div>

      {error && (
        <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status" className="mt-6 text-sm text-slate-500">Loading operational metrics...</p>
      ) : metrics ? (
        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {cards.map((card) => (
            <Link
              key={card.metric}
              href={`/admin/logistics/shipments?${card.query}`}
              className="rounded-xl border border-slate-200 bg-white p-5 transition hover:border-indigo-400 hover:shadow-sm"
            >
              <p className="text-sm text-slate-500">{card.label}</p>
              <p className="mt-2 text-3xl font-semibold">{metrics[card.metric] ?? 0}</p>
              {"hint" in card && (
                <p className="mt-1 text-xs text-slate-500">{card.hint}</p>
              )}
            </Link>
          ))}
        </div>
      ) : !error ? (
        <p className="mt-6 rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          No operational metrics are available.
        </p>
      ) : null}
    </section>
  );
}

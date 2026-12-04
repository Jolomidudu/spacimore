"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  getAuthenticatedUser,
  hasPermission,
  listLogisticsShipments,
  refreshAccessToken,
  type LogisticsShipment,
  type LogisticsShipmentListResult,
} from "@/lib/auth-client";

type Filters = {
  search: string;
  status: string;
  pickupStatus: string;
  deliveryStatus: string;
  storeId: string;
  vendorId: string;
  from: string;
  to: string;
  pickupDue: string;
  exceptionOnly: string;
};

const emptyFilters: Filters = {
  search: "",
  status: "",
  pickupStatus: "",
  deliveryStatus: "",
  storeId: "",
  vendorId: "",
  from: "",
  to: "",
  pickupDue: "",
  exceptionOnly: "",
};

const shipmentStatuses = [
  "AWAITING_PICKUP",
  "PICKUP_SCHEDULED",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "DELIVERY_FAILED",
  "RETURN_PENDING",
  "RETURNED",
];

function label(value: string) {
  return value.replaceAll("_", " ");
}

function dateLabel(value: string | null) {
  return value ? new Date(value).toLocaleString() : "—";
}

function dateBoundary(value: string, endOfDay = false) {
  if (!value) return undefined;
  return `${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`;
}

function queryFilters(filters: Filters) {
  return {
    search: filters.search.trim() || undefined,
    status: filters.status || undefined,
    pickupStatus: filters.pickupStatus || undefined,
    deliveryStatus: filters.deliveryStatus || undefined,
    storeId: filters.storeId.trim() || undefined,
    vendorId: filters.vendorId.trim() || undefined,
    from: dateBoundary(filters.from),
    to: dateBoundary(filters.to, true),
    pickupDue: filters.pickupDue || undefined,
    exceptionOnly: filters.exceptionOnly || undefined,
  };
}

function shipmentFromQuery(filters: Filters, page: number) {
  return listLogisticsShipments({
    ...queryFilters(filters),
    page,
    pageSize: 20,
  });
}

function initialFiltersFromLocation(): Filters {
  const params = new URLSearchParams(window.location.search);
  return {
    search: params.get("search") ?? "",
    status: params.get("status") ?? "",
    pickupStatus: params.get("pickupStatus") ?? "",
    deliveryStatus: params.get("deliveryStatus") ?? "",
    storeId: params.get("storeId") ?? "",
    vendorId: params.get("vendorId") ?? "",
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
    pickupDue: params.get("pickupDue") ?? "",
    exceptionOnly: params.get("exceptionOnly") ?? "",
  };
}

export default function LogisticsShipmentsPage() {
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [result, setResult] = useState<LogisticsShipmentListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function loadInitial() {
      try {
        await refreshAccessToken();
        const user = await getAuthenticatedUser();
        if (!hasPermission(user, "LOGISTICS_VIEW")) {
          throw new Error("You do not have permission to view shipments.");
        }
        const initialFilters = initialFiltersFromLocation();
        if (active) setFilters(initialFilters);
        const data = await shipmentFromQuery(initialFilters, 1);
        if (active) setResult(data);
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load shipments.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadInitial();
    return () => {
      active = false;
    };
  }, []);

  async function loadPage(page: number, selectedFilters = filters) {
    setLoading(true);
    setError("");
    try {
      setResult(await shipmentFromQuery(selectedFilters, page));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load shipments.");
    } finally {
      setLoading(false);
    }
  }

  function updateFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void loadPage(1);
  }

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Shipment queue</h1>
          <p className="mt-1 text-sm text-slate-500">
            Search shipments and narrow the queue using supported logistics fields.
          </p>
        </div>
        <Link href="/admin/operations" className="text-sm font-semibold text-indigo-700 hover:underline">
          Operations overview
        </Link>
      </div>

      <form onSubmit={applyFilters} className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">Shipment, order, vendor or customer</span>
            <input
              value={filters.search}
              onChange={(event) => updateFilter("search", event.target.value)}
              placeholder="Shipment number, order number, vendor name, customer email or ID"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Shipment status</span>
            <select value={filters.status} onChange={(event) => updateFilter("status", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="">All statuses</option>
              {shipmentStatuses.map((status) => <option key={status} value={status}>{label(status)}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Pickup status</span>
            <select value={filters.pickupStatus} onChange={(event) => updateFilter("pickupStatus", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="">All pickup states</option>
              {["NOT_SCHEDULED", "SCHEDULED", "CONFIRMED", "FAILED"].map((status) => <option key={status} value={status}>{label(status)}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Delivery status</span>
            <select value={filters.deliveryStatus} onChange={(event) => updateFilter("deliveryStatus", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="">All delivery states</option>
              {["PENDING", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED", "EXCEPTION"].map((status) => <option key={status} value={status}>{label(status)}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Store ID</span>
            <input value={filters.storeId} onChange={(event) => updateFilter("storeId", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Vendor ID</span>
            <input value={filters.vendorId} onChange={(event) => updateFilter("vendorId", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Created from</span>
            <input type="date" value={filters.from} onChange={(event) => updateFilter("from", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Created to</span>
            <input type="date" value={filters.to} onChange={(event) => updateFilter("to", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Pickup timing</span>
            <select value={filters.pickupDue} onChange={(event) => updateFilter("pickupDue", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="">Any scheduled time</option>
              <option value="UPCOMING">Upcoming scheduled pickups</option>
              <option value="OVERDUE">Awaiting collection (overdue)</option>
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Attention</span>
            <select value={filters.exceptionOnly} onChange={(event) => updateFilter("exceptionOnly", event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="">All shipments</option>
              <option value="true">Failed or exceptional</option>
            </select>
          </label>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
            Apply filters
          </button>
          <button
            type="button"
            onClick={() => {
              setFilters(emptyFilters);
              void loadPage(1, emptyFilters);
            }}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold"
          >
            Clear filters
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
          {error}
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">
          {result ? `${result.pagination.total} shipments` : "Shipments"}
        </h2>
        {result && result.pagination.totalPages > 0 && (
          <div className="flex items-center gap-2 text-sm">
            <button
              type="button"
              disabled={loading || result.pagination.page <= 1}
              onClick={() => void loadPage(result.pagination.page - 1)}
              className="rounded border px-3 py-2 disabled:opacity-40"
            >
              Previous
            </button>
            <span>Page {result.pagination.page} of {result.pagination.totalPages}</span>
            <button
              type="button"
              disabled={loading || result.pagination.page >= result.pagination.totalPages}
              onClick={() => void loadPage(result.pagination.page + 1)}
              className="rounded border px-3 py-2 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <p role="status" className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading shipments...
        </p>
      ) : result?.items.length ? (
        <div className="mt-3 grid gap-3">
          {result.items.map((shipment: LogisticsShipment) => (
            <Link
              key={shipment.id}
              href={`/admin/logistics/shipments/${encodeURIComponent(shipment.id)}`}
              className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-indigo-400 hover:shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{shipment.shipmentNumber}</p>
                  <p className="mt-1 text-sm text-slate-600">
                    Order {shipment.suborder.parentOrder.orderNumber} · {shipment.suborder.suborderNumber}
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">
                  {label(shipment.status)}
                </span>
              </div>
              <div className="mt-3 grid gap-2 text-sm text-slate-600 sm:grid-cols-2 xl:grid-cols-4">
                <p>Vendor: {shipment.suborder.vendor?.displayName ?? "—"}</p>
                <p>Store: {shipment.suborder.store.name}</p>
                <p>Pickup: {label(shipment.pickupStatus)}</p>
                <p>Scheduled: {dateLabel(shipment.pickupScheduledAt)}</p>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <p className="mt-3 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No shipments match these filters.
        </p>
      )}
    </section>
  );
}

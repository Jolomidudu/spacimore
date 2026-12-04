"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  listVendorOrders,
  listVendorStores,
  type VendorOrderListItem,
  type VendorOrderListResult,
  type VendorStore,
} from "@/lib/auth-client";
import { formatKobo, formatStatus } from "./order-format";

const STATUSES = [
  ["PENDING_PAYMENT", "Awaiting payment"],
  ["CONFIRMED", "Paid / awaiting processing"],
  ["PROCESSING", "Processing"],
  ["FULFILLED", "Ready for dispatch"],
  ["CANCELLED", "Cancelled"],
] as const;

export default function VendorOrdersPage() {
  const [stores, setStores] = useState<VendorStore[]>([]);
  const [storeId, setStoreId] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<VendorOrderListItem[]>([]);
  const [metrics, setMetrics] = useState<VendorOrderListResult["metrics"]>({
    totalOrders: 0,
    awaitingProcessing: 0,
    processing: 0,
    readyForDispatch: 0,
  });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load(
    selectedStoreId: string,
    selectedPage = 1,
    selectedStatus = status,
    selectedSearch = search,
  ) {
    if (!selectedStoreId) return;
    setLoading(true);
    setError("");
    try {
      const result = await listVendorOrders(selectedStoreId, {
        page: selectedPage,
        pageSize: 20,
        status: selectedStatus,
        search: selectedSearch.trim(),
      });
      setItems(result.items);
      setMetrics(result.metrics);
      setPage(result.pagination.page);
      setTotalPages(result.pagination.totalPages);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load orders.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void listVendorStores()
      .then(async (result) => {
        if (!active) return;
        const eligibleStores = result.filter((store) => store.status === "ACTIVE");
        setStores(eligibleStores);
        const firstStoreId = eligibleStores[0]?.id;
        if (firstStoreId) {
          setStoreId(firstStoreId);
          const orders = await listVendorOrders(firstStoreId, { page: 1, pageSize: 20 });
          if (!active) return;
          setItems(orders.items);
          setMetrics(orders.metrics);
          setPage(orders.pagination.page);
          setTotalPages(orders.pagination.totalPages);
        }
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Unable to load stores.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section>
      <h1 className="text-3xl font-semibold">Vendor orders</h1>
      <p className="mt-2 text-slate-600">
        Review and fulfil orders for stores you are authorized to manage.
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Awaiting processing", metrics.awaitingProcessing],
          ["Processing", metrics.processing],
          ["Ready for dispatch", metrics.readyForDispatch],
          ["Total orders", metrics.totalOrders],
        ].map(([label, value]) => (
          <article key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-2 text-2xl font-semibold">{value}</p>
          </article>
        ))}
      </div>

      <form
        className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,1fr)_minmax(12rem,1fr)_minmax(16rem,2fr)_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(1);
          void load(storeId, 1, status, search);
        }}
      >
        <label className="grid gap-1 text-sm font-medium text-slate-700">
          Store
          <select
            aria-label="Store"
            value={storeId}
            onChange={(event) => {
              const nextStoreId = event.target.value;
              setStoreId(nextStoreId);
              setPage(1);
              void load(nextStoreId, 1, status, search);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
            disabled={stores.length === 0}
          >
            {stores.map((store) => (
              <option key={store.id} value={store.id}>{store.name}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium text-slate-700">
          Status
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2"
          >
            <option value="">All statuses</option>
            {STATUSES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium text-slate-700">
          Order reference
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search parent or vendor order"
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <button
          type="submit"
          disabled={!storeId || loading}
          className="self-end rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          Apply filters
        </button>
      </form>

      {loading && <p role="status" className="mt-6">Loading orders...</p>}
      {error && (
        <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
          {error}
        </p>
      )}
      {!loading && !error && stores.length === 0 && (
        <p className="mt-6 rounded-lg border border-slate-200 bg-white p-6 text-slate-600">
          No active stores are available for fulfilment.
        </p>
      )}
      {!loading && !error && stores.length > 0 && items.length === 0 && (
        <p className="mt-6 rounded-lg border border-slate-200 bg-white p-6 text-slate-600">
          No vendor orders match these filters.
        </p>
      )}

      <div className="mt-6 grid gap-3">
        {items.map((item) => (
          <Link
            key={item.id}
            href={`/vendor/orders/${encodeURIComponent(item.id)}`}
            className="rounded-xl border border-slate-200 bg-white p-5 hover:border-indigo-300 focus-visible:outline-2 focus-visible:outline-indigo-700"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-semibold">{item.suborderNumber}</p>
                <p className="mt-1 text-sm text-slate-500">
                  Vendor suborder · Parent order {item.parentOrderNumber}
                </p>
              </div>
              <p className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">
                {formatStatus(item.status)}
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
              <span>{item.quantity} items</span>
              <span>{formatKobo(item.subtotalKobo, item.currency)}</span>
              <span>Payment: {formatStatus(item.paymentStatus)}</span>
              <span>{new Date(item.createdAt).toLocaleDateString()}</span>
              {item.logistics && (
                <span>Shipment: {formatStatus(item.logistics.status)}</span>
              )}
            </div>
          </Link>
        ))}
      </div>

      {totalPages > 1 && (
        <nav aria-label="Order pages" className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => void load(storeId, page - 1)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 disabled:opacity-50"
          >
            Previous
          </button>
          <span aria-live="polite" className="text-sm text-slate-600">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => void load(storeId, page + 1)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 disabled:opacity-50"
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}

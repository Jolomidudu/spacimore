"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { listAdminOrders, type AdminOrderListItem } from "@/lib/auth-client";
import { formatKobo } from "@/lib/marketplace-api";

const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "PROCESSING",
  "PARTIALLY_FULFILLED",
  "FULFILLED",
  "COMPLETED",
  "CANCELLED",
];
const PAYMENT_STATUSES = [
  "UNPAID",
  "PENDING",
  "PAID",
  "FAILED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
];
const FULFILMENT_STATUSES = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "PROCESSING",
  "FULFILLED",
  "CANCELLED",
];

interface OrderFilters {
  search: string;
  status: string;
  paymentStatus: string;
  fulfilmentStatus: string;
  from: string;
  to: string;
  customer: string;
  vendor: string;
  store: string;
  sortBy: string;
  sortOrder: string;
}

const EMPTY_FILTERS: OrderFilters = {
  search: "",
  status: "",
  paymentStatus: "",
  fulfilmentStatus: "",
  from: "",
  to: "",
  customer: "",
  vendor: "",
  store: "",
  sortBy: "createdAt",
  sortOrder: "desc",
};

function displayStatus(value: string) {
  return value.replaceAll("_", " ");
}

function displayDate(value: string) {
  return new Date(value).toLocaleString();
}

export default function AdminOrdersPage() {
  const [form, setForm] = useState<OrderFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<OrderFilters>(EMPTY_FILTERS);
  const [items, setItems] = useState<AdminOrderListItem[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void listAdminOrders({ ...filters, page, pageSize: 20 })
      .then((result) => {
        if (!active) return;
        setItems(result.items);
        setPagination(result.pagination);
      })
      .catch((cause) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Could not load orders.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, page]);

  function updateForm(key: keyof OrderFilters, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setPage(1);
    setFilters({ ...form });
  }

  function resetFilters() {
    setLoading(true);
    setError("");
    setForm(EMPTY_FILTERS);
    setPage(1);
    setFilters({ ...EMPTY_FILTERS });
  }

  function changePage(nextPage: number) {
    setLoading(true);
    setError("");
    setPage(nextPage);
  }

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Orders</h1>
          <p className="mt-1 text-sm text-slate-500">
            Read-only parent order, payment and fulfilment visibility
          </p>
        </div>
        <p className="text-sm text-slate-500">{pagination.total} orders</p>
      </div>

      <form
        onSubmit={applyFilters}
        className="mt-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <label className="grid gap-1 text-sm font-medium lg:col-span-2">
          Search order, customer email/ID or suborder
          <input
            value={form.search}
            onChange={(event) => updateForm("search", event.target.value)}
            maxLength={120}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Customer email
          <input
            type="email"
            value={form.customer}
            onChange={(event) => updateForm("customer", event.target.value)}
            maxLength={320}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Vendor name
          <input
            value={form.vendor}
            onChange={(event) => updateForm("vendor", event.target.value)}
            maxLength={120}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Store name or slug
          <input
            value={form.store}
            onChange={(event) => updateForm("store", event.target.value)}
            maxLength={120}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Order status
          <select
            value={form.status}
            onChange={(event) => updateForm("status", event.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          >
            <option value="">All statuses</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>{displayStatus(status)}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Payment status
          <select
            value={form.paymentStatus}
            onChange={(event) => updateForm("paymentStatus", event.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          >
            <option value="">All payment statuses</option>
            {PAYMENT_STATUSES.map((status) => (
              <option key={status} value={status}>{displayStatus(status)}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Vendor fulfilment
          <select
            value={form.fulfilmentStatus}
            onChange={(event) => updateForm("fulfilmentStatus", event.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          >
            <option value="">All fulfilment statuses</option>
            {FULFILMENT_STATUSES.map((status) => (
              <option key={status} value={status}>{displayStatus(status)}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Created from
          <input
            type="date"
            value={form.from}
            onChange={(event) => updateForm("from", event.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Created through
          <input
            type="date"
            value={form.to}
            onChange={(event) => updateForm("to", event.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Sort by
          <select
            value={form.sortBy}
            onChange={(event) => updateForm("sortBy", event.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          >
            <option value="createdAt">Creation date</option>
            <option value="totalPayableKobo">Order amount</option>
            <option value="orderNumber">Order number</option>
            <option value="status">Order status</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Sort direction
          <select
            value={form.sortOrder}
            onChange={(event) => updateForm("sortOrder", event.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 font-normal"
          >
            <option value="desc">Newest / highest first</option>
            <option value="asc">Oldest / lowest first</option>
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-4">
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Apply filters
          </button>
          <button
            type="button"
            onClick={resetFilters}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold"
          >
            Clear
          </button>
        </div>
      </form>

      {error && (
        <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setError("");
              setFilters({ ...filters });
            }}
            className="mt-2 text-sm font-semibold underline"
          >
            Try again
          </button>
        </div>
      )}

      <div className="mt-5">
        {loading ? (
          <p role="status" className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Loading orders...
          </p>
        ) : items.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No orders match these filters.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-100 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Vendor orders</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Order / fulfilment</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((order) => (
                  <tr key={order.id} className="align-top">
                    <td className="px-4 py-4 font-semibold">{order.orderNumber}</td>
                    <td className="px-4 py-4">{order.customer.email}</td>
                    <td className="px-4 py-4">{order.suborderCount}</td>
                    <td className="px-4 py-4 font-medium">{formatKobo(order.totalPayableKobo)}</td>
                    <td className="px-4 py-4">{displayStatus(order.paymentStatus)}</td>
                    <td className="px-4 py-4">
                      <p className="font-medium">{displayStatus(order.status)}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {order.fulfilmentStatuses.length
                          ? order.fulfilmentStatuses.map(displayStatus).join(", ")
                          : "No vendor orders"}
                      </p>
                    </td>
                    <td className="px-4 py-4">{displayDate(order.createdAt)}</td>
                    <td className="px-4 py-4">
                      <Link
                        href={`/admin/orders/${encodeURIComponent(order.id)}`}
                        className="font-semibold text-indigo-700 hover:underline"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-slate-500">
          Page {pagination.page} of {Math.max(pagination.totalPages, 1)}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={loading || page <= 1}
            onClick={() => changePage(Math.max(1, page - 1))}
            className="rounded-lg border border-slate-300 px-3 py-2 disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={loading || page >= pagination.totalPages}
            onClick={() => changePage(page + 1)}
            className="rounded-lg border border-slate-300 px-3 py-2 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { listAdminVendors } from "@/lib/auth-client";

export default function AdminVendorsPage() {
  const [status, setStatus] = useState("");
  const [vendors, setVendors] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    void listAdminVendors(status || undefined).then((result) => setVendors(result.items)).catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load vendors.")).finally(() => setLoading(false));
  }, [status]);
  return (
    <section>
      <h1 className="text-3xl font-semibold">Vendors</h1>
      <div className="mt-6 flex flex-wrap gap-2">
        {[["All", ""], ["Approved", "APPROVED"], ["Suspended", "SUSPENDED"], ["Rejected", "REJECTED"]].map(([label, value]) => (
          <button key={label} type="button" onClick={() => setStatus(value)} className={`rounded-full border px-3 py-1 text-sm ${status === value ? "border-indigo-700 bg-indigo-50 text-indigo-700" : "border-slate-300"}`}>{label}</button>
        ))}
      </div>
      {loading ? <p className="mt-6 text-slate-500">Loading vendors...</p> :
       error ? <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p> :
       vendors.length === 0 ? <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">No vendor profiles match this filter.</div> :
       <div className="mt-6 grid gap-3">{vendors.map((vendor) => (
        <article key={String(vendor.id)} className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><p className="font-semibold">{String(vendor.displayName)}</p><span className="rounded-full bg-slate-100 px-3 py-1 text-sm">{String(vendor.status).replaceAll("_", " ")}</span></div>
        </article>
       ))}</div>}
    </section>
  );
}

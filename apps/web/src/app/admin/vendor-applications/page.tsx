"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listAdminApplications } from "@/lib/auth-client";

export default function AdminVendorApplicationsPage() {
  const [status, setStatus] = useState("");
  const [applications, setApplications] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    void listAdminApplications(status || undefined)
      .then((result) => setApplications(result.items))
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load applications."))
      .finally(() => setLoading(false));
  }, [status]);

  return (
    <section>
      <h1 className="text-3xl font-semibold">Vendor applications</h1>
      <div className="mt-6 flex gap-2">
        {[["All", ""], ["Submitted", "SUBMITTED"], ["Under review", "UNDER_REVIEW"], ["Action required", "ACTION_REQUIRED"], ["Approved", "APPROVED"], ["Rejected", "REJECTED"]].map(([label, value]) => (
          <button key={label} type="button" onClick={() => setStatus(value)} className={`rounded-full border px-3 py-1 text-sm ${status === value ? "border-indigo-700 bg-indigo-50 text-indigo-700" : "border-slate-300"}`}>{label}</button>
        ))}
      </div>
      {loading ? <p className="mt-6 text-slate-500">Loading applications...</p> :
       error ? <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p> :
       applications.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">No vendor applications match this filter.</div>
       ) : (
        <div className="mt-6 grid gap-3">
          {applications.map((application) => (
            <Link key={String(application.id)} href={`/admin/vendor-applications/${String(application.id)}`} className="rounded-xl border border-slate-200 bg-white p-5 hover:border-indigo-300">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="font-semibold">{String(application.displayName)}</p><p className="mt-1 text-sm text-slate-500">{String(application.vendorType).replaceAll("_", " ")}</p></div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-sm">{String(application.status).replaceAll("_", " ")}</span>
              </div>
            </Link>
          ))}
        </div>
       )}
    </section>
  );
}

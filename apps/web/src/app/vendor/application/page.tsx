"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getVendorApplication } from "@/lib/auth-client";

export default function VendorApplicationPage() {
  const [application, setApplication] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    void getVendorApplication().then(setApplication).catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load application.")).finally(() => setLoading(false));
  }, []);

  if (loading) return <p>Loading application...</p>;
  if (error) return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p>;
  if (!application) return (
    <section>
      <h1 className="text-3xl font-semibold">Your application</h1>
      <article className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <p className="font-semibold">No application submitted</p>
        <Link href="/vendor/apply" className="mt-4 inline-block rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white">Apply to sell</Link>
      </article>
    </section>
  );

  const status = String(application.status ?? "UNKNOWN");
  const statusStyles: Record<string, string> = {
    APPROVED: "bg-emerald-50 text-emerald-700",
    REJECTED: "bg-red-50 text-red-700",
    ACTION_REQUIRED: "bg-amber-50 text-amber-700",
  };
  return (
    <section>
      <h1 className="text-3xl font-semibold">Your application</h1>
      <article className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${statusStyles[status] ?? "bg-slate-100 text-slate-700"}`}>{status.replaceAll("_", " ")}</span>
        <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-500">Display name</dt><dd className="font-semibold">{String(application.displayName ?? "")}</dd></div>
          <div><dt className="text-slate-500">Vendor type</dt><dd className="font-semibold">{String(application.vendorType ?? "").replaceAll("_", " ")}</dd></div>
          <div><dt className="text-slate-500">Store</dt><dd className="font-semibold">{String(application.proposedStoreName ?? "")}</dd></div>
          <div><dt className="text-slate-500">Location</dt><dd className="font-semibold">{String(application.operatingLocation ?? "")}</dd></div>
        </dl>
        {status === "APPROVED" && <Link href="/vendor/dashboard" className="mt-6 inline-block rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white">Open vendor dashboard</Link>}
      </article>
    </section>
  );
}

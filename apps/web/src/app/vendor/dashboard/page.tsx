"use client";

import { useEffect, useState } from "react";
import { getVendorApplication, getVendorProfile, listVendorStores } from "@/lib/auth-client";

export default function VendorDashboardPage() {
  const [application, setApplication] = useState<Record<string, unknown> | null>(null);
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [stores, setStores] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    void Promise.all([getVendorApplication(), getVendorProfile(), listVendorStores()])
      .then(([applicationResult, profileResult, storesResult]) => {
        setApplication(applicationResult);
        setProfile(profileResult);
        setStores(storesResult);
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load dashboard."))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p>Loading vendor dashboard...</p>;
  if (error) return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p>;
  return (
    <section>
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-700">Vendor dashboard</p>
      <h1 className="mt-2 text-3xl font-semibold">Welcome to your seller workspace</h1>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        {["Application status", "Active stores", "Marketplace activity"].map((label) => (
          <article key={label} className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-3 text-2xl font-semibold text-slate-700">
              {label === "Application status" ? String(application?.status ?? profile?.status ?? "Unknown").replaceAll("_", " ") :
               label === "Active stores" ? stores.filter((store) => store.status === "ACTIVE").length :
               "Not available"}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

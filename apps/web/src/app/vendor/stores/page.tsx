"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { listVendorStores } from "@/lib/auth-client";

export default function VendorStoresPage() {
  const [stores, setStores] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    void listVendorStores().then(setStores).catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load stores.")).finally(() => setLoading(false));
  }, []);

  return (
    <section>
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Stores</h1>
        <Link href="/vendor/stores/new" className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white">Create store</Link>
      </div>
      {loading ? <p className="mt-6 text-slate-500">Loading stores...</p> :
       error ? <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p> :
       stores.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="font-semibold">No stores yet</p>
          <p className="mt-2 text-sm text-slate-500">Approved vendors can create their first store.</p>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stores.map((store) => (
            <Link key={String(store.id)} href={`/vendor/stores/${String(store.id)}`} className="rounded-2xl border border-slate-200 bg-white p-5 hover:border-indigo-300">
              <p className="font-semibold">{String(store.name)}</p>
              <p className="mt-2 text-sm text-slate-500">{String(store.status).replaceAll("_", " ")}</p>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

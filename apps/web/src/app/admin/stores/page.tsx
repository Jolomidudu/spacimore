"use client";

import { useEffect, useState } from "react";
import { listAdminStores, updateAdminStoreStatus } from "@/lib/auth-client";

export default function AdminStoresPage() {
  const [stores, setStores] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  async function load() {
    setLoading(true);
    try {
      setStores((await listAdminStores()).items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load stores.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void listAdminStores()
      .then((result) => setStores(result.items))
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load stores."))
      .finally(() => setLoading(false));
  }, []);

  async function changeStatus(storeId: string, status: "ACTIVE" | "INACTIVE" | "SUSPENDED") {
    setError("");
    setStatusMessage("");
    try {
      await updateAdminStoreStatus(storeId, status);
      await load();
      setStatusMessage("Store status updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update store.");
    }
  }
  return (
    <section>
      <h1 className="text-3xl font-semibold">Store oversight</h1>
      {loading ? <p className="mt-6 text-slate-500">Loading stores...</p> :
       error ? <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p> :
       stores.length === 0 ? <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">No stores have been created.</div> :
       <div className="mt-6 grid gap-3">{stores.map((store) => (
        <article key={String(store.id)} className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="font-semibold">{String(store.name)}</p><p className="mt-1 text-sm text-slate-500">{String(store.status).replaceAll("_", " ")}</p></div>
            <label className="grid gap-1 text-xs font-medium text-slate-500">Status
              <select aria-label={`Status for ${String(store.name)}`} value={String(store.status)} onChange={(event) => void changeStatus(String(store.id), event.target.value as "ACTIVE" | "INACTIVE" | "SUSPENDED")} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900">
                <option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="SUSPENDED">Suspended</option>
              </select>
            </label>
          </div>
        </article>
       ))}</div>}
      {statusMessage && <p role="status" className="mt-4 text-sm text-emerald-700">{statusMessage}</p>}
    </section>
  );
}

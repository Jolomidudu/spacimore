"use client";

import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getVendorStore, updateVendorStore } from "@/lib/auth-client";

export default function VendorStoreDetailPage() {
  const params = useParams<{ storeId: string }>();
  const [store, setStore] = useState<Record<string, unknown> | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    void getVendorStore(params.storeId).then((result) => {
      setStore(result);
      setName(String(result.name ?? ""));
      setDescription(String(result.description ?? ""));
      setAddress(String(result.address ?? ""));
    }).catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load store.")).finally(() => setLoading(false));
  }, [params.storeId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatusMessage("");
    setSaving(true);
    try {
      const updated = await updateVendorStore(params.storeId, { name, description, address });
      setStore(updated);
      setStatusMessage("Store updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update store.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p>Loading store...</p>;
  if (error && !store) return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p>;
  return (
    <section>
      <h1 className="text-3xl font-semibold">Store management</h1>
      <div className="mt-6 grid gap-5 md:grid-cols-[1fr_280px]">
        <article className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="font-semibold">Store details</h2>
          <form onSubmit={save} className="mt-4 grid gap-4">
            <label className="grid gap-2 text-sm font-medium">Name<input required minLength={2} value={name} onChange={(event) => setName(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
            <label className="grid gap-2 text-sm font-medium">Description<textarea value={description} onChange={(event) => setDescription(event.target.value)} className="min-h-24 rounded-lg border border-slate-300 px-3 py-2" /></label>
            <label className="grid gap-2 text-sm font-medium">Address<textarea required minLength={5} value={address} onChange={(event) => setAddress(event.target.value)} className="min-h-24 rounded-lg border border-slate-300 px-3 py-2" /></label>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            {statusMessage && <p role="status" className="text-sm text-emerald-700">{statusMessage}</p>}
            <button type="submit" disabled={saving} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white">{saving ? "Saving..." : "Save changes"}</button>
          </form>
        </article>
        <aside className="rounded-2xl border border-slate-200 bg-white p-6">
          <p className="text-sm text-slate-500">Store status</p>
          <p className="mt-2 font-semibold">Draft</p>
        </aside>
      </div>
    </section>
  );
}

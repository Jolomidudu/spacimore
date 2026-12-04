"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createVendorStore } from "@/lib/auth-client";

export default function NewVendorStorePage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const store = await createVendorStore({ name, description, address, contactPhone, contactEmail, slug });
      router.replace(`/vendor/stores/${String(store.id)}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Store creation failed.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
      <h1 className="text-3xl font-semibold">Create a store</h1>
      <form onSubmit={submit} className="mt-8 grid gap-5">
        <label className="grid gap-2 text-sm font-medium">Store name<input required minLength={2} maxLength={255} value={name} onChange={(event) => setName(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="grid gap-2 text-sm font-medium">Description<textarea maxLength={5000} value={description} onChange={(event) => setDescription(event.target.value)} className="min-h-24 rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="grid gap-2 text-sm font-medium">Store address<textarea required minLength={5} maxLength={5000} value={address} onChange={(event) => setAddress(event.target.value)} className="min-h-24 rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="grid gap-2 text-sm font-medium">Contact phone<input maxLength={32} value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="grid gap-2 text-sm font-medium">Contact email<input type="email" maxLength={320} value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="grid gap-2 text-sm font-medium">URL slug <span className="text-xs text-slate-500">Optional</span><input maxLength={255} value={slug} onChange={(event) => setSlug(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={loading} className="rounded-lg bg-indigo-700 px-4 py-3 font-semibold text-white">{loading ? "Creating..." : "Create draft store"}</button>
      </form>
    </section>
  );
}

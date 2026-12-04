"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthenticatedUser, getAuthenticatedUser, logout, refreshAccessToken } from "@/lib/auth-client";

export default function CustomerDashboardPage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function restore() {
      try {
        await refreshAccessToken();
        setUser(await getAuthenticatedUser());
      } catch {
        window.location.replace("/login");
      } finally {
        setLoading(false);
      }
    }
    void restore();
  }, []);

  async function signOut() {
    await logout();
    window.location.replace("/login");
  }

  if (loading) return <main className="min-h-screen bg-slate-50 p-8">Checking session...</main>;

  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <Link href="/dashboard" className="font-semibold text-indigo-700">Spacimore</Link>
          <button type="button" onClick={signOut} className="text-sm font-semibold text-slate-600">Sign out</button>
        </div>
      </header>
      <section className="mx-auto max-w-6xl px-5 py-8">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-700">Customer dashboard</p>
        <h1 className="mt-2 text-3xl font-semibold">Welcome</h1>
        <p className="mt-2 text-slate-600">{user?.email}</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <Link href="/account/addresses" className="rounded-2xl border border-slate-200 bg-white p-6 font-semibold hover:border-indigo-300">Manage delivery addresses</Link>
          <Link href="/account/orders" className="rounded-2xl border border-slate-200 bg-white p-6 font-semibold hover:border-indigo-300">View your orders</Link>
          <Link href="/vendor/apply" className="rounded-2xl border border-slate-200 bg-white p-6 font-semibold hover:border-indigo-300">Apply to become a vendor</Link>
          <Link href="/vendor/application" className="rounded-2xl border border-slate-200 bg-white p-6 font-semibold hover:border-indigo-300">View vendor application</Link>
        </div>
      </section>
    </main>
  );
}

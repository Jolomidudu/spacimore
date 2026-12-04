"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { getAuthenticatedUser, getVendorProfile, logout, refreshAccessToken } from "@/lib/auth-client";

export default function VendorLayout({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    async function restoreSession() {
      try {
        await refreshAccessToken();
        await getAuthenticatedUser();
        if (pathname.startsWith("/vendor/dashboard") || pathname.startsWith("/vendor/stores")) {
          const profile = await getVendorProfile();
          if (!profile || profile.status !== "APPROVED") {
            window.location.replace("/vendor/application");
            return;
          }
        }
        setReady(true);
      } catch {
        window.location.replace("/login");
      }
    }
    void restoreSession();
  }, [pathname]);

  if (!ready) {
    return <main className="min-h-screen bg-slate-50 p-8">Checking session...</main>;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <Link href="/vendor/dashboard" className="font-semibold text-indigo-700">
            Spacimore Seller
          </Link>
          <nav className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-slate-600">
            <Link href="/vendor/dashboard">Dashboard</Link>
            <Link href="/vendor/stores">Stores</Link>
            <Link href="/vendor/orders">Orders</Link>
            <Link href="/vendor/application">Application</Link>
            <Link href="/vendor/settings">Settings</Link>
            <button type="button" onClick={async () => { await logout(); window.location.replace("/login"); }} className="font-semibold text-slate-600">Sign out</button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
    </div>
  );
}

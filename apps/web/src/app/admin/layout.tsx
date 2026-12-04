"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthenticatedUser, getAuthenticatedUser, hasPermission, logout, refreshAccessToken } from "@/lib/auth-client";

export default function AdminLayout({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<AuthenticatedUser | null>(null);

  useEffect(() => {
    async function restoreSession() {
      try {
        await refreshAccessToken();
        const authenticated = await getAuthenticatedUser();
        setUser(authenticated);
        const canAdminister =
          hasPermission(authenticated, "VENDOR_APPLICATION_REVIEW") ||
          hasPermission(authenticated, "VENDOR_ADMIN_MANAGE") ||
          hasPermission(authenticated, "LOGISTICS_VIEW") ||
          hasPermission(authenticated, "FINANCE_VIEW");
        if (!canAdminister) {
          window.location.replace("/dashboard?error=unauthorized");
          return;
        }
        setReady(true);
      } catch {
        window.location.replace("/login");
      }
    }
    void restoreSession();
  }, []);

  if (!ready) {
    return <main className="min-h-screen bg-slate-950 p-8 text-white">Checking session...</main>;
  }
  return (
    <div className="min-h-screen bg-slate-950 text-slate-950">
      <header className="border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4">
          <span className="font-semibold">Spacimore Administration</span>
          <nav className="flex gap-5 text-sm text-slate-300">
            {user && hasPermission(user, "VENDOR_APPLICATION_REVIEW") && <Link href="/admin/vendor-applications">Applications</Link>}
            {user && hasPermission(user, "VENDOR_ADMIN_MANAGE") && <><Link href="/admin/vendors">Vendors</Link><Link href="/admin/stores">Stores</Link></>}
            {user && hasPermission(user, "LOGISTICS_VIEW") && <>
              <Link href="/admin/operations">Operations</Link>
              <Link href="/admin/logistics/shipments">Shipments</Link>
            </>}
            {user && hasPermission(user, "LOGISTICS_VIEW") && <Link href="/admin/orders">Orders</Link>}
            {user && hasPermission(user, "FINANCE_VIEW") && <Link href="/admin/finance">Finance</Link>}
            <button type="button" onClick={async () => { await logout(); window.location.replace("/login"); }} className="text-slate-300">Sign out</button>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-5 py-8">
        <div className="rounded-2xl bg-slate-50 p-6">{children}</div>
      </main>
    </div>
  );
}

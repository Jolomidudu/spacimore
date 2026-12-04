"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { verifyEmail } from "@/lib/auth-client";

export default function VerifyEmailPage() {
  const [token, setToken] = useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("token") ?? "",
  );
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("");
    setLoading(true);
    try {
      const result = await verifyEmail(token);
      setStatus(result.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Verification failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
      <form onSubmit={submit} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6">
        <h1 className="text-2xl font-semibold">Verify email</h1>
        <label className="mt-6 grid gap-2 text-sm font-medium">
          Verification token
          <input type="text" required value={token} onChange={(event) => setToken(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
        {status && <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{status}</p>}
        <button type="submit" disabled={loading} className="mt-6 w-full rounded-lg bg-indigo-700 px-4 py-3 font-semibold text-white">
          {loading ? "Verifying..." : "Verify email"}
        </button>
        {status && <p className="mt-5 text-center text-sm"><Link className="text-indigo-700" href="/login">Continue to sign in</Link></p>}
      </form>
    </main>
  );
}

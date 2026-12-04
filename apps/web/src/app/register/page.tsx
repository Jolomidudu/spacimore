"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { register } from "@/lib/auth-client";

export default function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setStatus("");
    setLoading(true);
    try {
      const result = await register(email, password);
      setStatus(result.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Registration failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-5">
      <form onSubmit={submit} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6">
        <h1 className="text-2xl font-semibold">Create your account</h1>
        <label className="mt-6 grid gap-2 text-sm font-medium">
          Email
          <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        <label className="mt-4 grid gap-2 text-sm font-medium">
          Password
          <input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
          <span className="text-xs font-normal text-slate-500">Use at least 12 characters.</span>
        </label>
        {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
        {status && <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{status}</p>}
        <button type="submit" disabled={loading} className="mt-6 w-full rounded-lg bg-indigo-700 px-4 py-3 font-semibold text-white disabled:opacity-60">
          {loading ? "Submitting..." : "Create account"}
        </button>
        <p className="mt-5 text-center text-sm"><Link className="text-indigo-700" href="/login">Already have an account? Sign in</Link></p>
      </form>
    </main>
  );
}

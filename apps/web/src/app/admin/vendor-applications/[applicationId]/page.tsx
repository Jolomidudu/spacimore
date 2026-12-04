"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getAdminApplication, reviewAdminApplication } from "@/lib/auth-client";

export default function AdminVendorApplicationDetailPage() {
  const params = useParams<{ applicationId: string }>();
  const [application, setApplication] = useState<Record<string, unknown> | null>(null);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  async function load() {
    setLoading(true);
    try {
      setApplication(await getAdminApplication(params.applicationId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load application.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void getAdminApplication(params.applicationId)
      .then(setApplication)
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load application."))
      .finally(() => setLoading(false));
  }, [params.applicationId]);

  async function review(action: "start-review" | "approve" | "reject" | "request-information") {
    setSaving(true);
    setError("");
    setStatusMessage("");
    try {
      await reviewAdminApplication(params.applicationId, action, note);
      await load();
      setStatusMessage(action === "start-review" ? "Review started." : "Review action submitted.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Review action failed.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p>Loading application...</p>;
  if (error && !application) return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</p>;
  if (!application) return <p>Application not found.</p>;
  return (
    <section>
      <h1 className="text-3xl font-semibold">Application review</h1>
      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_320px]">
        <article className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="font-semibold">Submitted information</h2>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            {["displayName", "vendorType", "contactPhone", "businessAddress", "operatingLocation", "businessDescription", "status"].map((key) => (
              <div key={key}><dt className="capitalize text-slate-500">{key.replaceAll(/([A-Z])/g, " $1")}</dt><dd className="mt-1 whitespace-pre-wrap font-semibold">{String(application[key] ?? "").replaceAll("_", " ")}</dd></div>
            ))}
          </dl>
        </article>
        <aside className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="font-semibold">Review actions</h2>
          <label className="mt-4 grid gap-2 text-sm font-medium">Review note
            <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={5000} className="min-h-24 rounded-lg border border-slate-300 px-3 py-2" />
          </label>
          <div className="mt-4 grid gap-2">
            <button type="button" disabled={saving} onClick={() => void review("start-review")} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Start review</button>
            <button type="button" disabled={saving} onClick={() => void review("approve")} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white">Approve</button>
            <button type="button" disabled={saving} onClick={() => void review("request-information")} className="rounded-lg border border-amber-300 px-3 py-2 text-sm font-semibold text-amber-700">Request information</button>
            <button type="button" disabled={saving} onClick={() => void review("reject")} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-700">Reject</button>
          </div>
          {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
          {statusMessage && <p role="status" className="mt-4 text-sm text-emerald-700">{statusMessage}</p>}
        </aside>
      </div>
    </section>
  );
}

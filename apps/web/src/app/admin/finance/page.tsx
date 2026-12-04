"use client";

import { useEffect, useState } from "react";
import {
  getFinanceDashboard,
  getFinanceRefund,
  listFinanceRefunds,
  listReconciliationRuns,
  runReconciliation,
  getSettlementDashboard,
  updateFinanceRefund,
} from "@/lib/auth-client";

export default function FinanceDashboardPage() {
  const [metrics, setMetrics] = useState<Record<string, number | string>>({});
  const [refunds, setRefunds] = useState<Record<string, unknown>[]>([]);
  const [runs, setRuns] = useState<Record<string, unknown>[]>([]);
  const [settlementDashboard, setSettlementDashboard] = useState<{
    metrics: Record<string, unknown>;
    recentSettlements: Record<string, unknown>[];
    recentPayouts: Record<string, unknown>[];
  } | null>(null);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function reload() {
    setLoading(true);
    setError("");
    try {
      const [dashboard, refundsResult, runsResult, settlementResult] = await Promise.all([
        getFinanceDashboard(),
        listFinanceRefunds({ page: 1, pageSize: 20, status, search }),
        listReconciliationRuns(1, 10),
        getSettlementDashboard(),
      ]);
      setMetrics(dashboard.metrics);
      setRefunds(refundsResult.items);
      setRuns(runsResult.items);
      setSettlementDashboard(settlementResult);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load finance data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void Promise.all([
      getFinanceDashboard(),
      listFinanceRefunds({ page: 1, pageSize: 20, status, search }),
      listReconciliationRuns(1, 10),
      getSettlementDashboard(),
    ])
      .then(([dashboard, refundsResult, runsResult, settlementResult]) => {
        if (!active) return;
        setMetrics(dashboard.metrics);
        setRefunds(refundsResult.items);
        setRuns(runsResult.items);
        setSettlementDashboard(settlementResult);
        setLoading(false);
      })
      .catch((cause) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Could not load finance data.");
        setLoading(false);
      });
    return () => { active = false; };
  }, [status, search]);

  async function openRefund(refundId: string) {
    setError("");
    try {
      setSelected(await getFinanceRefund(refundId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load refund.");
    }
  }

  async function act(action: "review" | "approve" | "reject" | "process" | "cancel", body: Record<string, unknown> = {}) {
    if (!selected?.id) return;
    if (!window.confirm(`Apply ${action} to this refund?`)) return;
    setActing(true);
    setError("");
    setMessage("");
    try {
      const updated = await updateFinanceRefund(String(selected.id), action, body);
      setSelected(updated);
      setMessage(`Refund ${action} completed.`);
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update refund.");
    } finally {
      setActing(false);
    }
  }

  async function startReconciliation() {
    if (!window.confirm("Start a manual reconciliation run?")) return;
    setActing(true);
    setError("");
    try {
      await runReconciliation();
      setMessage("Reconciliation run completed.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not run reconciliation.");
    } finally {
      setActing(false);
    }
  }

  const metricCards = [
    ["Successful payments", metrics.successfulPayments],
    ["Captured NGN kobo", metrics.capturedAmountKobo],
    ["Pending payments", metrics.pendingPayments],
    ["Failed payments", metrics.failedPayments],
    ["Refunds requested", metrics.refundsRequested],
    ["Refunds processing", metrics.refundsProcessing],
    ["Refunds completed", metrics.refundsCompleted],
    ["Refunds failed", metrics.refundsFailed],
    ["Open discrepancies", metrics.reconciliationDiscrepancies],
    ["Unmatched payments", metrics.unmatchedPayments],
    ["Vendor payable liabilities", String(settlementDashboard?.metrics.totalVendorPayableLiabilitiesKobo ?? "0")],
    ["Outstanding vendors", String(settlementDashboard?.metrics.outstandingVendorCount ?? "0")],
  ];

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="text-3xl font-semibold">Finance operations</h1><p className="mt-1 text-sm text-slate-500">Refund processing and payment reconciliation</p></div>
        <button disabled={acting} onClick={() => void startReconciliation()} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Run reconciliation</button>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        {metricCards.map(([label, value]) => (
          <article key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">{String(label)}</p>
            <p className="mt-1 text-xl font-semibold">{String(value ?? 0)}</p>
          </article>
        ))}
      </div>
      {error && <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">{error}</p>}
      {message && <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-700">{message}</p>}
      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_360px]">
        <div>
          <form onSubmit={(event) => { event.preventDefault(); void reload(); }} className="mb-3 flex gap-2">
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Refund reference or reason" className="rounded-lg border px-3 py-2 text-sm" />
            <select value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-lg border px-3 py-2 text-sm">
              <option value="">All statuses</option>
              {["REQUESTED","UNDER_REVIEW","APPROVED","PROCESSING","COMPLETED","FAILED","REJECTED","CANCELLED"].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <button className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white" type="submit">Search</button>
          </form>
          {loading ? <p>Loading finance data...</p> : (
            <div className="grid gap-2">
              {refunds.map((refund) => (
                <button type="button" key={String(refund.id)} onClick={() => void openRefund(String(refund.id))} className={`rounded-xl border p-4 text-left ${selected?.id === refund.id ? "border-indigo-600 bg-indigo-50" : "border-slate-200 bg-white"}`}>
                  <div className="flex justify-between gap-3"><strong>{String(refund.refundNumber)}</strong><span className="text-sm">{String(refund.status)}</span></div>
                  <p className="mt-1 text-sm text-slate-600">{String(refund.amountKobo)} kobo · {String(refund.reasonCode)}</p>
                </button>
              ))}
              {refunds.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">No refunds found.</p>}
            </div>
          )}
          <h2 className="mt-8 font-semibold">Recent reconciliation runs</h2>
          <div className="mt-3 grid gap-2">
            {runs.map((run) => (
              <article key={String(run.id)} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex justify-between"><strong>{String(run.runNumber)}</strong><span className="text-sm">{String(run.status)}</span></div>
                <p className="mt-1 text-sm text-slate-600">{String(run.recordsExamined)} examined · {String(run.discrepanciesFound)} discrepancies</p>
              </article>
            ))}
            {runs.length === 0 && <p className="text-sm text-slate-500">No reconciliation runs.</p>}
          </div>
        </div>
        {selected && (
          <aside className="h-fit rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold">{String(selected.refundNumber)}</h2>
            <p className="mt-1 text-sm text-slate-600">{String(selected.status)} · {String(selected.amountKobo)} kobo</p>
            <p className="mt-3 text-sm">{String(selected.reason)}</p>
            <div className="mt-4 grid gap-2">
              <button disabled={acting} onClick={() => void act("review")} className="rounded-lg border px-3 py-2 text-sm">Start review</button>
              <button disabled={acting} onClick={() => void act("approve")} className="rounded-lg border px-3 py-2 text-sm">Approve</button>
              <button disabled={acting} onClick={() => void act("reject", { reason: window.prompt("Rejection reason") ?? "Rejected" })} className="rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700">Reject</button>
              <button disabled={acting} onClick={() => void act("process")} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white">Process refund</button>
              <button disabled={acting} onClick={() => void act("cancel", { reason: window.prompt("Cancellation reason") ?? "Cancelled" })} className="rounded-lg border px-3 py-2 text-sm">Cancel</button>
            </div>
          </aside>
        )}
      </div>
    </section>
  );
}

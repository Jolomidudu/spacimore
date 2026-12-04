"use client";

import { useEffect, useState } from "react";
import {
  getVendorFinanceSummary,
  listVendorFinanceLedger,
  listVendorFinancePayouts,
  listVendorFinanceSettlements,
  listVendorStores,
} from "@/lib/auth-client";

export default function VendorFinancePage() {
  const [storeId, setStoreId] = useState("");
  const [stores, setStores] = useState<Record<string, unknown>[]>([]);
  const [summary, setSummary] = useState<Record<string, string>>({});
  const [ledger, setLedger] = useState<Record<string, unknown>[]>([]);
  const [settlements, setSettlements] = useState<Record<string, unknown>[]>([]);
  const [payouts, setPayouts] = useState<Record<string, unknown>[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    void listVendorStores()
      .then((items) => {
        setStores(items);
        if (items[0]?.id) setStoreId(String(items[0].id));
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load stores."));
  }, []);

  useEffect(() => {
    if (!storeId) return;
    void Promise.all([
      getVendorFinanceSummary(storeId),
      listVendorFinanceLedger(storeId),
      listVendorFinanceSettlements(storeId),
      listVendorFinancePayouts(storeId),
    ]).then(([nextSummary, ledgerResult, settlementResult, payoutResult]) => {
      setSummary(nextSummary);
      setLedger(ledgerResult.items);
      setSettlements(settlementResult.items);
      setPayouts(payoutResult.items);
    }).catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load finance data."));
  }, [storeId]);

  const cards = [
    ["Gross sales", summary.grossSalesKobo],
    ["Marketplace commission", summary.marketplaceCommissionKobo],
    ["Refund adjustments", summary.refundAdjustmentsKobo],
    ["Eligible for settlement", summary.eligibleForSettlementKobo],
    ["On hold", summary.onHoldKobo],
    ["Settled", summary.settledKobo],
  ];

  return (
    <section>
      <h1 className="text-3xl font-semibold">Vendor finance</h1>
      <p className="mt-1 text-sm text-slate-500">Financial records are not a withdrawable cash balance.</p>
      {stores.length > 1 && (
        <select className="mt-4 rounded-lg border px-3 py-2" value={storeId} onChange={(event) => setStoreId(event.target.value)}>
          {stores.map((store) => <option key={String(store.id)} value={String(store.id)}>{String(store.name)}</option>)}
        </select>
      )}
      {error && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">{error}</p>}
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3">
        {cards.map(([label, value]) => (
          <article key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-1 text-xl font-semibold">{value ?? "0"} kobo</p>
          </article>
        ))}
      </div>
      <div className="mt-6 grid gap-5 lg:grid-cols-3">
        <div>
          <h2 className="font-semibold">Recent ledger entries</h2>
          <div className="mt-3 grid gap-2">{ledger.map((entry) => (
            <article key={String(entry.id)} className="rounded-xl border p-3 text-sm">
              <strong>{String(entry.entryType)}</strong> · {String(entry.direction)} · {String(entry.amountKobo)} kobo
            </article>
          ))}</div>
        </div>
        <div>
          <h2 className="font-semibold">Settlements</h2>
          <div className="mt-3 grid gap-2">{settlements.map((item) => (
            <article key={String(item.id)} className="rounded-xl border p-3 text-sm">
              {String(item.settlementNumber)} · {String(item.status)} · {String(item.amountKobo)} kobo
            </article>
          ))}</div>
        </div>
        <div>
          <h2 className="font-semibold">Payouts</h2>
          <div className="mt-3 grid gap-2">{payouts.map((item) => (
            <article key={String(item.id)} className="rounded-xl border p-3 text-sm">
              {String(item.payoutNumber)} · {String(item.status)} · {String(item.amountKobo)} kobo
            </article>
          ))}</div>
        </div>
      </div>
    </section>
  );
}

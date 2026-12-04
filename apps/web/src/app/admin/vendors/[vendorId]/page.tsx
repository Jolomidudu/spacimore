export default function AdminVendorDetailPage() {
  return (
    <section>
      <h1 className="text-3xl font-semibold">Vendor details</h1>
      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_280px]">
        <article className="rounded-xl border border-slate-200 bg-white p-6">
          <p className="text-sm text-slate-500">Profile, application, business, and stores</p>
        </article>
        <aside className="rounded-xl border border-slate-200 bg-white p-6">
          <p className="text-sm text-slate-500">Vendor status</p>
          <div className="mt-4 grid gap-2">
            <button type="button" className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white">Reactivate</button>
            <button type="button" className="rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-700">Suspend</button>
          </div>
        </aside>
      </div>
    </section>
  );
}

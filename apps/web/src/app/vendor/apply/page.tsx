"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { submitVendorApplication } from "@/lib/auth-client";

export default function VendorApplyPage() {
  const router = useRouter();
  const [vendorType, setVendorType] = useState("INDIVIDUAL");
  const [displayName, setDisplayName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [businessDescription, setBusinessDescription] = useState("");
  const [proposedStoreName, setProposedStoreName] = useState("");
  const [businessAddress, setBusinessAddress] = useState("");
  const [operatingLocation, setOperatingLocation] = useState("");
  const [productCategories, setProductCategories] = useState("");
  const [legalName, setLegalName] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [businessEmail, setBusinessEmail] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await submitVendorApplication({
        vendorType,
        displayName,
        contactPhone,
        businessDescription,
        proposedStoreName,
        businessAddress,
        operatingLocation,
        productCategories: productCategories.split(",").map((item) => item.trim()).filter(Boolean),
        ...(vendorType === "REGISTERED_BUSINESS" ? { legalName, registrationNumber, contactPerson, businessEmail } : {}),
      });
      router.replace("/vendor/application");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Application submission failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
      <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-700">Vendor onboarding</p>
      <h1 className="mt-2 text-3xl font-semibold">Apply to sell on Spacimore</h1>
      <p className="mt-3 text-slate-600">Choose an applicant type and submit the minimum information required for review.</p>
      <form onSubmit={submit} className="mt-8 grid gap-5">
        <label className="grid gap-2 text-sm font-medium">Applicant type
          <select value={vendorType} onChange={(event) => setVendorType(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2"><option value="INDIVIDUAL">Individual seller</option><option value="REGISTERED_BUSINESS">Registered business seller</option></select>
        </label>
        <label className="grid gap-2 text-sm font-medium">Display or business name
          <input required minLength={2} maxLength={255} value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" placeholder="Seller or business name" />
        </label>
        <label className="grid gap-2 text-sm font-medium">Contact phone
          <input required minLength={7} maxLength={32} value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" placeholder="+234..." />
        </label>
        <label className="grid gap-2 text-sm font-medium">Business description
          <textarea required minLength={20} maxLength={5000} value={businessDescription} onChange={(event) => setBusinessDescription(event.target.value)} className="min-h-28 rounded-lg border border-slate-300 px-3 py-2" placeholder="Describe the business and products" />
        </label>
        <label className="grid gap-2 text-sm font-medium">Proposed store name
          <input required minLength={2} maxLength={255} value={proposedStoreName} onChange={(event) => setProposedStoreName(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        <label className="grid gap-2 text-sm font-medium">Business address
          <input required minLength={5} maxLength={5000} value={businessAddress} onChange={(event) => setBusinessAddress(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        <label className="grid gap-2 text-sm font-medium">Operating location
          <input required minLength={2} maxLength={255} value={operatingLocation} onChange={(event) => setOperatingLocation(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        <label className="grid gap-2 text-sm font-medium">Product categories
          <input required value={productCategories} onChange={(event) => setProductCategories(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" placeholder="fashion, electronics" />
        </label>
        {vendorType === "REGISTERED_BUSINESS" && (
          <>
            <label className="grid gap-2 text-sm font-medium">Legal name<input required minLength={2} value={legalName} onChange={(event) => setLegalName(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
            <label className="grid gap-2 text-sm font-medium">Registration number<input value={registrationNumber} onChange={(event) => setRegistrationNumber(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
            <label className="grid gap-2 text-sm font-medium">Contact person<input required minLength={2} value={contactPerson} onChange={(event) => setContactPerson(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
            <label className="grid gap-2 text-sm font-medium">Business email<input type="email" value={businessEmail} onChange={(event) => setBusinessEmail(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" /></label>
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={loading} className="rounded-lg bg-indigo-700 px-4 py-3 font-semibold text-white">{loading ? "Submitting..." : "Submit application"}</button>
      </form>
    </section>
  );
}

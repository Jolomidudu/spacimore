"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { refreshAccessToken } from "@/lib/auth-client";
import {
  createAddress,
  deleteAddress,
  listAddresses,
  setDefaultAddress,
  updateAddress,
  type AddressInput,
  type CustomerAddress,
} from "@/lib/addresses-client";
import { AddressForm } from "./AddressForm";

function labelText(address: CustomerAddress) {
  return address.label === "OTHER"
    ? address.customLabel || "Other"
    : address.label === "HOME"
      ? "Home"
      : "Work";
}

export default function CustomerAddressesPage() {
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [pageError, setPageError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        await refreshAccessToken();
      } catch {
        window.location.replace("/login");
        return;
      }

      try {
        const saved = await listAddresses();
        if (active) setAddresses(saved);
      } catch (cause) {
        if (active) {
          setPageError(
            cause instanceof Error ? cause.message : "Could not load addresses.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  async function save(address: AddressInput) {
    setSaving(true);
    setFormError("");
    setPageError("");
    setSuccess("");
    try {
      const saved = editingId
        ? await updateAddress(editingId, address)
        : await createAddress(address);
      setAddresses((current) =>
        editingId
          ? current.map((item) => item.id === saved.id ? saved : item)
          : [...current, saved].sort((a, b) =>
              Number(b.isDefault) - Number(a.isDefault) ||
              a.createdAt.localeCompare(b.createdAt),
            ),
      );
      setAdding(false);
      setEditingId(null);
      setSuccess(editingId ? "Address updated." : "Address saved.");
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : "Could not save this address.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function makeDefault(addressId: string) {
    setPageError("");
    setSuccess("");
    try {
      const updated = await setDefaultAddress(addressId);
      setAddresses((current) =>
        current.map((address) => ({
          ...address,
          isDefault: address.id === updated.id,
        })),
      );
      setSuccess("Default delivery address updated.");
    } catch (cause) {
      setPageError(
        cause instanceof Error ? cause.message : "Could not set the default address.",
      );
    }
  }

  async function remove(address: CustomerAddress) {
    if (!window.confirm(`Delete the ${labelText(address)} address?`)) return;
    setPageError("");
    setSuccess("");
    try {
      const result = await deleteAddress(address.id);
      setAddresses((current) =>
        current
          .filter((item) => item.id !== address.id)
          .map((item) => ({ ...item, isDefault: item.id === result.defaultAddressId })),
      );
      setSuccess(
        result.defaultAddressId
          ? "Address deleted. The oldest saved address is now the default."
          : "Address deleted.",
      );
    } catch (cause) {
      setPageError(
        cause instanceof Error ? cause.message : "Could not delete this address.",
      );
    }
  }

  function startAdding() {
    setFormError("");
    setSuccess("");
    setEditingId(null);
    setAdding(true);
  }

  if (loading) {
    return <main className="shell min-h-[60vh] py-10" aria-live="polite">Loading saved addresses...</main>;
  }

  return (
    <main className="shell min-h-[60vh] py-8 sm:py-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-800">Your account</p>
          <h1 className="mt-1 text-3xl font-semibold">Delivery addresses</h1>
          <p className="mt-2 text-slate-600">Save addresses for use in a future checkout.</p>
        </div>
        <Link href="/dashboard" className="text-sm font-semibold text-emerald-800 underline">
          Account dashboard
        </Link>
      </div>

      {pageError && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{pageError}</p>}
      {success && <p className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900" role="status">{success}</p>}

      {!adding && editingId === null && (
        <button
          type="button"
          onClick={startAdding}
          className="mb-6 rounded-lg bg-emerald-800 px-4 py-2 font-semibold text-white"
        >
          Add an address
        </button>
      )}

      {(adding || editingId !== null) && (
        <section className="mb-8 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          <h2 className="mb-5 text-xl font-semibold">
            {editingId ? "Edit address" : "Add a delivery address"}
          </h2>
          <AddressForm
            key={editingId ?? "new-address"}
            address={addresses.find((address) => address.id === editingId)}
            error={formError}
            saving={saving}
            onCancel={() => {
              setAdding(false);
              setEditingId(null);
              setFormError("");
            }}
            onSave={save}
          />
        </section>
      )}

      {addresses.length === 0 && !adding ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <h2 className="text-xl font-semibold">No saved addresses yet</h2>
          <p className="mt-2 text-slate-600">Add a delivery address to keep it ready for checkout.</p>
          <button
            type="button"
            onClick={startAdding}
            className="mt-5 rounded-lg bg-emerald-800 px-4 py-2 font-semibold text-white"
          >
            Add your first address
          </button>
        </section>
      ) : (
        <section className="grid gap-4 md:grid-cols-2" aria-label="Saved delivery addresses">
          {addresses.map((address) => (
            <article key={address.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">{labelText(address)}</h2>
                {address.isDefault && (
                  <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900">
                    Default
                  </span>
                )}
              </div>
              <p className="mt-3 font-medium">{address.recipientName}</p>
              <p className="text-sm text-slate-600">{address.recipientPhone}</p>
              <p className="mt-3">
                {[address.buildingDetails, address.streetAddress, address.neighborhood, address.city, address.lga, address.state]
                  .filter(Boolean)
                  .join(", ")}
              </p>
              {address.landmark && <p className="mt-1 text-sm text-slate-600">Landmark: {address.landmark}</p>}
              {address.deliveryInstructions && (
                <p className="mt-1 text-sm text-slate-600">Instructions: {address.deliveryInstructions}</p>
              )}
              <div className="mt-5 flex flex-wrap gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setFormError("");
                    setSuccess("");
                    setAdding(false);
                    setEditingId(address.id);
                  }}
                  className="text-sm font-semibold text-emerald-800 underline"
                >
                  Edit
                </button>
                {!address.isDefault && (
                  <button
                    type="button"
                    onClick={() => void makeDefault(address.id)}
                    className="text-sm font-semibold text-emerald-800 underline"
                  >
                    Set as default
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void remove(address)}
                  className="text-sm font-semibold text-red-700 underline"
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}

"use client";

import { useState, type FormEvent } from "react";
import type {
  AddressInput,
  AddressLabel,
  CustomerAddress,
} from "@/lib/addresses-client";

interface AddressFormProps {
  address?: CustomerAddress;
  error: string;
  saving: boolean;
  onCancel: () => void;
  onSave: (address: AddressInput) => Promise<void>;
}

export function AddressForm({
  address,
  error,
  saving,
  onCancel,
  onSave,
}: AddressFormProps) {
  const [label, setLabel] = useState<AddressLabel>(address?.label ?? "HOME");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const text = (name: string) => String(formData.get(name) ?? "").trim();

    await onSave({
      recipientName: text("recipientName"),
      recipientPhone: text("recipientPhone"),
      label,
      customLabel: label === "OTHER" ? text("customLabel") || null : null,
      state: text("state"),
      city: text("city"),
      lga: text("lga"),
      neighborhood: text("neighborhood") || null,
      streetAddress: text("streetAddress"),
      buildingDetails: text("buildingDetails") || null,
      landmark: text("landmark") || null,
      deliveryInstructions: text("deliveryInstructions") || null,
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium">
          Recipient full name
          <input
            name="recipientName"
            autoComplete="name"
            required
            maxLength={150}
            defaultValue={address?.recipientName ?? ""}
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Recipient phone
          <input
            name="recipientPhone"
            type="tel"
            autoComplete="tel"
            required
            maxLength={24}
            placeholder="08012345678 or +2348012345678"
            defaultValue={address?.recipientPhone ?? ""}
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Address label
          <select
            value={label}
            onChange={(event) => setLabel(event.target.value as AddressLabel)}
            className="rounded-lg border border-slate-300 px-3 py-2"
          >
            <option value="HOME">Home</option>
            <option value="WORK">Work</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        {label === "OTHER" && (
          <label className="grid gap-1 text-sm font-medium">
            Custom label
            <input
              name="customLabel"
              maxLength={80}
              defaultValue={address?.customLabel ?? ""}
              placeholder="For example, Parent's home"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
          </label>
        )}
        <label className="grid gap-1 text-sm font-medium">
          State
          <input
            name="state"
            required
            maxLength={100}
            defaultValue={address?.state ?? ""}
            autoComplete="address-level1"
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          City
          <input
            name="city"
            required
            maxLength={100}
            defaultValue={address?.city ?? ""}
            autoComplete="address-level2"
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Local Government Area (LGA)
          <input
            name="lga"
            required
            maxLength={100}
            defaultValue={address?.lga ?? ""}
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Town or neighbourhood
          <input
            name="neighborhood"
            maxLength={120}
            defaultValue={address?.neighborhood ?? ""}
            autoComplete="address-level3"
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium sm:col-span-2">
          Street address
          <input
            name="streetAddress"
            required
            maxLength={255}
            defaultValue={address?.streetAddress ?? ""}
            autoComplete="street-address"
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium sm:col-span-2">
          House/building number or additional details
          <input
            name="buildingDetails"
            maxLength={255}
            defaultValue={address?.buildingDetails ?? ""}
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium sm:col-span-2">
          Nearby landmark
          <input
            name="landmark"
            maxLength={255}
            defaultValue={address?.landmark ?? ""}
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
        <label className="grid gap-1 text-sm font-medium sm:col-span-2">
          Delivery instructions
          <textarea
            name="deliveryInstructions"
            maxLength={500}
            rows={3}
            defaultValue={address?.deliveryInstructions ?? ""}
            className="rounded-lg border border-slate-300 px-3 py-2"
          />
        </label>
      </div>
      <p className="text-sm text-slate-600">
        Saving an address does not verify its location or delivery availability.
      </p>
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-emerald-800 px-4 py-2 font-semibold text-white disabled:opacity-60"
        >
          {saving ? "Saving..." : address ? "Save changes" : "Save address"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

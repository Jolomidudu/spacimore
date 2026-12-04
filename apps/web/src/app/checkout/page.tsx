"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { refreshAccessToken } from "@/lib/auth-client";
import {
  createCheckoutOrder,
  getCheckout,
  validateCheckout,
  type CheckoutState,
  type CheckoutValidation,
} from "@/lib/checkout-client";
import { formatKobo } from "@/lib/marketplace-api";

export default function CheckoutPage() {
  const router = useRouter();
  const [checkout, setCheckout] = useState<CheckoutState | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [validation, setValidation] = useState<CheckoutValidation | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        await refreshAccessToken();
        const state = await getCheckout();
        if (!active) return;
        setCheckout(state);
        setSelectedAddressId(state.selectedAddressId ?? "");
      } catch {
        window.location.replace("/login");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function validate(addressId: string) {
    setError("");
    setValidation(null);
    try {
      setValidation(await validateCheckout(addressId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Checkout validation failed.");
    }
  }

  async function submit() {
    if (!selectedAddressId || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const key = `checkout-${crypto.randomUUID()}`;
      const order = await createCheckoutOrder(selectedAddressId, key);
      router.push(`/account/orders/${order.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The order could not be created.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <main className="shell py-12">Loading checkout...</main>;
  if (!checkout) return null;
  if (checkout.cart.items.length === 0) {
    return (
      <main className="shell py-12">
        <h1 className="text-3xl font-semibold">Your cart is empty</h1>
        <Link href="/cart" className="mt-4 inline-block text-emerald-800 underline">Return to cart</Link>
      </main>
    );
  }

  const invalidItems = checkout.cart.items.filter(
    (item) => item.availabilityStatus !== "AVAILABLE",
  );

  return (
    <main className="shell py-8 sm:py-12">
      <p className="text-sm font-semibold uppercase text-emerald-800">Checkout</p>
      <h1 className="mt-1 text-3xl font-semibold">Review and confirm</h1>
      {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-red-800" role="alert">{error}</p>}
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_360px]">
        <div>
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-xl font-semibold">Delivery address</h2>
            {checkout.addresses.length === 0 ? (
              <div className="mt-4">
                <p className="text-slate-600">No saved addresses.</p>
                <Link href="/account/addresses" className="mt-3 inline-block font-semibold text-emerald-800 underline">
                  Add a delivery address
                </Link>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {checkout.addresses.map((address) => (
                  <label key={address.id} className="flex cursor-pointer gap-3 rounded-lg border p-3">
                    <input
                      type="radio"
                      name="address"
                      value={address.id}
                      checked={selectedAddressId === address.id}
                      onChange={() => {
                        setSelectedAddressId(address.id);
                        setValidation(null);
                      }}
                    />
                    <span>
                      <strong>{address.recipientName}</strong> · {address.recipientPhone}<br />
                      {address.streetAddress}, {address.neighborhood ?? address.city}, {address.lga}, {address.state}
                    </span>
                  </label>
                ))}
                <Link href="/account/addresses" className="inline-block text-sm font-semibold text-emerald-800 underline">
                  Manage addresses
                </Link>
              </div>
            )}
          </section>

          <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-xl font-semibold">Cart items</h2>
            {invalidItems.length > 0 && (
              <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                Correct unavailable or quantity-invalid cart items before confirming.
              </p>
            )}
            <div className="mt-4 divide-y">
              {checkout.cart.items.map((item) => (
                <article key={item.id} className="flex gap-4 py-4">
                  {item.product?.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.product.imageUrl} alt={item.product.name} className="h-20 w-20 rounded object-cover" />
                  ) : (
                    <div className="h-20 w-20 rounded bg-slate-100" />
                  )}
                  <div className="flex-1">
                    <strong>{item.product?.name ?? "Unavailable item"}</strong>
                    {item.store && <p className="text-sm text-slate-600">Sold by {item.store.name}</p>}
                    {item.variant && (
                      <p className="text-sm text-slate-600">
                        {item.variant.options.map(({ variation, option }) => `${variation.name}: ${option.label}`).join(" · ")}
                      </p>
                    )}
                    {item.priceChanged && <p className="text-sm text-amber-800">Price changed</p>}
                    {item.validationIssues.map((issue) => <p key={issue} className="text-sm text-red-700">{issue}</p>)}
                  </div>
                  <div className="text-right">
                    <p>{item.quantity} × {formatKobo(item.currentUnitPriceKobo)}</p>
                    <strong>{formatKobo(item.lineTotalKobo)}</strong>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>

        <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-xl font-semibold">Order summary</h2>
          <div className="mt-4 flex justify-between"><span>Subtotal</span><strong>{formatKobo(checkout.cart.subtotalKobo)}</strong></div>
          <p className="mt-3 text-sm text-slate-600">{checkout.deliveryFeeMessage}</p>
          <button
            type="button"
            className="mt-5 w-full rounded-lg border border-emerald-800 px-4 py-3 font-semibold text-emerald-800"
            disabled={!selectedAddressId || invalidItems.length > 0}
            onClick={() => void validate(selectedAddressId)}
          >
            Validate checkout
          </button>
          {validation && (
            <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm">
              {validation.valid ? (
                <>
                  <p className="font-semibold text-emerald-800">Checkout is valid</p>
                  <div className="mt-2 flex justify-between"><span>Total payable</span><strong>{formatKobo(validation.totalPayableKobo)}</strong></div>
                  <p className="mt-2 text-slate-600">Stock is reserved for {validation.reservationExpiresAfterMinutes} minutes.</p>
                </>
              ) : (
                <p className="text-red-700">{validation.issues.join(" ")}</p>
              )}
            </div>
          )}
          <button
            type="button"
            className="mt-4 w-full rounded-lg bg-emerald-800 px-4 py-3 font-semibold text-white disabled:opacity-50"
            disabled={!selectedAddressId || invalidItems.length > 0 || !validation?.valid || submitting}
            onClick={() => void submit()}
          >
            {submitting ? "Creating order..." : "Confirm order"}
          </button>
          <p className="mt-3 text-xs text-slate-500">No payment is collected in this phase.</p>
        </aside>
      </div>
    </main>
  );
}

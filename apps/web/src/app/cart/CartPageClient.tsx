"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  clearCart,
  getCart,
  removeCartItem,
  updateCartItem,
  type CartState,
} from "@/lib/cart-client";
import { formatKobo } from "@/lib/marketplace-api";

export function CartPageClient() {
  const [cart, setCart] = useState<CartState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getCart()
      .then((next) => {
        if (active) setCart(next);
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Could not load cart.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function mutate(action: () => Promise<CartState>) {
    setError("");
    try {
      setCart(await action());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update cart.");
    }
  }

  if (loading) {
    return (
      <main className="shell cart-page">
        <p>Loading cart...</p>
      </main>
    );
  }

  if (!cart || cart.items.length === 0) {
    return (
      <main className="shell cart-page">
        <div className="empty-state cart-empty">
          <p className="eyebrow">Your cart</p>
          <h1>Your cart is empty</h1>
          <p>Add an eligible product offer to start shopping.</p>
          <Link href="/search">Continue shopping</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="shell cart-page">
      <div className="cart-heading">
        <div>
          <p className="eyebrow">Your cart</p>
          <h1>Shopping cart</h1>
        </div>
        <button type="button" className="text-button" onClick={() => void mutate(clearCart)}>
          Clear cart
        </button>
      </div>
      {error && <p className="cart-error" role="alert">{error}</p>}
      <div className="cart-layout">
        <section className="cart-items" aria-label="Cart items">
          {cart.items.map((item) => (
            <article className="cart-item" key={item.id}>
              {item.product?.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.product.imageUrl} alt={item.product.name} />
              ) : (
                <div className="image-placeholder"><span>SP</span></div>
              )}
              <div className="cart-item-details">
                {item.product ? (
                  <Link href={`/products/${encodeURIComponent(item.product.slug)}`}>
                    <h2>{item.product.name}</h2>
                  </Link>
                ) : (
                  <h2>Unavailable item</h2>
                )}
                {item.store && <p className="cart-store">Sold by {item.store.name}</p>}
                {item.variant && (
                  <p className="cart-variant">
                    {item.variant.options.map(({ variation, option }) =>
                      `${variation.name}: ${option.label}`,
                    ).join(" · ")}
                  </p>
                )}
                {item.validationIssues.length > 0 && (
                  <div className="cart-warnings">
                    {item.validationIssues.map((issue) => <p key={issue}>{issue}</p>)}
                  </div>
                )}
                {item.priceChanged && (
                  <p className="cart-warning">The price changed from the price previously shown.</p>
                )}
              </div>
              <div className="cart-item-controls">
                <strong>{formatKobo(item.currentUnitPriceKobo)}</strong>
                {item.listingVariantId && (
                  <label>
                    Quantity
                    <input
                      type="number"
                      min="1"
                      max="1000"
                      value={item.quantity}
                      onChange={(event) =>
                        void mutate(() =>
                          updateCartItem(
                            item.id,
                            Math.max(1, Math.min(1000, Number(event.target.value) || 1)),
                          ),
                        )
                      }
                    />
                  </label>
                )}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    if (item.listingVariantId) {
                      void mutate(() => removeCartItem(item.id));
                    } else {
                      void mutate(() => removeCartItem(item.id));
                    }
                  }}
                >
                  Remove
                </button>
              </div>
            </article>
          ))}
        </section>
        <aside className="cart-summary">
          <h2>Order summary</h2>
          <div><span>Items</span><strong>{cart.itemCount}</strong></div>
          <div><span>Subtotal</span><strong>{formatKobo(cart.subtotalKobo)}</strong></div>
          <Link href="/checkout" className="checkout-button">Proceed to checkout</Link>
          <Link href="/search">Continue shopping</Link>
        </aside>
      </div>
    </main>
  );
}

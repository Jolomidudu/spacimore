"use client";

import { useEffect, useState } from "react";
import { getCart } from "@/lib/cart-client";

export function CartCount() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const cart = await getCart();
        if (active) setCount(cart.itemCount);
      } catch {
        if (active) setCount(0);
      }
    }
    void refresh();
    window.addEventListener("spacimore-cart-updated", refresh);
    return () => {
      active = false;
      window.removeEventListener("spacimore-cart-updated", refresh);
    };
  }, []);

  return <span className="cart-count">{count}</span>;
}

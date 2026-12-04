import { authenticatedJsonRequest, getAuthenticatedUser } from "./auth-client";

export interface CartLine {
  id: string;
  listingVariantId: string | null;
  quantity: number;
  currentUnitPriceKobo: string;
  lineTotalKobo: string;
  priceChanged: boolean;
  availabilityStatus: "AVAILABLE" | "QUANTITY_UNAVAILABLE" | "OUT_OF_STOCK" | "UNAVAILABLE";
  validationIssues: string[];
  product: {
    id: string;
    name: string;
    slug: string;
    imageUrl: string | null;
  } | null;
  variant: {
    id: string;
    options: Array<{
      variation: { code: string; name: string };
      option: { code: string; label: string };
    }>;
  } | null;
  store: { id: string; name: string; slug: string } | null;
  listing: { id: string; title: string | null } | null;
}

export interface CartState {
  id: string;
  status: "ACTIVE";
  itemCount: number;
  subtotalKobo: string;
  items: CartLine[];
}

export interface GuestCartLine {
  listingVariantId: string;
  quantity: number;
}

const GUEST_CART_KEY = "spacimore_guest_cart";

export function readGuestCart(): GuestCartLine[] {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(window.localStorage.getItem(GUEST_CART_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter(
      (item): item is GuestCartLine =>
        item &&
        typeof item.listingVariantId === "string" &&
        Number.isInteger(item.quantity) &&
        item.quantity > 0,
    ).slice(0, 200);
  } catch {
    return [];
  }
}

export function clearGuestCart() {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(GUEST_CART_KEY);
    window.dispatchEvent(new Event("spacimore-cart-updated"));
  }
}

function writeGuestCart(items: GuestCartLine[]) {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
    window.dispatchEvent(new Event("spacimore-cart-updated"));
  }
}

export async function isAuthenticated() {
  try {
    await getAuthenticatedUser();
    return true;
  } catch {
    return false;
  }
}

export async function getCart(): Promise<CartState> {
  if (await isAuthenticated()) {
    return authenticatedJsonRequest<CartState>("/cart");
  }
  const items = readGuestCart();
  return authenticatedGuestValidation(items);
}

export async function addCartItem(listingVariantId: string, quantity: number) {
  if (await isAuthenticated()) {
    return authenticatedJsonRequest<CartState>("/cart/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listingVariantId, quantity }),
    });
  }
  const items = readGuestCart();
  const existing = items.find((item) => item.listingVariantId === listingVariantId);
  const next = existing
    ? items.map((item) =>
        item.listingVariantId === listingVariantId
          ? { ...item, quantity: item.quantity + quantity }
          : item,
      )
    : [...items, { listingVariantId, quantity }];
  writeGuestCart(next);
  return authenticatedGuestValidation(next);
}

export async function updateCartItem(itemId: string, quantity: number) {
  if (await isAuthenticated()) {
    return authenticatedJsonRequest<CartState>(`/cart/items/${encodeURIComponent(itemId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quantity }),
    });
  }
  const items = readGuestCart();
  writeGuestCart(
    items.map((item) =>
      item.listingVariantId === itemId ? { ...item, quantity } : item,
    ),
  );
  return getCart();
}

export async function removeCartItem(itemId: string) {
  if (await isAuthenticated()) {
    return authenticatedJsonRequest<CartState>(`/cart/items/${encodeURIComponent(itemId)}`, {
      method: "DELETE",
    });
  }
  writeGuestCart(readGuestCart().filter((item) => item.listingVariantId !== itemId));
  return getCart();
}

export async function clearCart() {
  if (await isAuthenticated()) {
    return authenticatedJsonRequest<CartState>("/cart", { method: "DELETE" });
  }
  clearGuestCart();
  return authenticatedGuestValidation([]);
}

export async function syncGuestCartAfterLogin() {
  const items = readGuestCart();
  if (items.length === 0) return getCart();
  const cart = await authenticatedJsonRequest<CartState>("/cart/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
  clearGuestCart();
  return cart;
}

async function authenticatedGuestValidation(items: GuestCartLine[]) {
  if (items.length === 0) {
    return {
      id: "guest",
      status: "ACTIVE" as const,
      itemCount: 0,
      subtotalKobo: "0",
      items: [],
    };
  }
  const baseUrl =
    process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001";
  const response = await fetch(`${baseUrl}/api/v1/cart/guest/validate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
  if (!response.ok) {
    throw new Error("The guest cart could not be validated.");
  }
  return (await response.json()) as CartState;
}

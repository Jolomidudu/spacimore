import { authenticatedJsonRequest } from "./auth-client";
import type { CartState } from "./cart-client";
import type { CustomerAddress } from "./addresses-client";

export interface CheckoutState {
  cart: CartState;
  addresses: CustomerAddress[];
  selectedAddressId: string | null;
  deliveryFeeKobo: string;
  deliveryFeeSupported: boolean;
  deliveryFeeMessage: string;
  reservationMinutes: number;
}

export interface CheckoutValidation {
  valid: boolean;
  address: CustomerAddress;
  subtotalKobo: string;
  deliveryFeeKobo: string;
  totalPayableKobo: string;
  issues: string[];
  priceChanges: Array<{
    listingVariantId: string;
    previousUnitPriceKobo: string;
    currentUnitPriceKobo: string;
  }>;
  reservationExpiresAfterMinutes: number;
}

export interface CheckoutOrder {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  currency: "NGN";
  subtotalKobo: string;
  deliveryFeeKobo: string;
  totalPayableKobo: string;
  reservationExpiresAt: string | null;
  confirmedAt?: string | null;
  cancelledAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  addressSnapshot: {
    recipientName: string;
    recipientPhone: string;
    label: string;
    customLabel: string | null;
    state: string;
    city: string;
    lga: string;
    neighborhood: string | null;
    streetAddress: string;
    buildingDetails: string | null;
    landmark: string | null;
    deliveryInstructions: string | null;
  };
  suborders: Array<{
    id: string;
    suborderNumber: string;
    status: string;
    subtotalKobo: string;
    store: { id: string; name: string; slug: string };
    vendor: { id: string; displayName: string };
    logistics: null | {
      id?: string;
      shipmentNumber?: string;
      status: string;
      pickupStatus: string;
      deliveryStatus: string;
      trackingReference: string | null;
      logisticsProviderName?: string | null;
      pickupScheduledAt: string | null;
      pickupConfirmedAt: string | null;
      dispatchedAt?: string | null;
      inTransitAt?: string | null;
      outForDeliveryAt?: string | null;
      deliveredAt: string | null;
      deliveryFailedAt?: string | null;
      deliveryFailureReason: string | null;
      events: Array<{ eventType: string; occurredAt: string; trackingReference: string | null }>;
    };
    items: Array<{
      id: string;
      productName: string;
      productSlug?: string;
      listingTitle: string | null;
      listingVariantId?: string;
      catalogProductId?: string;
      catalogVariantId?: string | null;
      variantDescription: unknown;
      vendorSku?: string | null;
      quantity: number;
      unitPriceKobo: string;
      lineTotalKobo: string;
      imageObjectKey?: string | null;
    }>;
  }>;
  paymentHistory?: Array<{
    id: string;
    provider: string;
    amountKobo: string;
    currency: string;
    status: string;
    initiatedAt: string;
    verifiedAt: string | null;
    failedAt: string | null;
  }>;
}

export function getCheckout() {
  return authenticatedJsonRequest<CheckoutState>("/checkout");
}

export function validateCheckout(addressId: string) {
  return authenticatedJsonRequest<CheckoutValidation>("/checkout/validate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ addressId, idempotencyKey: "checkout-view-0001" }),
  });
}

export function createCheckoutOrder(addressId: string, idempotencyKey: string) {
  return authenticatedJsonRequest<CheckoutOrder>("/checkout/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ addressId, idempotencyKey }),
  });
}

export interface OrderListItem {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  fulfilmentStatuses: string[];
  totalPayableKobo: string;
  currency: "NGN";
  itemCount: number;
  suborderCount: number;
  createdAt: string;
}

export interface OrderList {
  items: OrderListItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export function listOrders(page = 1, pageSize = 20) {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  return authenticatedJsonRequest<OrderList>(`/orders?${query.toString()}`);
}

export function getOrder(orderId: string) {
  return authenticatedJsonRequest<CheckoutOrder>(`/orders/${encodeURIComponent(orderId)}`);
}

export interface PaymentAttempt {
  id: string;
  orderId: string;
  reference: string;
  providerTransactionId: string | null;
  amountKobo: string;
  currency: "NGN";
  status: string;
  authorizationUrl: string | null;
  initiatedAt: string;
  verifiedAt: string | null;
  failedAt: string | null;
}

export function initializeOrderPayment(orderId: string) {
  return authenticatedJsonRequest<PaymentAttempt>(
    `/payments/orders/${encodeURIComponent(orderId)}/initialize`,
    { method: "POST" },
  );
}

export function verifyOrderPayment(reference: string) {
  return authenticatedJsonRequest<PaymentAttempt>(
    `/payments/verify/${encodeURIComponent(reference)}`,
  );
}

export function getOrderPayments(orderId: string) {
  return authenticatedJsonRequest<PaymentAttempt[]>(
    `/payments/orders/${encodeURIComponent(orderId)}`,
  );
}

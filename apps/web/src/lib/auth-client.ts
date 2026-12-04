const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001";

let accessToken: string | undefined;

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  emailVerifiedAt: string | null;
  status: "ACTIVE" | "SUSPENDED" | "DISABLED";
  createdAt: string;
  updatedAt: string;
  roles: string[];
  permissions: string[];
}

export interface AdminOrderListItem {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  fulfilmentStatuses: string[];
  currency: string;
  totalPayableKobo: string;
  customer: { id: string; email: string };
  itemCount: number;
  suborderCount: number;
  createdAt: string;
}

export interface AdminOrderListResult {
  items: AdminOrderListItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface AdminOrderDetail {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  currency: string;
  totals: {
    subtotalKobo: string;
    deliveryFeeKobo: string;
    totalPayableKobo: string;
  };
  reservationExpiresAt: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  customer: { id: string; email: string; status: string; createdAt: string };
  deliveryAddress: {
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
    createdAt: string;
    updatedAt: string;
    vendor: { id: string; displayName: string };
    store: { id: string; name: string; slug: string };
    items: Array<{
      id: string;
      productName: string;
      productSlug: string;
      listingTitle: string | null;
      variantDescription: unknown;
      vendorSku: string | null;
      imageObjectKey: string | null;
      quantity: number;
      unitPriceKobo: string;
      lineTotalKobo: string;
    }>;
    shipment: {
      id: string;
      shipmentNumber: string;
      status: string;
      pickupStatus: string;
      deliveryStatus: string;
      trackingReference: string | null;
      logisticsProviderName: string | null;
      pickupScheduledAt: string | null;
      pickupConfirmedAt: string | null;
      dispatchedAt: string | null;
      inTransitAt: string | null;
      outForDeliveryAt: string | null;
      deliveredAt: string | null;
      deliveryFailedAt: string | null;
      deliveryFailureReason: string | null;
      exceptionNote: string | null;
      recipientName: string | null;
      events: Array<{
        id: string;
        eventType: string;
        occurredAt: string;
        notes: string | null;
        trackingReference: string | null;
      }>;
    } | null;
  }>;
  paymentHistory: Array<{
    id: string;
    provider: string;
    providerReference: string;
    internalReference: string;
    providerTransactionId: string | null;
    amountKobo: string;
    currency: string;
    status: string;
    initiatedAt: string;
    verifiedAt: string | null;
    failedAt: string | null;
    events: Array<{
      id: string;
      eventType: string | null;
      status: string;
      receivedAt: string;
      processedAt: string | null;
      errorCode: string | null;
    }>;
  }>;
  paymentDiscrepancies: Array<{
    id: string;
    reasonCode: string;
    status: string;
    detectedAt: string;
    resolvedAt: string | null;
  }>;
  refundHistory: Array<{
    id: string;
    refundNumber: string;
    suborderId: string | null;
    orderItemId: string | null;
    amountKobo: string;
    currency: string;
    reasonCode: string;
    reason: string;
    status: string;
    internalReference: string;
    providerReference: string | null;
    providerTransactionId: string | null;
    requestedAt: string;
    paymentAttempt: { providerReference: string; provider: string };
    events: Array<{
      id: string;
      eventType: string;
      fromStatus: string | null;
      toStatus: string;
      actorType: string;
      occurredAt: string;
    }>;
  }>;
  activity: Array<{
    id: string;
    action: string;
    targetType: string;
    targetId: string | null;
    outcome: string;
    occurredAt: string;
    actorEmail: string | null;
  }>;
}

async function request(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }
  return fetch(`${API_BASE_URL}/api/v1${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
}

async function jsonRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await request(path, init);
  if (!response.ok) {
    let message = "The request could not be completed.";
    try {
      const body = (await response.json()) as { message?: string | string[] };
      if (typeof body.message === "string") message = body.message;
      if (Array.isArray(body.message) && body.message.length) {
        message = body.message.join(", ");
      }
    } catch {
      // Keep the generic response message.
    }
    throw new ApiError(message, response.status);
  }
  return (await response.json()) as T;
}

export function authenticatedJsonRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  return jsonRequest<T>(path, init);
}

export function hasPermission(
  user: AuthenticatedUser | null,
  permission: string,
) {
  return Boolean(
    user?.permissions.includes("*") ||
      user?.permissions.includes(permission),
  );
}

export async function login(email: string, password: string) {
  const result = await jsonRequest<{ accessToken: string }>("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  accessToken = result.accessToken;
  return result;
}

export function register(email: string, password: string) {
  return jsonRequest<{ message: string }>("/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

export function verifyEmail(token: string) {
  return jsonRequest<{ message: string }>("/auth/verify-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
}

export function resendVerification(email: string) {
  return jsonRequest<{ message: string }>("/auth/resend-verification", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
}

export async function refreshAccessToken() {
  const response = await request("/auth/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  if (!response.ok) {
    accessToken = undefined;
    throw new Error("Refresh failed.");
  }
  const result = (await response.json()) as { accessToken: string };
  accessToken = result.accessToken;
  return result;
}

export async function logout() {
  const response = await request("/auth/logout", { method: "POST" });
  accessToken = undefined;
  if (!response.ok) throw new Error("Logout failed.");
}

export async function logoutAll() {
  const response = await request("/auth/logout-all", { method: "POST" });
  accessToken = undefined;
  if (!response.ok) throw new Error("Logout failed.");
}

export interface VendorStore {
  id: string;
  name: string;
  status: string;
  [key: string]: unknown;
}

export interface VendorShipmentProgress {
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
  events?: Array<{
    eventType: string;
    occurredAt: string;
    trackingReference: string | null;
  }>;
}

export interface VendorOrderListItem {
  id: string;
  suborderNumber: string;
  status: string;
  paymentStatus: string;
  parentOrderId: string;
  parentOrderNumber: string;
  currency: string;
  createdAt: string;
  subtotalKobo: string;
  productCount: number;
  quantity: number;
  logistics: VendorShipmentProgress | null;
}

export interface VendorOrderListResult {
  items: VendorOrderListItem[];
  metrics: {
    totalOrders: number;
    awaitingProcessing: number;
    processing: number;
    readyForDispatch: number;
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface VendorOrderDetail {
  id: string;
  storeId: string;
  suborderNumber: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  parentOrder: {
    id: string;
    orderNumber: string;
    status: string;
    paymentStatus: string;
  };
  subtotalKobo: string;
  currency: string;
  logistics: VendorShipmentProgress | null;
  customer: {
    recipientName: string;
    recipientPhone: string;
    address: {
      state: string;
      city: string;
      lga: string;
      neighborhood: string | null;
      streetAddress: string;
      buildingDetails: string | null;
      landmark: string | null;
      deliveryInstructions: string | null;
    };
  };
  items: Array<{
    id: string;
    productName: string;
    listingTitle: string | null;
    variantDescription: unknown;
    vendorSku: string | null;
    quantity: number;
    unitPriceKobo: string;
    lineTotalKobo: string;
  }>;
  history: Array<{
    action: string;
    statusTransition: Record<string, unknown> | null;
    occurredAt: string;
    outcome: string;
  }>;
}

export async function getAuthenticatedUser() {
  return jsonRequest<AuthenticatedUser>("/auth/me");
}

export function listAdminOrders(
  options: Record<string, string | number | undefined> = {},
) {
  const query = new URLSearchParams();
  Object.entries(options).forEach(([key, value]) => {
    if (value !== undefined && value !== "") query.set(key, String(value));
  });
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return jsonRequest<AdminOrderListResult>(`/admin/orders${suffix}`);
}

export function getAdminOrder(orderId: string) {
  return jsonRequest<AdminOrderDetail>(
    `/admin/orders/${encodeURIComponent(orderId)}`,
  );
}

export async function getVendorProfile() {
  return jsonRequest<Record<string, unknown> | null>("/vendors/me");
}

export async function getVendorApplication() {
  return jsonRequest<Record<string, unknown> | null>(
    "/vendors/applications/me",
  );
}

export async function submitVendorApplication(
  application: Record<string, unknown>,
) {
  return jsonRequest<Record<string, unknown>>("/vendors/applications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(application),
  });
}

export async function listVendorStores() {
  return jsonRequest<VendorStore[]>("/vendors/stores");
}

export async function listVendorOrders(
  storeId: string,
  options: { page?: number; pageSize?: number; status?: string; search?: string } = {},
) {
  const query = new URLSearchParams();
  if (options.page) query.set("page", String(options.page));
  if (options.pageSize) query.set("pageSize", String(options.pageSize));
  if (options.status) query.set("status", options.status);
  if (options.search) query.set("search", options.search);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return jsonRequest<VendorOrderListResult>(
    `/vendors/stores/${encodeURIComponent(storeId)}/orders${suffix}`,
  );
}

export function getVendorOrder(storeId: string, vendorOrderId: string) {
  return jsonRequest<VendorOrderDetail>(
    `/vendors/stores/${encodeURIComponent(storeId)}/orders/${encodeURIComponent(vendorOrderId)}`,
  );
}

export function getVendorOrderById(vendorOrderId: string) {
  return jsonRequest<VendorOrderDetail>(
    `/vendors/orders/${encodeURIComponent(vendorOrderId)}`,
  );
}

export function beginVendorOrderProcessing(storeId: string, vendorOrderId: string) {
  return jsonRequest<Record<string, unknown>>(
    `/vendors/stores/${encodeURIComponent(storeId)}/orders/${encodeURIComponent(vendorOrderId)}/process`,
    { method: "POST" },
  );
}

export function markVendorOrderReady(storeId: string, vendorOrderId: string) {
  return jsonRequest<Record<string, unknown>>(
    `/vendors/stores/${encodeURIComponent(storeId)}/orders/${encodeURIComponent(vendorOrderId)}/ready-for-dispatch`,
    { method: "POST" },
  );
}

export function listLogisticsShipments(options: Record<string, string | number | undefined> = {}) {
  const query = new URLSearchParams();
  Object.entries(options).forEach(([key, value]) => {
    if (value !== undefined && value !== "") query.set(key, String(value));
  });
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return jsonRequest<LogisticsShipmentListResult>(`/admin/logistics/shipments${suffix}`);
}

export interface LogisticsShipment {
  id: string;
  shipmentNumber: string;
  status: string;
  pickupStatus: string;
  deliveryStatus: string;
  trackingReference: string | null;
  logisticsProviderName: string | null;
  assignedTo: { id: string } | null;
  pickupScheduledAt: string | null;
  pickupConfirmedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  suborder: {
    id: string;
    suborderNumber: string;
    status: string;
    store: { id: string; name: string; slug: string };
    vendor: { id: string; displayName: string } | null;
    parentOrder: { id: string; orderNumber: string; status: string };
  };
}

export interface LogisticsShipmentEvent {
  id: string;
  eventType: string;
  occurredAt: string;
  notes: string | null;
  trackingReference: string | null;
  reattemptAt: string | null;
}

export interface LogisticsShipmentDetail extends LogisticsShipment {
  updatedAt?: string;
  assignedAt?: string | null;
  pickupFailedAt?: string | null;
  pickupNotes?: string | null;
  dispatchedAt?: string | null;
  inTransitAt?: string | null;
  outForDeliveryAt?: string | null;
  deliveryFailedAt?: string | null;
  deliveryFailureReason?: string | null;
  exceptionNote?: string | null;
  recipientName?: string | null;
  deliveryConfirmationReference?: string | null;
  deliveryInformation: {
    recipientName: string | null;
    recipientPhone: string | null;
    streetAddress: string | null;
    buildingDetails: string | null;
    neighborhood: string | null;
    city: string | null;
    lga: string | null;
    state: string | null;
    landmark: string | null;
    deliveryInstructions: string | null;
  };
  events: LogisticsShipmentEvent[];
}

export interface LogisticsShipmentListResult {
  items: LogisticsShipment[];
  metrics: Record<string, number>;
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export function getLogisticsShipment(shipmentId: string) {
  return jsonRequest<LogisticsShipmentDetail>(
    `/admin/logistics/shipments/${encodeURIComponent(shipmentId)}`,
  );
}

export function updateLogisticsShipment(
  shipmentId: string,
  action: "schedule-pickup" | "confirm-pickup" | "fail-pickup" | "assign" | "reassign" | "dispatch" | "out-for-delivery" | "complete-delivery" | "fail-delivery" | "exception",
  body: Record<string, unknown> = {},
) {
  return jsonRequest<LogisticsShipmentDetail>(
    `/admin/logistics/shipments/${encodeURIComponent(shipmentId)}/${action}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
}

export function getFinanceDashboard() {
  return jsonRequest<{
    metrics: Record<string, number | string>;
    recentRuns: Record<string, unknown>[];
  }>("/admin/finance/dashboard");
}

export function listFinanceRefunds(options: Record<string, string | number | undefined> = {}) {
  const query = new URLSearchParams();
  Object.entries(options).forEach(([key, value]) => {
    if (value !== undefined && value !== "") query.set(key, String(value));
  });
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return jsonRequest<{
    items: Record<string, unknown>[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/admin/finance/refunds${suffix}`);
}

export function getFinanceRefund(refundId: string) {
  return jsonRequest<Record<string, unknown>>(`/admin/finance/refunds/${refundId}`);
}

export function createFinanceRefund(body: Record<string, unknown>) {
  return jsonRequest<Record<string, unknown>>("/admin/finance/refunds", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function updateFinanceRefund(
  refundId: string,
  action: "review" | "approve" | "reject" | "process" | "cancel",
  body: Record<string, unknown> = {},
) {
  return jsonRequest<Record<string, unknown>>(
    `/admin/finance/refunds/${refundId}/${action}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
}

export function listReconciliationRuns(page = 1, pageSize = 20) {
  return jsonRequest<{
    items: Record<string, unknown>[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/admin/finance/reconciliation/runs?page=${page}&pageSize=${pageSize}`);
}

export function getReconciliationRun(runId: string) {
  return jsonRequest<Record<string, unknown>>(`/admin/finance/reconciliation/runs/${runId}`);
}

export function getVendorFinanceSummary(storeId: string) {
  return jsonRequest<Record<string, string>>(`/vendors/stores/${storeId}/finance/summary`);
}

export function listVendorFinanceLedger(storeId: string, page = 1, pageSize = 20) {
  return jsonRequest<{
    items: Record<string, unknown>[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/vendors/stores/${storeId}/finance/ledger?page=${page}&pageSize=${pageSize}`);
}

export function listVendorFinanceSettlements(storeId: string, page = 1, pageSize = 20) {
  return jsonRequest<{
    items: Record<string, unknown>[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/vendors/stores/${storeId}/finance/settlements?page=${page}&pageSize=${pageSize}`);
}

export function listVendorFinancePayouts(storeId: string, page = 1, pageSize = 20) {
  return jsonRequest<{
    items: Record<string, unknown>[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/vendors/stores/${storeId}/finance/payouts?page=${page}&pageSize=${pageSize}`);
}

export function getSettlementDashboard() {
  return jsonRequest<{
    metrics: Record<string, unknown>;
    recentSettlements: Record<string, unknown>[];
    recentPayouts: Record<string, unknown>[];
  }>("/admin/finance/settlements/dashboard");
}

export function runReconciliation() {
  return jsonRequest<Record<string, unknown>>("/admin/finance/reconciliation/run", { method: "POST" });
}

export function listReconciliationDiscrepancies(options: Record<string, string | number | undefined> = {}) {
  const query = new URLSearchParams();
  Object.entries(options).forEach(([key, value]) => {
    if (value !== undefined && value !== "") query.set(key, String(value));
  });
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return jsonRequest<{
    items: Record<string, unknown>[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/admin/finance/reconciliation/discrepancies${suffix}`);
}

export function resolveReconciliationDiscrepancy(
  discrepancyId: string,
  status: "RESOLVED" | "IGNORED",
  resolutionNotes: string,
) {
  return jsonRequest<Record<string, unknown>>(
    `/admin/finance/reconciliation/discrepancies/${discrepancyId}/resolve`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, resolutionNotes }) },
  );
}

export async function createVendorStore(store: Record<string, unknown>) {
  return jsonRequest<Record<string, unknown>>("/vendors/stores", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(store),
  });
}

export async function getVendorStore(storeId: string) {
  return jsonRequest<Record<string, unknown>>(`/vendors/stores/${storeId}`);
}

export async function updateVendorStore(
  storeId: string,
  store: Record<string, unknown>,
) {
  return jsonRequest<Record<string, unknown>>(`/vendors/stores/${storeId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(store),
  });
}

export async function listAdminApplications(status?: string) {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  return jsonRequest<{ items: Record<string, unknown>[]; total: number }>(
    `/admin/vendor-applications${query}`,
  );
}

export async function getAdminApplication(applicationId: string) {
  return jsonRequest<Record<string, unknown>>(
    `/admin/vendor-applications/${applicationId}`,
  );
}

export async function reviewAdminApplication(
  applicationId: string,
  action: "start-review" | "approve" | "reject" | "request-information",
  note?: string,
) {
  return jsonRequest<Record<string, unknown>>(
    `/admin/vendor-applications/${applicationId}/${action}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: action === "start-review" ? undefined : JSON.stringify({ note }),
    },
  );
}

export async function listAdminVendors(status?: string) {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  return jsonRequest<{ items: Record<string, unknown>[]; total: number }>(
    `/admin/vendors${query}`,
  );
}

export async function listAdminStores() {
  return jsonRequest<{ items: Record<string, unknown>[]; total: number }>(
    "/admin/stores",
  );
}

export async function updateAdminStoreStatus(
  storeId: string,
  status: "ACTIVE" | "INACTIVE" | "SUSPENDED",
) {
  return jsonRequest<Record<string, unknown>>(`/admin/stores/${storeId}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
}

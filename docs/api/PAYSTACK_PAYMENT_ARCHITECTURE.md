# Paystack Payment Architecture

## Scope

Phase 3.4 adds verified customer payment collection for existing marketplace
orders only. It does not add refunds, payouts, splits, settlements, escrow,
fulfilment, logistics, or ledger postings.

## Models

- `PaymentAttempt` stores one provider attempt for one parent order and customer.
  It records the generated internal/provider reference, NGN amount in kobo,
  lifecycle status, authorization URL, Paystack transaction ID, timestamps,
  and sanitized provider metadata.
- `PaymentWebhookEvent` records signed webhook deliveries for deduplication.
  It stores a payload hash, signature result, event/reference association,
  processing outcome, and timestamps; it never stores the complete payload or
  provider secret.
- `PaymentDiscrepancy` records amount, currency, reference, or duplicate-success
  mismatch evidence for reconciliation review.

Existing `MarketplaceOrder.paymentStatus` remains the aggregate
`UNPAID/PENDING/PAID/FAILED` state. Existing order and suborder status enums
control order lifecycle.

## Lifecycle

Payment attempts use `INITIATED`, `PENDING`, `SUCCESS`, `FAILED`,
`ABANDONED`, `EXPIRED`, and `REVERSED`. Provider calls happen outside database
transactions. A failed provider initialization creates a failed retryable
attempt without an authorization URL. An existing pending attempt is reused
for duplicate initialization. Expired reservations cancel the unpaid order,
expire pending attempts, and release active reservations.

## Initialization

`POST /api/v1/payments/orders/:orderId/initialize` requires authentication and
ownership. The API rechecks `PENDING_PAYMENT`, unpaid/failed aggregate state,
NGN currency, active reservations, and reservation expiry. It derives the
amount from `totalPayableKobo` and generates a server-only `SPM_` reference.
Paystack receives the reference and safe order/attempt metadata.

## Verification

`GET /api/v1/payments/verify/:reference` requires ownership and independently
calls Paystack. The response must match the stored reference, NGN currency,
and exact kobo amount. Pending or failed statuses remain pending/failed.
Browser return pages call this endpoint; redirects alone never confirm orders.

## Webhooks

`POST /api/v1/payments/paystack/webhook` is public but signature-protected.
The Express application preserves the raw body and the API verifies
`x-paystack-signature` using HMAC-SHA512 and the Paystack secret.

Webhook event keys are payload-hash/reference-based and unique. Replayed
deliveries are deduplicated. Signed webhooks still trigger provider
verification before reconciliation; webhook metadata is not authoritative.

## Reconciliation

A serialized database transaction safely records success, confirms the parent
order, confirms all awaiting-payment vendor suborders, consumes active
reservations, records inventory movements, and appends audit events.
Conditional order updates prevent stale or unrelated state from being confirmed.
Mismatches and repeated successful payments create open discrepancy records
instead of forcing paid state.

## Reservation Expiry

The server worker polls every configured interval. It finds expired unpaid
orders and rechecks successful payment, order lifecycle, payment lifecycle,
reservation state, and expiry under serializable transactions. It releases
only active reservations and records idempotent `RELEASE` movements.
The worker protects any order with a successful attempt. Expired unpaid orders
become `CANCELLED/FAILED`; customers must recreate checkout rather than retry
on expired stock.

## Configuration

- `PAYSTACK_SECRET_KEY`: required server secret.
- `PAYSTACK_PUBLIC_KEY`: optional public metadata only.
- `PAYSTACK_API_BASE_URL`: HTTPS Paystack API base; defaults to
  `https://api.paystack.co`.
- `PAYSTACK_CALLBACK_URL`: optional HTTPS/HTTP callback URL.
- `PAYMENT_RESERVATION_POLL_INTERVAL_MS`: worker interval, minimum 10 seconds.

Never add the secret key to `NEXT_PUBLIC_*` variables or browser code.

## Audit and Security

Payment initiation, verification, webhook, reconciliation, discrepancy,
confirmation, and expiry events use the existing append-only audit service.
Audit metadata is minimized and never includes secret keys or full provider
payloads.

## Testing Boundary

Automated tests use mocked provider calls and test-only configuration. The
repository does not execute migrations or connect to a live/staging database
for this phase. Real payments and live credentials must not be used.

# Phase 4.0-B marketplace end-to-end test plan

## Scope

This plan covers customer checkout and inventory integrity only:

- cart-to-checkout revalidation;
- address and price authority;
- multi-store vendor grouping;
- parent order, suborder, item and address snapshots;
- checkout idempotency and concurrent reuse;
- inventory reservation, release and consumption;
- transaction rollback;
- customer, vendor and inventory authorization.

It does not establish a new delivery, pricing, refund or fulfilment policy.

## Existing implementation coverage

- Checkout and cart are isolated service tests with mocked Prisma operations.
- Inventory and vendor authorization use isolated service/controller tests.
- Paystack and webhook behavior use mocked provider and transaction adapters.
- Database-dependent suites require an explicitly isolated PostgreSQL database.

## Required assertions

1. One parent order is created for a cart spanning multiple stores.
2. Exactly one suborder is created per store/vendor and items remain assigned
   to the correct suborder.
3. Product, listing, variant, quantity and price snapshots are immutable.
4. Address snapshots come from the customer's saved owned address.
5. Delivery remains zero under the current implementation; no new fee policy
   is inferred.
6. Invalid listings, variants, vendors, stores and quantities fail checkout.
7. Insufficient stock fails before parent/suborder/cart writes.
8. Checkout and cart mutations run inside the all-or-nothing transaction.
9. Reused checkout keys replay the original order or reject a mismatched
   address/payload.
10. User-row and inventory-balance locks prevent duplicate or oversold writes.
11. P2034 serialization conflicts return a retryable conflict response.
12. Expiry and payment confirmation consume or release reservations exactly once.

## PostgreSQL integration requirements

The isolated database must cover:

- concurrent same-key checkout requests;
- concurrent different-key requests for the same cart;
- concurrent checkout requests for one limited stock balance;
- user and inventory row-lock behavior;
- serializable transaction rollback;
- duplicate movement/reservation/idempotency constraints;
- expiry worker release during concurrent payment confirmation.

Do not connect this plan to development, staging or production databases.

## Phase 4.0-B1 execution

The real PostgreSQL suite is `apps/api/test/checkout.postgres.e2e-spec.ts`.
It requires `SPACIMORE_TEST_DATABASE=true` and
`ISOLATED_POSTGRES_TEST_DATABASE_URL`, with a loopback `_test` database.
The suite asserts persisted orders, suborders, items, reservations,
movements, balances, idempotency records, and cart state.

## Phase 4.0-C payment lifecycle integrity plan

Payment validation covers initialization, verification, Paystack webhook
processing, payment state transitions, payment/inventory races, and
payment-related idempotency.

Required assertions:

1. Initialization is customer-owned, server-amounted, NGN-currency constrained
   and replay-safe for an existing active attempt.
2. A provider initialization timeout or malformed response leaves the original
   attempt retryable and never marks the order paid.
3. Verification validates reference, amount, currency and status against the
   persisted attempt and does not trust client status.
4. Definitive failure or abandonment does not permanently block a later valid
   attempt against an otherwise unpaid, unexpired order.
5. Duplicate and concurrent verification cannot consume inventory or post
   ledger entries more than once.
6. Webhook signature validation uses the raw request body.
7. Duplicate webhook events and concurrent event creation are deduplicated.
8. Unknown references are ignored and webhook processing failures remain
   retryable rather than being acknowledged as successfully processed.
9. Payment confirmation and reservation expiry use serializable database
   transactions; an already-successful payment prevents expiry release.
10. Webhook/verification races converge through payment-attempt status and
    inventory reservation idempotency.

## Phase 4.0-C3 initialization retry, discrepancies and reconciliation

Required assertions:

1. Existing initialized attempts are replayed by authorization URL without a
    provider initialization call.
2. Attempts with no authorization URL are not reinitialized against Paystack.
    A later initialize request recovers only through provider verification.
3. HTTP timeout, network interruption and provider-response ambiguity leave
    the original reference recoverable and do not create a second attempt.
4. Definitive verification success, failure and unknown/pending outcomes are
    handled without downgrading confirmed attempts.
5. Mismatch discrepancy records are persisted outside the reconciliation
    transaction and repeated retries do not create duplicate open discrepancies.
6. Late success after cancellation/expiry, competing successful attempts and
    cross-attempt provider transaction IDs remain policy/schema gates, not
    automatically refund or reallocation behaviors.
7. A scheduled reconciliation worker must use bounded batches, backoff, age
    limits, safe provider verification, idempotent confirmation and audit state.

## Phase 4.0-C1 cross-process PostgreSQL plan

Database-backed race coverage must use separate Prisma connections and a
dedicated loopback database ending in `_test`.

Required C1 assertions:

1. Confirmation and expiry converge to consumed-or-expired reservation state.
2. Duplicate expiry workers produce one release movement.
3. Duplicate confirmation produces one success attempt, reservation consumption
   and sale movement.
4. Webhook and verification confirmation converge to one confirmed order.
5. Serializable conflicts are retried a bounded number of times.
6. Retry logic does not repeat external provider calls.

## Phase 4.0-C2 provider reconciliation and ambiguous outcomes

The current reconciliation entry points are authenticated customer
verification and signed Paystack webhooks. Both use the persisted attempt's
provider reference and verify against the provider; webhook payload status is
not trusted. There is no scheduled reconciliation worker.

Mock-provider coverage must verify:

1. Repeated pending verification leaves the attempt pending and does not
   consume reservations, confirm the order, or post vendor ledger entries.
2. A verification timeout leaves the existing attempt recoverable; a later
   verification of the same stable reference may confirm it without
   reinitializing payment.
3. Definitive failure remains distinct from timeout/unknown status and does
   not permanently fail an otherwise eligible order.
4. A successful attempt cannot regress to pending or failed from a stale
   provider response.
5. Reference, persisted amount, NGN currency, and provider transaction identity
   must match before confirmation. Duplicate references must not resolve to a
   different attempt or order.
6. Success after reservation expiry, cancellation, or creation of another
   attempt must follow an approved late/conflicting-payment policy. Until that
   policy exists, do not auto-confirm, reallocate inventory, or initiate a
   refund.
7. Duplicate worker, webhook, and verification races require separate
   PostgreSQL connections and assertions for one confirmation, one inventory
   consumption, and one ledger posting.

The real-database gate must use only a dedicated loopback `_test` database
validated by `SPACIMORE_TEST_DATABASE=true` and
`ISOLATED_POSTGRES_TEST_DATABASE_URL`. Never point it at development, staging,
production, or Neon. Do not apply migrations, synchronize schema, or clean
database contents as part of this phase without explicit authorization.

## Phase 4.0-C4 payment control verification and reconciliation readiness

Required C4 assertions:

1. Repository branch/status confirms `development` and unrelated work remains
   untouched. No migration, live credential, Neon, production or deployment
   action is part of the gate.
2. Official Paystack sources are recorded as fetched or inaccessible. No
   idempotency or global transaction-ID guarantee may be inferred when the
   official contract cannot be established.
3. Mocked initialization retry coverage proves authorization-URL replay,
   stable-reference verification recovery, no verification-triggered
   initialization, and preserved ambiguous-outcome state.
4. Late success after expiry/cancellation records reconciliation evidence and
   does not confirm the order, reallocate inventory or create a refund.
5. Competing success records the later successful attempt as an exception and
   does not confirm it, adjust inventory/ledger state or refund it.
6. A future reconciliation worker is bounded, provider-rate-limited,
   attempt-age-limited, backoff-based, database-concurrency-safe,
   recoverable after interruption and audit-visible.
7. Provider transaction-ID uniqueness is not proposed as a database invariant
   unless official Paystack evidence establishes global uniqueness.
8. PostgreSQL two-connection tests require a pre-existing disposable loopback
   `_test` database, explicit test flags, and two independent Prisma
   connections. They must cover duplicate transaction IDs, null values,
   rollback, discrepancy persistence and approved policy outcomes.

## Phase 4.0-D vendor order fulfilment integrity

Required assertions:

1. Vendor list/detail actions are store-scoped and owner/manager/member roles
   follow the existing read/write policy.
2. Revoked memberships, suspended/rejected vendors, and non-active stores
   cannot access or update fulfilment.
3. Cross-store suborder ID changes return not-found or forbidden without
   disclosing another store's data.
4. `CONFIRMED -> PROCESSING -> FULFILLED` is the only implemented vendor
   fulfilment transition chain; duplicate, completed, cancelled, unpaid and
   invalid transitions are rejected.
5. Conditional status updates and serializable transactions prevent concurrent
   duplicate fulfilment actions.
6. Parent status remains consistent: processing, partial fulfilment and full
   fulfilment are derived only from non-cancelled suborders.
7. Payment confirmation consumes inventory exactly once; vendor processing
   does not consume or create movements.
8. Fulfilled suborders receive independent manual logistics shipments; vendor
   actions do not change shipment or payment policy.
9. Customer order detail exposes parent/suborder/item/payment/logistics state;
   vendors receive only their suborder's fulfilment and delivery snapshot.
10. Admin order lifecycle visibility is permission-gated and must identify
    inconsistent states without exposing customer data beyond the existing
    operations policy.

Database-backed vendor races require an explicitly isolated loopback `_test`
database. No provisioning, migration or synchronization is authorized for this
phase. Live payment, Neon, staging and production access remain out of scope.

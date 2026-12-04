# Payout concurrency and financial integrity tests

## Scope

This validation covers the high-severity race in vendor settlement payout
processing. It does not claim that the full checkout-to-settlement marketplace
lifecycle or a live payout integration has been verified.

## Root cause and remediation

Previously, `processSettlement` committed a settlement transition and a payout
record with status `PENDING_APPROVAL`, then initiated the provider call. A
concurrent request could observe the settlement as `PROCESSING`, return that
same still-pending payout, and independently initiate a second payout.

Processing now conditionally claims the settlement only while its status is
`APPROVED`. The transaction changes it to `PROCESSING` and creates the sole
payout record with status `PROCESSING`, immutable amount and destination
reference, and stable `PAYOUT:<settlement-id>` idempotency key. A failed
conditional claim cannot invoke the provider. The existing unique
`VendorPayout.settlementId`, `VendorPayout.idempotencyKey`, and
`providerReference` constraints are retained; no schema change is needed.
Provider calls happen after the transaction commits.

The mock provider returns the same provider reference for repeated submissions
using the same key and rejects key reuse with a different amount or destination.
Successful, definitive-failure, and reconciliation state updates are
conditional so a late response cannot overwrite a completed or failed payout.

## Outcome handling

- Confirmed processing, completion, and rejection outcomes are persisted and
  audited. Confirmed completion also marks the settlement complete.
- Any exception during initiation is treated as ambiguous. The payout remains
  `PROCESSING`, its unresolved state is audited, and another process request
  cannot submit it again.
- Reconciliation uses the persisted idempotency key when the provider
  reference was not returned. A lookup without a confirmed result remains
  `PROCESSING`; it is not misclassified as a definitive failure.
- The schema allows one payout per settlement and there is no approved retry
  policy for a second logical payout attempt. Failed payouts are not blindly
  retried. Any retry policy must establish definitive provider failure and
  must be separately approved.
- The installed provider is mock-only. A production provider must supply
  reliable idempotent initiation and authoritative lookup by idempotency key
  (or an equivalent reconciliation contract). That provider behavior remains
  unverified.

## Regression coverage

The mocked service tests cover:

- Two concurrent requests while the first provider call is blocked.
- Five requests released from a synchronized approved-state read.
- Repeated requests during initiation, after initiation, after completion,
  after definitive failure, and concurrent duplicate requests.
- Stable provider idempotency and mismatch rejection for amount/destination.
- Provider timeout after mock acceptance, duplicate suppression, and
  reconciliation by idempotency key.
- Reconciliation of an earlier `PENDING_APPROVAL` payout without resubmitting
  it.
- Unknown lookup remains processing instead of becoming failed.
- Confirmed completion and prevention of later status regression.
- Definitive provider failure without an unapproved retry.
- Independent processing of different settlements.
- Approval and current ledger-entry eligibility/amount checks, payout
  amount/destination snapshot consistency,
  authorization permission enforcement, audit events, and no ledger writes
  during retries.

These are deterministic in-process tests with mocked provider and database
transaction behavior. They prove service orchestration, not PostgreSQL
transaction isolation, row-locking, unique constraints, or multi-process
behavior. Before relying on the database-level guarantee, run a separate
concurrency integration test against an explicitly isolated PostgreSQL test
database. Do not point that test at a development, staging, or production
database.

## Checkout inventory financial boundary

Checkout reserves inventory without changing on-hand stock or creating
settlement earnings. Payment confirmation later consumes the reservation,
records a sale, and posts commission/earnings ledger entries in the same
payment transaction. Reservation expiry cancels unpaid orders and releases
reserved quantity without changing on-hand stock.

Mocked checkout tests do not establish database-level oversell prevention.
An isolated PostgreSQL 18.6 test now confirms persisted concurrent
reservations cannot exceed available stock, successful orders correspond to
active reservations, movements match reservations, and failed transactions
leave no partial order or cart changes. Real reservation expiry/payment races
and live payment consumption remain separately gated; no live payment provider
was used.

## Results

See [Marketplace E2E results](./MARKETPLACE_E2E_RESULTS.md) for the exact
commands and test counts from the current validation run.

## Phase 4.0-C payment lifecycle integrity

The payment lifecycle is validated at service, webhook, authorization and
database-transaction boundaries. The tests use mocked Paystack responses and
do not initiate or verify real financial transactions.

Coverage includes:

- customer ownership and order eligibility for initialization;
- reuse of an existing initialized or pending attempt;
- server-derived kobo amount and NGN currency;
- reference, amount and currency mismatch discrepancies;
- failed and abandoned verification without permanent order failure;
- successful attempt idempotency;
- raw-body HMAC-SHA512 webhook signature handling;
- unknown, duplicate and concurrent webhook events;
- retry signaling for webhook processing failures;
- serializable payment confirmation and inventory consumption;
- expiry protection of successful payment attempts;
- vendor sale/commission ledger idempotency keys.

Confirmed remediations:

- Failed verification now leaves the order payable rather than setting it
  to permanent `FAILED`.
- Initialization is serialized by the marketplace-order row and reuses an
  active attempt.
- Provider initialization ambiguity remains retryable under the original
  attempt instead of creating a duplicate reference.
- Concurrent webhook event insertion handles `P2002` as duplicate.
- Processing failures retain `FAILED` event state and cause a retry response.

No schema, migration or live-provider change was made.

## Phase 4.0-C1 database concurrency evidence

Separate Prisma connections were used for payment confirmation,
verification/webhook races and duplicate expiry-worker execution.

Validated database outcomes include:

- one successful payment confirmation with one consumed reservation;
- one inventory sale movement and no duplicate release movement;
- exactly one expired reservation and release movement for duplicate expiry;
- valid confirmation or cancellation convergence for confirmation/expiry race;
- serializable P2034/40001 conflicts recovered with bounded three-attempt
  retries;
- no external provider call repeated by reconciliation or expiry retries.

This evidence remains mock-provider and isolated-database based. It does not
certify live Paystack behavior or deployed database availability.

## Phase 4.0-C2 payment reconciliation results

Mocked reconciliation tests now cover repeated pending status without
inventory/ledger effects, provider verification timeout followed by a later
success for the same reference, stale failure/pending results after success,
same-attempt provider transaction-ID mismatch rejection, and success rejected
for an already-cancelled order. A successful attempt is no longer downgraded
by an old provider response. A missing transaction ID in a later response
does not erase a previously stored ID.

The focused payment lifecycle/configuration run passed 14 tests. The final API
run excluding the unavailable PostgreSQL checkout suite passed 220 tests in
24 suites; two environment-gated suites and four tests were skipped. Typecheck,
lint, build, and Prisma validation passed.

No isolated C2 PostgreSQL database was available. The process did not connect
to the Neon URLs in the API environment, provision a database, apply or
synchronize schema, or clean data. The earlier C1 PostgreSQL evidence remains
historical C1 evidence and does not validate provider reconciliation workers
for C2.

### Open financial-integrity gates

- Initialization timeouts can leave an attempt without an authorization URL.
  A later initialization request can submit the same stable reference again;
  Paystack idempotency for this condition was not verified. Do not assume the
  second external initialization is safe.
- Late success after reservation expiry/cancellation and success from
  competing attempts need an approved operational policy. The tests reject
  success for an already-cancelled order but do not decide whether to refund,
  reallocate, or manually reconcile provider funds.
- The schema uniquely constrains provider references but not non-null provider
  transaction IDs. Application checks prevent a mismatch with the same
  attempt's stored transaction ID, but cannot serialize uniqueness across
  separate attempts. If Paystack's contract confirms global transaction-ID
  uniqueness, a nullable unique constraint/index is proposed; approval is
  required before changing schema or migrations. A conflict must abort
  confirmation, inventory consumption, and ledger posting. Tests should race
  two database connections using the same provider transaction ID across
  separate attempts/orders, then verify safe retry and null-ID behavior.
- Discrepancy creation followed by an exception in the same transaction rolls
  the discrepancy row back. Mismatch handling therefore lacks durable
  evidence; no P2 remediation was included in this phase.
- There is no scheduled reconciliation worker. Customer verification and
  webhook retry are the available recovery triggers.

No live provider, credentials, or financial transaction was used. The C2
validation does not establish production readiness.

## Phase 4.0-C3 payment exception and retry safety

The initialization recovery path now refuses to call Paystack initialization
again when an existing `INITIATED` or `PENDING` attempt has no authorization
URL. It queries provider verification for the stable persisted reference and
passes only that verified result through reconciliation. Existing attempts
with an authorization URL are replayed locally. A provider timeout in the
initialization call leaves the original attempt as `PENDING` for verification
recovery rather than creating a duplicate reference.

Official Paystack documentation could not be fetched during this phase
(HTTP 403), so no idempotency or global transaction-ID guarantee is asserted
from the implementation or reuse of a reference. The provider contract remains
an explicit verification gap.

Mismatch and duplicate-success discrepancy detection now runs in a separate
transaction before reconciliation confirmation. An open discrepancy with the
same attempt and reason is reused instead of creating repeated records.
However, application dedupe and application transaction-ID checks are not
database-level invariants and do not replace the proposed nullable unique
provider-transaction-ID constraint.

Late and competing success behavior is not implemented because no approved
financial policy exists. Reconciliation currently rejects success for
cancelled/non-pending orders and provides discrepancies for manual review.

The reconciliation architecture remains manual: customer verification and
signed webhooks trigger provider lookup. A future scheduled worker should use
bounded batches, attempt age, backoff, provider rate limits, idempotent
confirmation, worker locking, reconciliation-run/audit state and interrupted-run
recovery. No worker or schema change was made in C3.

Approved C3 policies:

- Late success after expiry/cancellation does not confirm or reallocate stock
  and does not initiate a refund. It remains for reconciliation.
- Competing successful attempts do not trigger automatic refunds or ledger
  changes. The first confirmed attempt is eligible for confirmation and later
  successes remain discrepancies for manual review.
- Provider transaction-ID uniqueness remains deferred until official contract
  evidence is available.

## Phase 4.0-C4 control verification

C4 retained the approved late-payment and competing-success policies. Focused
mocked tests verify that delayed success after cancellation and later success
for an already-paid/confirmed order reject confirmation, leave the attempt
pending, avoid inventory/ledger writes and record `DUPLICATE_SUCCESS`
reconciliation evidence.

The official Paystack initialize, verify and webhook documentation sources
could not be fetched: the documentation URLs returned HTTP 403. Consequently,
the contract cannot establish initialization idempotency, same-reference
retry behavior, global provider transaction-ID uniqueness, webhook event ID
uniqueness or retry guarantees. The implementation must not represent
reference reuse or timeout recovery as provider-guaranteed idempotency.

The current schema has a unique provider reference and no unique non-null
provider transaction ID. The safest proposal, conditional on official
provider evidence, is a nullable unique constraint/index on
`payment_attempts.provider_transaction_id`. It requires duplicate backfill
decision, concurrent-insert conflict handling, null-value coverage and
transaction-rollback testing across two connections. Without provider
uniqueness evidence, no uniqueness constraint should be inferred.

No dedicated PostgreSQL C4 database was available. The known loopback cluster
ports were not listening and no database provisioning or schema synchronization
was authorized. Therefore transaction-ID uniqueness, discrepancy durability,
failed reconciliation transaction rollback and worker interruption remain
PostgreSQL-unverified.

No worker was implemented. A later reconciliation worker proposal should use
bounded batches, age limits, backoff and provider rate limits, persisted
recoverable state, database-level attempt leases or conditional claims,
idempotent verification/confirmation, discrepancy and run audit records,
interruption recovery and monitoring.

C4 verification passed 17 focused payment tests and 223 full-suite tests,
with 4 environment-gated tests skipped. Typecheck, lint, build and Prisma
validation passed. No Prisma schema or migration changed, no live provider
call occurred and production readiness remains not established.

## Phase 4.0-D vendor fulfilment inventory boundary

Payment confirmation remains the only operation that consumes active inventory
reservations. It consumes each active reservation, decrements reserved and
on-hand quantity, records a sale movement with a stable payment-attempt
idempotency key, and creates exactly one consumed reservation state.

Vendor `PROCESSING` and `FULFILLED` transitions do not call inventory or
movement APIs. They change suborder and parent lifecycle state only.
Cancellation, expiry and refund policies are unchanged.

Fulfilled suborders create independent manual logistics shipments. Shipment
pickup, delivery and exception operations do not consume inventory or change
payment status.

Phase 4.0-D added mock-regression coverage for partial and complete parent
fulfilment aggregation and inactive-store denial. It did not run a database
vendor race or live payment test.

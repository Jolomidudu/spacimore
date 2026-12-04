# Marketplace E2E validation results

## Scope and status

This result records only the requested vendor payout concurrency remediation.
It is not a claim that the full customer-to-vendor marketplace lifecycle,
PostgreSQL concurrency, or a live financial provider has been tested.

**Payout race remediation: implemented and mock-regression-tested.**
**Database-level concurrency: not verified.**
**Live provider outcome/idempotency behavior: not verified.**

## Finding and fix

Before remediation, two requests could reach the same settlement's still
`PENDING_APPROVAL` payout after the settlement had changed to `PROCESSING`.
Each request could call the provider independently.

Processing rechecks approved status, NGN positive amount, selected ledger-entry
ownership, eligibility, and entry-total consistency. It then uses a
conditional `APPROVED -> PROCESSING` settlement claim and creates its single
payout record in the same transaction. The payout, amount, destination
reference, and stable `PAYOUT:<settlement-id>` key are persisted before the
provider call. Duplicate requests return the existing payout and cannot
initiate it. Provider requests happen outside the database transaction.

Provider initiation exceptions are treated as unknown, not failure. The
payout remains processing and must be reconciled by its idempotency key before
any further action. Definitive failures remain recorded; the current model has
no approved retry policy and does not create another attempt.
An earlier `PENDING_APPROVAL` payout is also not re-submitted; reconciliation
uses its persisted key to apply a confirmed result or retain an unresolved
processing state.

## Regression scenarios

The deterministic mocked test covers two concurrent requests blocked at
provider initiation; five requests released from a synchronized approved
state; duplicate calls during and after initiation; repeated processing after
completion and definitive failure; safe reconciliation of an earlier pending
payout; concurrent duplicate requests; stable
provider idempotency and mismatch rejection; provider timeout after mock
acceptance; unresolved lookup; confirmed completion; different settlements
processed concurrently; approval and permission gates; payout amount and
destination snapshots; audit events; and no ledger writes on duplicate
processing.

## Verification run

| Command | Result |
|---|---|
| `pnpm --filter @spacimore/api test -- --runTestsByPath test/vendor-settlements.e2e-spec.ts test/finance-refunds.e2e-spec.ts` | Passed: 2 suites, 21 tests |
| `pnpm --filter @spacimore/api test` | Passed: 23 suites, 209 tests; 2 database-dependent suites skipped (4 tests); 25 total suites |
| `pnpm --filter @spacimore/api typecheck` | Passed |
| `pnpm --filter @spacimore/api lint` | Passed |
| `pnpm --filter @spacimore/api build` | Passed |
| `pnpm --filter @spacimore/api prisma:validate` | Passed; no schema changes were made |

The skipped suites require database connectivity / an isolated PostgreSQL
environment. No live or existing database was connected to, migrated, or
modified. No payout provider or external financial transaction was used.

## Remaining verification and risk

The regression tests use an in-process mock transaction adapter. They verify
the service's conditional claim orchestration, not PostgreSQL transaction
isolation, row-level conflict behavior, deployed unique constraints, or
multi-process execution. Run the same-settlement race against a dedicated,
explicitly isolated PostgreSQL test database before claiming the database
guarantee as integration-verified.

The registered provider remains mock-only. A production provider must honor
the persisted idempotency key and provide authoritative lookup by that key
(or equivalent reconciliation support). Without it, an ambiguous provider
outcome must remain blocked for manual investigation. No schema change or
migration is proposed.

## Phase 4.0-B checkout and inventory integrity review

### Status

**Architecture reviewed; isolated regression coverage expanded.**
PostgreSQL concurrency and live provider behavior remain integration-gated.

### Actual checkout path

1. The service loads the user's owned saved address and cart.
2. Every cart line is reloaded server-side with listing, variant, product,
   store, vendor and catalog relationships.
3. Listing, variant, product, store and vendor statuses are revalidated.
4. Available stock is computed from active store inventory locations.
5. The cart snapshot price is compared with the authoritative current price.
6. A parent order is created with an immutable address snapshot.
7. Lines are grouped by store and assigned to one vendor suborder per store.
8. Order items snapshot product, listing, variant, quantity, unit price and
   line total.
9. Each quantity is reserved across active inventory locations with row locks,
   reservation records and inventory movements.
10. Checkout idempotency is persisted, the cart is cleared, and the order is
    serialized and returned.

The order and all dependent writes use one serializable Prisma transaction.
Delivery fees remain zero and unsupported fee calculation is explicitly
reported; no new fee policy was introduced.

### Findings

- Multi-store grouping uses the listing store and groups exactly once per store.
- Parent/suborder/item relationships are represented by database constraints
  and immutable order snapshots.
- Address ownership is checked in the checkout collection query.
- Cart quantity, current price and listing/variant status are server-authoritative.
- Checkout replay is scoped by hashed customer/key, address and original order
  item payload. The database has unique customer/key and order constraints.
- Checkout uses a customer-row lock and inventory-balance row locks.
- Reservation expiry is handled transactionally, with protected paid-attempt
  checks, balance decrement, reservation status, movement and order cancellation.
- Payment confirmation consumes active reservations and prevents negative
  stock in the existing transaction flow.
- P2034 serialization conflicts were not mapped by checkout. This is now
  remediated by returning `ConflictException` so callers can retry.

### New isolated coverage

The checkout suite now verifies:

- valid address and idempotency-key DTOs;
- one parent order with two suborders across two stores;
- two order items assigned to their store suborders;
- stock reservation and cart clearing after success;
- insufficient stock prevents order/cart writes;
- idempotency key reuse with a different address is rejected;
- P2034 checkout serialization conflicts are retryable.

Mocks verify service orchestration and rollback boundaries. They do not prove
PostgreSQL lock behavior or serialization outcome.

### Phase 4.0-B verification

| Command | Result |
|---|---|
| `pnpm --filter @spacimore/api typecheck` | Passed |
| `pnpm --filter @spacimore/api lint` | Passed |
| `pnpm --filter @spacimore/api build` | Passed |
| `pnpm --filter @spacimore/api prisma:validate` | Passed |
| `pnpm --filter @spacimore/api test -- --runTestsByPath test/checkout.e2e-spec.ts test/cart.e2e-spec.ts test/inventory.e2e-spec.ts test/vendor-orders.e2e-spec.ts` | Passed: 4 suites, 24 tests |
| `pnpm --filter @spacimore/api test` | Passed: 23 suites, 209 tests; 2 suites and 4 tests skipped |

### Inventory and concurrency limitations

Existing isolated inventory tests verify stock status, authorization, atomic
adjustments, negative-stock prevention, pagination and audit movement behavior.
They do not verify two processes competing for the final quantity in a real
database.

The required PostgreSQL scenario is: one limited inventory balance; several
barrier-synchronized checkout transactions; total demand above stock; exactly
the stock-authorized quantity succeeds; losers receive a conflict; only one
order, suborder/item set and reservation/movement set exists per success.

No live database was connected, migrated or modified for this phase.

### Remediation

- Added checkout mapping for Prisma P2034 serialization conflicts.
- No Prisma schema or migration change was required.

### Deferred risks

P1: real PostgreSQL checkout concurrency is not integration-tested.
P1: live Paystack ambiguity and webhook/provider behavior remains external.
P1: production database migration and restore evidence remains unresolved.
P2: add deterministic same-key/different-key real-database checkout races.
P2: add real-database expiry/payment race coverage.

## Phase 4.0-B1 PostgreSQL integration gate

**Status: INTERNAL TEST READY for the executed checkout/inventory database
gate.** Live provider, expiry/payment race, and migration-production evidence
remain unresolved.

### Isolation and setup

- PostgreSQL 18.6 was initialized as a separate local cluster on
  `127.0.0.1:55432`.
- The dedicated database was `spacimore_phase4_test`; it ended in `_test`.
- `SPACIMORE_TEST_DATABASE=true` and
  `ISOLATED_POSTGRES_TEST_DATABASE_URL` were required.
- The Prisma service rejected non-loopback, non-`_test` test URLs.
- No existing development, staging, production, or Neon database was accessed.
- Existing migrations were attempted against the disposable database. Migration
  deployment stopped at `20261129211432_operations_logistics_foundation`
  because an earlier migration had already inserted permission ID
  `10000000-0000-4000-8000-000000000006`. The migration was not modified.
- With explicit consent, `prisma db push --accept-data-loss` synchronized the
  isolated schema from the current Prisma model solely for test execution.

### Actual results

The suite passed 4 real-database tests:

1. A two-store cart created one parent order, two suborders, two order items,
   two active reservations, two reservation movements, and cleared the cart.
2. Insufficient stock left the prior orders unchanged and preserved one cart item.
3. Eight concurrent different-key requests against stock 3 produced no
   negative or oversold balance. Successful requests corresponded exactly to
   persisted active reservations and their movements; serializable conflicts
   were retryable.
4. Concurrent same-key requests created one parent order and one idempotency
   record, with no duplicate reservations.
5. A same-customer/different-key stock-2 scenario rejected competing quantity
   that exceeded stock and left the cart and order count unchanged.

### Verification commands

| Command | Result |
|---|---|
| `pnpm test:postgres:checkout` | Passed: 1 suite, 4 tests |
| `pnpm --dir apps/api typecheck` | Passed |
| `pnpm --dir apps/api lint` | Passed |
| `pnpm --dir apps/api build` | Passed |
| `pnpm --dir apps/api exec prisma validate` | Passed |

### Remaining gate items

- No live Paystack, R2, email, SMS, refund, or payout provider was used.
- Reservation expiry/payment and duplicate expiry-worker races were not tested.
- Migration deployment remains blocked by the confirmed duplicate
  permission-ID defect. This is a migration defect outside checkout/inventory
  and no migration was changed.
- The real race can produce P2034 serialization conflicts; callers must retry,
  as the test did. This is not an oversell, but it may reduce immediate
  concurrent throughput.
- Repeatable reruns require the documented local PostgreSQL cluster setup.

## Phase 4.0-C payment lifecycle integrity

**Status: INTERNAL TEST READY for mocked payment lifecycle behavior and the
isolated PostgreSQL checkout/inventory gate.** Live Paystack behavior and
real provider ambiguity remain external verification gates.

### Architecture reviewed

- Payment initialization is owned by the authenticated customer and derives
  the amount, currency and reference from server state.
- Verification requires provider reference, NGN currency and server-expected
  kobo amount before success reconciliation.
- Confirmation updates attempt, parent order, suborders, active reservations,
  inventory balances/movements, commission and vendor ledger entries in one
  serializable transaction.
- The reservation expiry worker locks the order and protects successful
  payment attempts before releasing inventory.
- Webhook events are persisted with payload hash, signature validity,
  reference and attempt association for deduplication and audit.

### Remediation

- Failed or abandoned verification no longer sets the parent order to
  `FAILED`. This preserves a later valid attempt against an unpaid,
  unexpired order.
- Payment initialization now locks the order and reuses an existing
  `INITIATED` or `PENDING` attempt, preventing concurrent initialization from
  creating duplicate provider references. Initialization failures retain the
  attempt as `PENDING` instead of permanently treating an ambiguous provider
  outcome as definitive failure.
- Concurrent webhook event creation catches the unique-constraint collision
  and returns duplicate without duplicate processing.
- A webhook reconciliation/verification failure remains `FAILED` and is
  surfaced as a retryable service-unavailable response instead of an
  acknowledged success.

No Prisma schema or migration change was required.

### Focused and full verification

| Command | Result |
|---|---|
| `pnpm --dir apps/api test -- --runTestsByPath test/payment-lifecycle.e2e-spec.ts test/payment-config.e2e-spec.ts` | Passed: 2 suites, 8 tests |
| `pnpm --dir apps/api test` | Passed: 25 suites, 218 tests; 2 suites and 4 tests skipped |
| `pnpm --dir apps/api typecheck` | Passed |
| `pnpm --dir apps/api lint` | Passed |
| `pnpm --dir apps/api build` | Passed |
| `pnpm --dir apps/api prisma:validate` | Passed |
| `pnpm test:postgres:checkout` through the dedicated cluster | Passed: 1 suite, 4 tests |

The isolated PostgreSQL cluster was `127.0.0.1:55433`, database
`spacimore_phase4c_test`, ending in `_test`. PostgreSQL 18.6 was used solely
for the disposable database and stopped after verification.

### Security and race findings

- Initialization and verification require the authenticated customer's ownership
  of the order or payment attempt.
- Reference, amount and currency are server-validated; client status is never
  used to confirm payment.
- The webhook signature is calculated over `request.rawBody` using HMAC-SHA512.
  Invalid signatures are recorded and rejected.
- Duplicate confirmation converges on the successful payment attempt and
  idempotent inventory/ledger key patterns.
- Successful payment and expiry race through a serializable order/attempt
  transition; expiry protects successful attempts and active reservations are
  consumed or released according to lifecycle state.
- Mocked tests do not prove live Paystack network behavior, webhook delivery
  retries, or real multi-process concurrency. Real PostgreSQL checkout
  inventory concurrency passed, while a dedicated payment race suite remains
  the next database integration gate.

### Remaining risks

- P1: live Paystack initialization, verification and webhook behavior remains
  unverified.
- P1: real webhook/verification and payment/expiry races across processes
  remain database integration-gated.
- P1: migration deployment remains blocked by a duplicate permission-ID seed
  defect reproduced in the disposable database.
- P2: provider classification should distinguish definitive provider failure
  from timeout/ambiguous outcomes when the provider supports that contract.
- P2: add an event identifier/provider event key where Paystack supplies one,
  rather than relying only on payload hash and reference.

## Phase 4.0-C1 cross-process PostgreSQL race validation

**Status: INTERNAL TEST READY for the executed database concurrency gate.**
Live Paystack delivery and multi-host production execution remain
integration-gated.

PostgreSQL 18.6 was initialized as a dedicated loopback cluster on
`127.0.0.1:55434`. The isolated database was
`spacimore_phase4c1_test`; it ends in `_test` and is not shared with application
or external database processes.

The suite used separate `PrismaService` connections for concurrent operations.
Each test was run with `SPACIMORE_TEST_DATABASE=true` and
`ISOLATED_POSTGRES_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55434/spacimore_phase4c1_test`.

The C1 suite passed 8 PostgreSQL tests:

- persisted multi-vendor checkout and insufficient-stock rollback;
- concurrent different-key checkout;
- concurrent same-key checkout;
- competing different-key checkout for the same customer;
- duplicate confirmation across two database connections;
- payment confirmation versus expired reservation;
- duplicate expiry workers;
- webhook and verification confirmation races.

One confirmed P1 defect was found and fixed: duplicate expiry workers could
receive PostgreSQL serialization conflict `40001`. The expiry worker now uses
a bounded three-attempt complete-transaction retry. Payment reconciliation
also retries serializable conflicts with fresh reads and no repeated external
provider call.

The race outcomes remained consistent:

- successful confirmation consumed one active reservation once;
- expiry prevented stock consumption and release duplication;
- confirmation and expiry could not leave a reservation both consumed and
  expired;
- duplicate sale, release and ledger/inventory movement counts remained single;
- duplicate confirmation returned convergent order and suborder state.

No schema or migration was changed. Mock Paystack responses were used; no live
credentials or financial transaction was used.

## Phase 4.0-C2 reconciliation and ambiguous outcomes

**Readiness: NOT READY for production payment use.** This phase completed
mocked service validation and a narrow remediation. It did not execute a
PostgreSQL C2 race suite or contact Paystack.

### Architecture reviewed

- Initialization creates a server-derived NGN amount and a stable persisted
  reference for the original payment attempt.
- Customer verification looks up the attempt by its exact provider reference.
  Paystack is queried by that reference, and returned reference, amount and
  currency are compared with the persisted attempt before confirmation.
- Signed webhooks are deduplicated and trigger provider verification; payload
  status is not itself used to confirm payment.
- Confirmation applies order, suborder, reservation, inventory movement and
  vendor-ledger changes in a serializable database transaction.
- There is no standalone/scheduled reconciliation worker. Recovery currently
  depends on customer verification or webhook delivery/retry.

### C2 remediation and mock evidence

A confirmed state-regression defect was fixed: stale `failed` or `pending`
provider results could previously overwrite an already-successful attempt.
Successful attempts now remain successful. Reconciliation also rejects a
provider transaction ID that conflicts with the ID already persisted for that
attempt, and a response omitting the ID no longer clears a stored ID.

The focused command
`pnpm --dir apps/api test -- --runTestsByPath test/payment-lifecycle.e2e-spec.ts test/payment-config.e2e-spec.ts`
passed **2 suites / 14 tests**. The C2-specific mock assertions cover repeated
pending results without inventory or ledger effects; a verification timeout
followed by success against the same reference without initialization; stale
failure/pending responses after success; a transaction-ID mismatch; and
provider success rejected for an already-cancelled order. Existing assertions
also cover definitive failure, amount mismatch, webhook retry signaling,
initialization replay and duplicate webhook insertion.

These are service-level mocks, not delayed network responses or concurrent
database workers. The tests do not establish provider idempotency, multi-order
provider transaction uniqueness, or durable discrepancy logging.

### Database isolation and skipped work

No C2 PostgreSQL test was run. No
`ISOLATED_POSTGRES_TEST_DATABASE_URL` or test-mode flag was supplied, and the
previously documented loopback PostgreSQL ports were not listening. The API
environment file contains ordinary Neon URLs, which were not used or
connected to. The PostgreSQL checkout suite was excluded from the test
command; database-connectivity and PostgreSQL email-outbox suites remained
environment-gated. No database was provisioned, migrated, synchronized,
cleaned, or modified.

The final non-PostgreSQL API run passed **24 suites / 220 tests**; **2
environment-gated suites / 4 tests were skipped**. This is not a full
database-backed API-suite pass. The focused result above overlaps the full
non-PostgreSQL run.

### Findings and remaining policy gates

- **P1 — ambiguous initialization retry is not proven safe.** When initialization
  times out before an authorization URL is persisted, a later initialize call
  can submit initialization again using the same reference. The mock provider
  cannot establish Paystack's idempotent behavior for that request. Do not
  treat reuse of the reference alone as proof that duplicate external payment
  operations are impossible.
- **P1 — late/conflicting success policy is unresolved.** A success received
  after expiry/cancellation is not automatically reconciled. The current
  expiry-vs-confirmation race can select either cancellation/release or
  confirmation. A second attempt can also succeed after another attempt has
  confirmed. No approved late-payment, inventory reallocation, or refund policy
  exists; do not implement one by inference.
- **P1 control gap — provider transaction IDs are not unique in the schema.**
  Same-attempt transaction-ID conflicts are rejected in application logic, but
  concurrent attempts can still persist the same non-null provider transaction
  ID because the database has no uniqueness constraint. If the provider
  contract confirms these IDs are globally unique, the proposed remedy is a
  nullable unique constraint/index. The existing schema is insufficient to
  guarantee that invariant across workers. This requires approval before any
  schema or migration change. Transactional effect: a conflict must roll back
  payment confirmation, inventory consumption, and ledger posting and remain
  available for reconciliation. Proposed validation: two independent database
  connections racing the same transaction ID across attempts/orders, plus
  retries and multiple null IDs.
- **P2 — discrepancy rows may not persist.** Mismatch paths create a
  `PaymentDiscrepancy` and then throw inside the same Prisma transaction, so
  the transaction rolls the discrepancy back. Confirmation is rejected, but
  durable investigation evidence is not established.
- **P2 — automatic recovery is absent.** Recovery requires customer
  verification or webhook redelivery; no scheduled reconciliation worker was
  validated.

No Prisma schema or migration was changed. No live Paystack credentials,
provider calls, or financial transactions were used.

### Final verification

| Command | Result |
|---|---|
| Focused payment lifecycle/configuration tests | Passed: 2 suites, 14 tests |
| `pnpm --dir apps/api test -- --testPathIgnorePatterns=checkout.postgres.e2e-spec.ts` | Passed: 24 suites, 220 tests; 2 environment-gated suites and 4 tests skipped |
| `pnpm --dir apps/api typecheck` | Passed |
| `pnpm --dir apps/api lint` | Passed |
| `pnpm --dir apps/api build` | Passed |
| `pnpm --dir apps/api prisma:validate` | Passed; schema unchanged |

The excluded PostgreSQL suite and prior C1 results are not C2 concurrency
evidence. Production readiness and live Paystack behavior remain unverified.

## Phase 4.0-C3 payment exception and retry controls

**Readiness: NOT READY for production payment use.** C3 resolved one
confirmed ambiguous-initialization defect and one discrepancy-persistence
defect within existing schema/policy boundaries. It did not approve or
implement late-payment, competing-success, refund or inventory reallocation
policy.

### C3 remediations

- Existing `INITIATED` or `PENDING` attempts with no authorization URL no longer
  call the provider initialization endpoint again. They recover by provider
  verification of the same persisted reference.
- Existing attempts with an authorization URL continue to return that URL.
- Initialization and reconciliation remain serialized by the order/attempt
  records and do not create a second provider reference for an ambiguous retry.
- Mismatch and duplicate-success discrepancy records are created outside the
  main reconciliation transaction and repeated open discrepancies are reused
  by attempt/reason where the application can find an existing record.

### C3 provider-contract findings

The provider abstraction exposes initialize, verify and refund operations.
Initialize sends the stable persisted reference and verify accepts that
reference for authoritative lookup. The implementation does not expose or
use a provider idempotency key for initialization. Official Paystack
documentation requests were blocked with HTTP 403, so initialization
idempotency and global provider transaction-ID uniqueness/null behavior remain
unverified. Reuse of a reference is not claimed as idempotency.

### C3 policy proposals

Late success after expiry/cancellation: preserve the existing cancellation and
inventory-release state until an approved operations policy decides whether
the order remains cancelled, stock is reallocated manually or compensation is
due. Record the successful provider attempt and open `DUPLICATE_SUCCESS`/
`LATE_SUCCESS` reconciliation evidence. Do not automatically refund or confirm.

Competing successful attempts: define the first provider-confirmed attempt as
the only charge eligible for confirmation, but do not refund or change ledger
inventory until the competing charges are reconciled and policy is approved.
Persist provider, order, attempt and audit evidence for both charges.

### C3 outstanding architecture

No scheduled reconciliation worker was implemented. A future worker should
process bounded batches of old `INITIATED/PENDING` attempts and failed
webhooks, apply provider verification and backoff, record reconciliation-run
and discrepancy/audit state, and be safe under concurrent workers. Worker
locking and retry interruption need separate PostgreSQL evidence.

### C3 verification

| Command | Result |
|---|---|
| Focused payment lifecycle/configuration tests | Passed: 2 suites, 15 tests |
| `pnpm --dir apps/api test -- --testPathIgnorePatterns=checkout.postgres.e2e-spec.ts` | Passed: 24 suites, 221 tests; 2 environment-gated suites and 4 tests skipped |
| `pnpm --dir apps/api typecheck` | Passed |
| `pnpm --dir apps/api lint` | Passed |
| `pnpm --dir apps/api build` | Passed |
| `pnpm --dir apps/api prisma:validate` | Passed; schema unchanged |

No Prisma schema or migration was changed. No live Paystack credentials,
provider call, database provisioning, migration synchronization or financial
transaction was used. Production payment readiness remains unverified.

The approved C3 policies are: late success remains cancelled and inventory
released without automatic confirmation, reallocation or refund; competing
successes remain reconciliation exceptions without automatic refunds or ledger
changes; provider transaction-ID uniqueness remains deferred until contract
evidence; and scheduled reconciliation is approved only as architecture study
for a later phase.

## Phase 4.0-C4 payment control verification

**Readiness: NOT READY for production payment use.** C4 passed mock-only policy
and application verification. It did not run PostgreSQL two-connection tests,
contact Paystack, provision a database or use live credentials.

Repository safety:

- The branch was `development` with extensive unrelated tracked/untracked
  modifications already present.
- No files were staged, committed, pushed, reset, cleaned or deleted.
- No schema, migration, deployment or database content change was made.

Official provider-contract evidence:

- Official Paystack transaction initialize, verify and payments/webhook
  documentation URLs returned HTTP 403 from the current environment.
- A guessed support URL returned HTTP 404.
- An expected Paystack OpenAPI raw-file URL returned HTTP 404.
- Therefore initialization idempotency, repeated same-reference behavior,
  provider transaction-ID uniqueness, webhook event ID semantics, retry
  guarantees and successful-payment timeout behavior remain unresolved.

Application evidence:

- Existing initialized attempts remain replayable without provider
  initialization.
- Ambiguous attempts without authorization URLs recover through verification
  of the persisted reference; verification does not repeat initialization.
- Definitive failures and stale successful-attempt results follow the existing
  retry/status behavior.
- Mocked late success and competing success both remain non-confirming and
  create `DUPLICATE_SUCCESS` reconciliation evidence.
- No automatic refund, inventory reallocation or ledger adjustment was added.

PostgreSQL evidence:

- No dedicated C4 cluster or database was available; ports 55432-55435 were
  not listening.
- No Neon, ordinary development, staging or production URL was contacted.
- No migration or `db push` was authorized or executed.
- Two-connection transaction-ID, discrepancy, rollback and interruption tests
  remain excluded.

Schema and remediation status:

- No Prisma schema or migration changed.
- The only C4 code change added two focused mock assertions for late and
  competing success policy verification.
- No P0/P1 application defect was confirmed in C4 that could be safely
  remediated without schema or policy changes.

Final C4 verification:

| Command | Result |
|---|---|
| Focused payment lifecycle/configuration tests | Passed: 2 suites, 17 tests |
| Full API suite excluding checkout PostgreSQL | Passed: 24 suites, 223 tests; 2 suites/4 tests skipped |
| `pnpm --dir apps/api typecheck` | Passed |
| `pnpm --dir apps/api lint` | Passed |
| `pnpm --dir apps/api build` | Passed |
| `pnpm --dir apps/api exec prisma validate` | Passed; schema unchanged |

Remaining pre-launch requirements include official Paystack contract
confirmation, dedicated PostgreSQL two-connection evidence, discrepancy
worker-interruption evidence, and approval of any future transaction-ID
uniqueness constraint or reconciliation worker.

## Phase 4.0-D vendor order lifecycle integrity

### Status

**Architecture reviewed; P1 parent/suborder aggregation and inactive-store
authorization defects remediated and mock-regression-tested.**
Database-backed cross-store races, live provider behavior and real PostgreSQL
vendor lifecycle concurrency remain unverified.

### Architecture and lifecycle

- A `MarketplaceOrder` contains one `VendorSuborder` per store and order items
  assigned to those suborders.
- Payment confirmation sets the parent and suborders to confirmed and consumes
  active reservations once.
- Store owners and active managers may run `CONFIRMED -> PROCESSING ->
  FULFILLED`; active members have read-only fulfilment access.
- Fulfilment does not consume inventory or create stock movements. Fulfilled
  suborders receive independent manual logistics shipments.
- Customer detail exposes the parent, suborders, items, payment state and
  shipment progress. Vendor detail exposes only the authorized suborder,
  fulfillment history and fulfilment-address snapshot.
- Admin logistics is permission-gated. There is no dedicated admin parent-order
  lifecycle endpoint in the reviewed implementation.

### Defects and remediation

P1: vendor `FULFILLED` transitions did not update the parent to
`PARTIALLY_FULFILLED` or `FULFILLED`. The transition now derives parent status
transactionally from all non-cancelled suborders.

P1: inactive stores passed the store authorization check. The authorization
check now requires `StoreStatus.ACTIVE`; DRAFT, INACTIVE and SUSPENDED stores
are denied.

No lifecycle state, Prisma schema or migration was added or changed.

### Verification

| Command | Result |
|---|---|
| Focused vendor/logistics/checkout tests | Passed: 3 suites, 18 tests |
| Full API suite | 226 tests passed; 4 tests skipped; 1 PostgreSQL guard suite failed to start because isolated test flags were not supplied |
| `pnpm --dir apps/api typecheck` | Passed |
| `pnpm --dir apps/api lint` | Passed |
| `pnpm --dir apps/api build` | Passed |
| `pnpm --dir apps/web typecheck` | Passed |
| `pnpm --dir apps/web lint` | Passed |
| `pnpm --dir apps/web build` | Passed |
| `pnpm --dir apps/api exec prisma validate` | Passed |

### Remaining gaps

- P1: real PostgreSQL two-store/real-connection vendor lifecycle race coverage
  remains required before database-concurrency claims.
- P1: live Paystack and real payment races remain external gates.
- P1: no dedicated admin order detail/list endpoint was found.
- P2: invalid transitions do not persist
  `VENDOR.SUBORDER_INVALID_TRANSITION` audit events.
- P2: HTTP e2e coverage should cover owner, manager, member, revoked,
  suspended, inactive and staff permission boundaries.

No live database, live provider credential or financial transaction was used.

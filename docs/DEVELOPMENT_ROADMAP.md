# Spacimore Marketplace MVP Roadmap

## Phase 3.9 — Operational readiness and launch preparation

Implemented as a verification, hardening, test, and documentation phase.
This phase does not authorize live migrations, live payment/refund operations,
live payouts, production deployment, or production credential access.


## Active roadmap: Goods Marketplace first

This is the sequential implementation plan for the first complete Goods
Marketplace transaction. The older long-range roadmap is retained below as
reference only; its shared-foundation and ecosystem phases are not a reason to
delay the working Goods transaction. Do not start Services, Storage,
Affiliate, Agents, or Flutter work before the Goods MVP launch gate.

The existing worktree already contains identity and vendor/store API
implementation. Reuse it and verify its boundaries; do not rebuild completed
flows. No application, schema, migration, database, or deployment work is
authorized by this planning document.

### Phase 3.6 — Operations and logistics (implemented foundation)

Manual logistics is attached to each fulfilled `VendorSuborder`, not to the
parent order. Authorized operations staff manage pickup scheduling, pickup
handover, internal or provider assignment, dispatch, tracking, delivery
completion, failure and exception events through `/api/v1/admin/logistics`.
The parent order becomes `COMPLETED` only after every non-cancelled suborder
has a delivered shipment and an existing paid, non-cancelled order state.
No courier API, GPS, route optimization, automated returns, refunds,
settlements or inventory mutations are included.

### Phase 3.7 — Refunds and financial reconciliation (implemented foundation)

Authorized finance operations manage refunds and reconcile payment/order
records without modifying historical payment or order totals. Refunds use
integer NGN kobo, server-derived balances, serializable transitions, explicit
actor permissions and append-only lifecycle/audit events. Provider initiation
is separate from provider completion. Reconciliation runs identify internal
payment discrepancies and provide manual resolution workflows. Vendor
settlements and payout calculation remain excluded.

### Phase 3.8 - Vendor settlements and payouts (implemented foundation)

Vendor earnings use immutable order-item commission snapshots and append-only
ledger entries. Settlement eligibility requires payment confirmation, delivered
suborder fulfilment, reconciliation and a conservative seven-day hold.
Per-store settlement batches use immutable entry references and require
administrative approval. Payout destinations and payout lifecycle records are
present with a mock provider only. Live transfers and live bank credentials
remain deferred.

Payout processing claims an approved settlement with a conditional database
transition and persists the payout's stable idempotency key before provider
submission. Duplicate requests reuse the existing payout. Ambiguous provider
outcomes remain processing until reconciliation; retries or new payout
attempts require an explicit approved policy. The mocked concurrency
regression suite does not replace verification against a dedicated PostgreSQL
test database. See
[Payout concurrency results](./testing/MARKETPLACE_E2E_RESULTS.md).

### Phase 4.0-C — Payment lifecycle integrity (implemented and
mock-regression-verified)

Payment initialization reuses an existing active attempt and serializes
concurrent initialization through the order row. Provider verification
validates reference, NGN currency and server-derived kobo amount. Failed
verification no longer permanently blocks the parent order. Webhook events
deduplicate by payload/reference/event key, concurrent unique collisions are
idempotent, and processing failures remain retryable.

The isolated PostgreSQL checkout/inventory suite passed 4 tests against a
dedicated PostgreSQL 18.6 cluster. Live Paystack behavior, real webhook
delivery and real cross-process payment/expiry races remain external gates.
No Prisma schema or migration change was made.

Phase 4.0-C1 database race validation used separate PostgreSQL connections
against a dedicated disposable loopback database. It passed confirmation,
expiry, duplicate expiry-worker and webhook/verification races. The dedicated
database evidence remains mock-provider based and does not authorize live
payments or production deployment.

### Phase 4.0-C2 — Provider reconciliation and ambiguous outcomes

Mocked service validation passed for pending replay, timeout followed by
verification success using the original reference, stale provider results
after success, same-attempt transaction-ID mismatch rejection, and delayed
success after order cancellation. A stale failure/pending response can no
longer regress a successful payment attempt. API tests, typecheck, lint, build
and Prisma validation passed; no schema or migration changed.

**Status: NOT READY for production payment use.** The C2 PostgreSQL worker
tests were not run because no isolated database was supplied or listening.
Neon configuration was not accessed. Initialization retry idempotency, late
and conflicting success policy, cross-attempt provider transaction-ID
uniqueness, durable mismatch discrepancies, and automated reconciliation
remain open. A nullable unique provider-transaction-ID constraint is proposed
only if the provider contract confirms global uniqueness; approval is required
before any schema change.

**Next gate:** close late/conflicting-payment and initialization-retry policy,
decide whether the transaction-ID uniqueness constraint is approved, and run
the C2 concurrency suite against a separately validated disposable PostgreSQL
database before any live Paystack or production readiness claim.

### Phase 4.0-C3 — Payment exception policy and reconciliation controls

Ambiguous payment initialization no longer repeats a Paystack initialization
request for an existing attempt without an authorization URL. Recovery queries
verification of the persisted reference instead. Mismatch and duplicate-success
discrepancies are persisted outside the reconciliation transaction, with
best-effort open-record dedupe in the application.

Late success, competing success attempts, refund/compensation behavior and
customer/vendor consequences remain approval gates. Paystack global
transaction-ID uniqueness, initialization idempotency and null-ID contracts
are not established from the repository or a reachable official contract
document. No schema, migration, refund automation or worker was introduced.

Policy decisions approved for C3:

- Late success after expiry/cancellation remains cancelled and released; no
  automatic confirmation, inventory reallocation or refund.
- Competing successful attempts are reconciled manually; the first confirmed
  attempt is the confirmation candidate and later successes remain exceptions,
  with no automatic refund or ledger change.
- Provider transaction-ID uniqueness stays deferred until Paystack contract
  evidence is obtained.
- Scheduled reconciliation architecture may be studied separately; no worker
  implementation was started.

### Phase 4.0-C4 — Payment control verification

**Status: NOT READY for production payment use.** C4 verified repository
status, mock-policy behavior, official-source accessibility and test-safe
validation. It did not execute dedicated PostgreSQL two-connection tests,
contact Paystack or use live credentials.

Official Paystack initialize, verify and webhook documentation URLs were
HTTP-403 inaccessible in this environment. No provider idempotency or
global transaction-ID guarantee is claimed. A global nullable unique
`providerTransactionId` constraint remains an approval-dependent schema
proposal, not an implemented migration.

Late success and competing success remain the C3 policies: no confirmation,
inventory reallocation or ledger adjustment; no refund; successful payment
evidence remains a reconciliation exception. Focused mock tests added C4
coverage for both outcomes.

A scheduled reconciliation worker is a separate future architecture. It should
use bounded batches, provider rate limits, attempt-age limits, backoff,
database leases/conditional claims, idempotent verification and
confirmation, reconciliation-run/discrepancy audit state, interruption
recovery and monitoring/alerting.

No C4 database was provisioned or altered. The known loopback PostgreSQL
ports were unavailable, and no Neon, staging or production URL was accessed.
No Prisma schema or migration change was made.

### Phase 4.0-D — Vendor order lifecycle integrity

**Status: INTERNAL TEST READY for the reviewed mock lifecycle, with P1
parent/suborder and inactive-store authorization defects remediated.**

The implementation now derives parent `PROCESSING`,
`PARTIALLY_FULFILLED` or `FULFILLED` status from paid, non-cancelled
suborders after serializable vendor transitions. Store fulfilment access
requires an approved vendor and an `ACTIVE` store. Fulfilment remains separate
from payment, inventory consumption and manual logistics policy.

Validated mock coverage includes owner and manager processing,
cross-store suborder denial, unpaid and invalid transitions, partial and
complete parent aggregation, and inactive-store denial.

Remaining verification requires isolated PostgreSQL suborder races,
HTTP membership/permission isolation tests and a dedicated admin order
lifecycle view or an explicit approved alternative. No schema or migration
change was made and no live database or provider was accessed.

**Recommended first implementation phase:** Phase 1, completing the customer
session and vendor/store/staff workflows by wiring the existing APIs into the
web routes and closing only the proven authorization gaps. Do not start with a
new identity redesign or a rewrite of the existing vendor API.

### Phase 0 — Baseline and policy closure

**Purpose:** Turn the agreed product pivot into implementable decisions and
record actual repository status before coding.

**Subphases and deliverables**

- **0.1 Baseline:** Reconcile the current Prisma schema, migration history,
  API/UI routes, tests, and existing uncommitted identity/vendor work. Record
  which environment's migration state is unknown rather than querying it.
- **0.2 Decision gate:** Approve only the policies needed to start vendors
  and catalogue: launch category set, individual/business evidence,
  membership/permission semantics, product/variant needs, and how catalogue
  moderation works. Track later logistics and financial decisions for their
  dependent phases.
- **0.3 Contracts:** Agree resource owners, API boundaries, state ownership,
  kobo/currency representation, audit requirements, and migration review
  approach for the next phase.

**Included:** Goods Marketplace only; reuse assessment; open-decision log.
**Excluded:** Application changes, schema edits, migration creation or
execution, database access, deployment, other ecosystems.
**Dependencies:** None.
**Migrations:** None.
**Tests:** Documentation/review of existing test coverage; no new application
tests.
**Completion criteria:** Scope, first launch assortment, owners, constraints,
and phase-gating decisions are recorded; legacy drafts that conflict are
identified for reconciliation.

### Phase 1 — Identity, access, and vendor operations readiness

**Purpose:** Make existing account, vendor, store, and staff foundations
usable and correctly scoped without an identity redesign.

**Subphases and deliverables**

- **1.1 Authentication integration:** Reuse verified-account registration,
  login, refresh rotation, logout, and access guards. Complete browser session
  restoration, expired-session behavior, and customer/vendor/admin route
  boundaries. Add required recovery behavior only to the level approved for
  launch.
- **1.2 Permission/resource boundaries:** Define a least-privilege permission
  matrix for staff functions; provision initial staff access through a
  controlled, audited path; retain global staff roles only. Complete and test
  business/store membership invitation acceptance, revocation, and
  owner/manager/member actions needed by launch.
- **1.3 Vendor lifecycle UI/API:** Connect the existing application,
  approval, vendor, and store APIs to functional vendor/admin pages. Keep
  application review and suspension decisions audited. Resolve the current
  vendor-profile owner-cardinality mismatch only if launch workflows need
  multiple profiles per person/business.

**Included:** Customer account as a verified `User`, vendor applications,
individual/business review, store access, staff permissions, audit,
cross-tenant denial tests.
**Excluded:** SSO, social login, MFA, generic policy engine, public role
assignment, broad identity/profile redesign.
**Dependencies:** Phase 0; existing identity/vendor implementation and
worktree changes must be reviewed and preserved.
**Migrations:** None if existing schema is sufficient. Any confirmed
membership, permission, or ownership gap requires an approved Prisma change
and reviewed migration in this implementation phase; do not duplicate current
models.
**Tests:** Authentication and cookie/CSRF-origin integration; unauthorized
and forbidden HTTP cases; customer/vendor/staff resource-isolation tests;
application approval and membership lifecycle tests.
**Completion criteria:** A customer can sign in; an approved vendor can
manage an authorized store; an invited store member can obtain only approved
access; staff can review vendors under explicit permissions; cross-user and
cross-store access is denied and audited.

### Phase 2 — General-merchandise catalogue and inventory

**Purpose:** Let approved vendors list real, moderated, in-stock products
across the approved launch categories.

Architecture reference:
[Catalogue and Inventory Design](./product/CATALOGUE_AND_INVENTORY_DESIGN.md).
It defines the canonical catalogue/listing/variant/SKU boundaries, typed
attributes, moderation, media, and inventory/movement model for this phase.

**Subphases and deliverables**

- **2.1 Taxonomy and product data:** Category/subcategory administration,
  brands, product identity/SKU, descriptions, sale/base price, attributes,
  moderation states, and public visibility rules.
- **2.2 Variants and media:** Add category-relevant variants (for example
  size, colour, or model), variant SKU/price/availability rules, product
  image upload/order, and protected vendor evidence storage where approved.
- **2.3 Category attributes and variation configuration:** Implement
  category/brand/attribute/option and variation/category-rule administration.
- **2.4 Canonical catalogue products and variants:** Implement
  CATALOGUE_MANAGE-protected canonical product and variant APIs, normalized
  category attributes, option validation, lifecycle fields, search/filtering,
  and transactional audit events.
- **2.5 Vendor listings and pricing:** Vendor/store offers linked to canonical
  catalogue products and variants, vendor SKU and integer kobo pricing, listing
  lifecycle, ownership authorization, and audited administrative oversight.
- **2.6 Product media:** R2-backed canonical product and listing media,
  presigned upload finalization, media ordering, primary images and audited
  media lifecycle operations. No schema or migration is required because the
  existing catalogue and listing media models support these operations.
- **2.7 Catalogue and listing moderation:** CATALOGUE_MANAGE-protected
  canonical product and listing moderation queues, transitions, audit history,
  rejection/correction feedback, suspension/reinstatement, and vendor status.
  This phase excludes inventory and storefront delivery.
- **2.8 Inventory:** Store-owned locations and per-listing-variant balances;
  vendor-scoped overview/search/status filtering; one-time initial stock;
  reasoned, idempotent and row-locked adjustments; movement snapshots and
  transactional audit; configurable low-stock thresholds; and
  `CATALOGUE_MANAGE`-protected admin oversight. Checkout reservations and
  order-driven stock changes remain in Phase 4.
- **2.9 Public marketplace discovery APIs:** Anonymous, paginated PostgreSQL
  discovery and search; public category and brand browsing; product detail
  with canonical variants, public attributes/media, eligible vendor offers,
  NGN-kobo offer prices, and privacy-safe stock availability. Enforce canonical
  product, listing, store, vendor, variant, and inventory eligibility in the
  API. No new schema or migration is required.

**Included:** Broad approved categories, product brands/attributes/variants,
moderation, R2-backed product media if selected for launch, stock and
availability, and public read-only discovery APIs.
**Excluded:** Meilisearch, recommendation engine, bulk enterprise PIM,
multi-warehouse optimization, coupons, and unapproved category-specific
fields.
**Dependencies:** Phase 1 and approved category/variant/moderation decisions.
**Migrations:** The inventory foundation already contains location, balance,
and movement models. Phase 2.8 adds a per-balance low-stock threshold and
nullable movement before/after snapshots; legacy movements remain without
fabricated snapshots. Review and apply migrations only to a designated
development/test database.
**Tests:** DTO/schema validation; cross-store authorization; initialization,
zero stock, adjustment limits, computed status, movement pagination, audit
atomicity, and concurrent stock operations; image authorization and
URL/object-key handling.
**Completion criteria:** Admin can manage taxonomy and moderate; a vendor can
create a valid product/variant and stock; public APIs expose only approved,
published catalogue products and eligible active offers from active stores.

### Phase 3 — Customer discovery, account, cart, and addresses

**Purpose:** Deliver the customer shopping surface needed to build an
accurate multi-store checkout.

**Subphases and deliverables**

- **3.1 Storefront integration:** Customer-facing marketplace homepage,
  category pages, product/store pages, and integration with the Phase 2.9
  discovery APIs. Public discovery/search APIs are delivered in Phase 2.9;
  this subphase adds no server-side search infrastructure.
- **3.1 implementation status:** The Next.js storefront routes now integrate
  the public marketplace API: `/`, `/search`, `/categories`, category detail
  routes, `/brands`, brand detail routes, `/products/{slug}`, and `/cart`.
  The layout uses server rendering for discovery data and an isolated client
  component for product gallery, variant, and vendor-offer selection. Price
  formatting converts integer NGN kobo strings without floating-point arithmetic.
  The cart is an explicit empty-state entry point only; cart persistence,
  checkout, orders, payment, and delivery are not included in this subphase.
- **3.1 cart implementation status:** Phase 3.1 adds a browser-persistent
  guest cart and a database-backed authenticated customer cart. Guest state
  stores only listing-variant identity and quantity; it is server-validated
  and merged once into the authenticated cart after login. An authenticated
  cart line identity is the listing variant, which uniquely identifies the
  canonical product, selected offer/store, and mapped catalog variant. Cart
  lines use server-derived sale/base NGN kobo prices and preserve a price
  snapshot for visible price-change warnings. Cart mutations revalidate
  listing, store, vendor, variant, and active-location stock; they do not
  reserve stock. Checkout remains excluded.
- **3.2 Customer address management:** Authenticated customers can create,
  list, retrieve, update, delete, and set a default among their structured
  Nigerian delivery addresses through `/api/v1/addresses`; the account UI is
  `/account/addresses`. Address rows are owner-scoped, lifecycle-audited with
  minimized metadata, and do not claim delivery serviceability. The first
  address becomes default; deleting a default promotes the oldest remaining
  address; deleting the last leaves no default. A partial unique database
  index and per-user transactional lock protect default changes. Cart behavior
  remains independent and checkout/order address snapshots remain Phase 4.

**Included:** Real database-backed catalogue only; signed-in shopping;
category-aware discovery; delivery address entry/selection.
**Excluded:** Guest checkout/cart, wishlist, advanced search service,
recommendations, reviews, and unsupported promotion mechanics.
**Dependencies:** Phase 2; Phase 1 authentication.
**Migrations:** Phase 3.1 adds cart/cart-item ownership and uniqueness
constraints. Phase 3.2 adds customer address records, ownership, and a
partial unique index for the default address. Phase 4 adds immutable order
delivery-address snapshots.
**Tests:** Search/filter/sort and visibility tests; cart cross-store behavior,
ownership and stale price/stock handling; address isolation and validation;
web/API contract tests.
**Completion criteria:** A customer can discover a real product, inspect its
price/variant/availability, put products from at least two stores in one
cart, and manage owned delivery addresses without coupling them to the cart.

### Phase 4 — Checkout, parent/suborders, Paystack, and ledger capture

**Purpose:** Create the first financially correct, payment-verified
multi-vendor order path.

**Subphases and deliverables**

- **4.1 Quote and order creation:** Server quote; final product, variant,
  price, stock, address, zone, and fee revalidation; atomic stock reservation;
  one parent order, one child suborder per store, immutable item and address
  snapshots, idempotency, and payment-pending state.
- **4.1 implementation status:** Phase 3.3 order creation is implemented with
  `/api/v1/checkout`, `/api/v1/checkout/validate`,
  `/api/v1/checkout/orders`, `/api/v1/orders`, and owned order detail
  retrieval. It creates exactly one parent order and one suborder per store,
  snapshots address/items/prices, reserves active-location inventory
  transactionally, and keeps the order PENDING_PAYMENT/UNPAID. Delivery fees
  are not estimated or charged. Reservations record a configurable 30-minute
  expiry and an idempotent server-side expiry worker releases them from unpaid,
  unverified orders.
- **4.1-B checkout/inventory validation status:** The checkout architecture,
  multi-store splitting, address/price/stock revalidation, idempotency keys,
  serializable transactions and reservation expiry were reviewed. A real
  PostgreSQL 18.6 test gate now passes persisted multi-vendor creation,
  insufficient-stock rollback, limited-stock concurrency, same-key
  deduplication, and different-key competition in a dedicated loopback
  `_test` database. Reservation expiry/payment races remain deferred.
- **4.2 Payment and financial posting:** Paystack initiation; server-side
  verification and signed/idempotent webhook processing; payment/order
  reconciliation states; ledger account mapping and balanced capture/
  allocation postings; customer payment outcome and order confirmation.
- **4.2 implementation status:** Phase 3.4 is implemented with authenticated
  Paystack initialization, server-side verification and signed webhook
  handling, payment-attempt and webhook-deduplication records, discrepancy
  capture, customer payment/history APIs and UI, idempotent order confirmation,
  and paid reservation consumption. Live migrations and live provider calls
  remain deployment-gated.
- **4.3 Vendor fulfilment:** Authenticated store owners and active managers
  manage only their store suborders. The implemented lifecycle is
  `PENDING_PAYMENT -> CONFIRMED -> PROCESSING -> FULFILLED`; vendor
  `FULFILLED` means ready for dispatch, not delivered or completed. Vendor
  actions record transactional audit history and cannot consume inventory,
  change payment, edit snapshots, or alter parent completion. Store-scoped
  list/detail APIs and vendor dashboard routes provide pagination, filtering,
  search, metrics and duplicate-transition protection. No Prisma schema or
  migration change is required for this phase.
- **4.3 First integration gate:** Test the full browse-to-paid-order flow
  using controlled provider responses and the Paystack sandbox where
  available. No provider redirect alone may mark an order paid.

**Included:** Multi-store checkout; parent/child relationship; stock safety;
server-calculated totals in kobo; Paystack; idempotency; append-only,
double-entry financial records and commission snapshot inputs.
**Excluded:** Settlement payout, wallet/escrow, unsupported split payment,
unapproved promotions/tax, and any provider call inside a database
transaction.
**Dependencies:** Phases 0-3; approved price/discount, delivery fee,
commission, allocation, reservation expiry, and ledger chart decisions.
**Migrations:** Add order, suborder, item snapshot, inventory reservation,
payment/event, commission snapshot, and minimum ledger models/constraints.
Use reviewed, forward-only migration scripts; test against an isolated
database, never a production/Neon target.
**Tests:** Transaction and concurrency tests; duplicate/out-of-order webhook;
provider amount/currency/reference mismatch; failed payment and stock release;
idempotent retry; parent/suborder total reconciliation; ledger balance and
financial source trace. Run API/database integration tests before continuing.
**Completion criteria:** Repeated or forged client/provider signals cannot
create a paid order twice; a successful verified parent payment creates
correct child orders, consumes/reserves stock once, and posts balanced
financial entries.

### Phase 5 — Vendor fulfilment, operations, and delivery

#### Phase 5.0 — Administrative parent-order visibility

**Status: implemented as a read-only admin experience.** Existing
`LOGISTICS_VIEW` staff permission protects `GET /api/v1/admin/orders` and
`GET /api/v1/admin/orders/:orderId`. The web app provides `/admin/orders` and
`/admin/orders/[orderId]` with bounded search, lifecycle/payment/fulfilment,
date, customer and vendor/store filters, pagination, immutable order-item
snapshots, payment/refund/shipment history and related audit activity.
Opening an order detail is audited as `ADMIN.ORDER_VIEWED`. No schema change
or migration is required.

**Limitations:** this phase exposes no administrative lifecycle mutations.
The existing supported operations remain in vendor fulfilment, logistics and
finance services; no parent-order cancellation, inventory release, payment
adjustment, refund or payout behavior is added. A dedicated order-read
permission may be considered later alongside staff-role and permission
provisioning.

**Purpose:** Move each paid suborder from vendor acceptance through a
recorded customer delivery without building fleet software.

**Subphases and deliverables**

- **5.1 Vendor operations:** Store-scoped incoming suborder dashboard,
  accept/reject, pick/pack/preparation, handoff, stock exceptions, and
  customer/vendor order detail.
- **5.2 Delivery and operations:** Approved zones/fees, delivery creation per
  eligible suborder, manual assignment to internal personnel/approved
  courier/vendor mode, pickup/dispatch/transit/delivered/failed states,
  references/proof, reattempt/return exception handling, and operations
  parent/suborder view.
- **5.3 Customer tracking/notifications:** Order history/details, independent
  child delivery tracking, and the approved minimum transactional
  notifications.

**Included:** Operations audit, exception queues, delivery assignment/status,
basic support lookup, fulfilment and tracking.
**Excluded:** Fleet routing/telematics, driver marketplace, automatic
courier allocation, mandatory external courier integration, and speculative
worker infrastructure.
**Dependencies:** Phase 4 and approved delivery operating model, zones,
fees, status rules, proof, and failure policy.
**Migrations:** Add only delivery zone/fee, delivery/assignment/status
history, and any minimal fulfilment event records selected by the design.
**Tests:** Vendor/store isolation; invalid transition tests; sibling
suborders progress independently; delivery assignment and proof permissions;
failed/retry/return cases; customer tracking authorization; notification
idempotency. Run an integrated payment-to-delivery test.
**Completion criteria:** A verified paid order can be accepted and prepared
by the correct vendor, assigned through the launch delivery model, delivered
or escalated, and tracked by the customer and authorized operations staff.

### Phase 6 — Refunds, reconciliation, vendor earnings, and settlement

**Purpose:** Close the transaction financially, from paid delivery through
reconciled vendor earnings and controlled payout.

**Subphases and deliverables**

- **6.1 Exceptions and refunds:** Customer cancellation/return request;
  state/quantity/amount eligibility; item-level refund allocation; Paystack
  refund processing; compensating ledger entries; operational reason and
  audit history.
- **6.2 Earnings and payout:** Payable eligibility from ledger entries under
  an approved delivery/return hold policy; vendor earnings/commission
  statement; settlement request; permission-scoped approval/rejection;
  idempotent payout, definitive failure handling, provider reference, and
  reconciliation. Permit a new payout attempt only under an approved retry
  policy and authoritative provider evidence.
- **6.3 First complete transaction milestone:** Run and retain an integrated
  test and acceptance walkthrough from real catalogue browsing through
  verified payment, vendor fulfilment, delivery confirmation, financial
  reconciliation, and approved vendor settlement.

**Included:** Integer-kobo financial calculations, immutable ledger,
commission/fee snapshots, item-level refund/adjustment, settlement approval,
payout state, finance/admin/vendor views, reconciliation and audit.
**Excluded:** Editable vendor balances, unapproved escrow/wallet, automated
settlement schedules, partial payable settlement unless separately designed,
and assumed Paystack transfer capabilities.
**Dependencies:** Phases 0-5; approved commission/fee/tax/refund/eligibility/
hold and payout decisions, Paystack account capability, and finance chart
mapping.
**Migrations:** Add approved refund/item allocation, settlement/payable
allocation, payout/reconciliation, and required ledger references. Preserve
append-only posted-journal semantics and foreign-key/source integrity.
**Tests:** Refund cannot exceed captured or item refundable amount; ledger
reversals balance; settlement eligibility/approval segregation; payout
idempotency, concurrency, ambiguous outcome reconciliation, and any approved
retry policy; duplicate reconciliation event; no double settlement;
order-to-ledger-to-payout trace. End-to-end and provider-sandbox tests are
mandatory at this phase.
**Completion criteria / first milestone:** One customer purchase can be
successfully paid, split into vendor suborders, fulfilled, delivered,
reconciled, and settled to the vendor with an approval and auditable provider
or approved transfer reference. This is the first end-to-end MVP milestone.

### Phase 7 — Launch operations and production readiness

**Purpose:** Demonstrate that the transaction can be supported and recovered
in the intended production environment.

**Subphases and deliverables**

- **7.1 Operational readiness:** Customer support access, staff role review,
  audit/finance exception queues, notification monitoring, support scripts,
  and operational ownership/escalation.
- **7.2 Release readiness:** Staging migration rehearsal, backup/restore
  proof, secret and permission review, accessibility/UX review, load/query
  checks, observability/alerts, incident response, and launch sign-off.

**Included:** Only production controls for the agreed Goods launch scope.
**Excluded:** New ecosystem work, multi-country readiness, mobile, broad
analytics, and scaling infrastructure without measured need.
**Dependencies:** Phase 6 milestone; all launch policies and operational
owners assigned.
**Migrations:** Rehearse the reviewed migration chain on staging; production
changes require a separate release approval and rollback/forward-fix plan.
**Tests:** Full critical-path unit/API/database/provider-sandbox tests;
end-to-end happy path and failure paths; authorization matrix; migration
rehearsal; backup restore; load and monitoring/alert checks.
**Completion criteria / launch-ready:** Product, operations, finance, and
security owners sign off; no unresolved critical authorization or financial
invariant; support can investigate failed payment, fulfilment, delivery,
refund, and payout; production secrets, monitoring, backups, and recovery
are verified.

## Sequential execution rules

1. Complete each phase exit criteria before starting its dependent phase;
   review existing implementation before replacing it.
2. Every schema change is designed, reviewed, and tested in its phase. Do not
   create migrations in advance or apply them to an unapproved database.
3. Keep provider calls outside database transactions and make retries
   idempotent.
4. Use PostgreSQL integration tests against an isolated test database and
   never against production/Neon. Use Paystack sandbox credentials only in
   controlled integration environments.
5. Add asynchronous infrastructure only when an approved workflow needs
   durable work that the existing API/outbox pattern cannot safely handle.

## Later roadmap boundary

After Goods launch, Services, Storage, Affiliate, and Agents require their own
approved scope and transaction-specific policy. Flutter follows a stable
versioned API. Their earlier outline is retained in the superseded reference
below and in [Master Architecture](./architecture/MASTER_ARCHITECTURE.md);
none is a dependency for this Goods MVP.

---

# Superseded long-range roadmap (reference only)

## Roadmap principles

Spacimore is planned as five interoperable marketplace ecosystems on shared
platform foundations. This roadmap is a phased delivery plan, not an
instruction to implement the entire platform in one operation. Each phase
needs an approved scope, measurable acceptance criteria, tests, security and
operational review, and any required Prisma migration before dependent
production work begins.

The backend remains a NestJS modular monolith. Domain-specific workflows and
transaction records stay in their owning modules; shared capabilities are
reused only where semantics genuinely match. No ecosystems are assumed to
launch simultaneously.

## Stage A — Platform foundation (completed)

Preserve the completed foundation phases:

1. **Monorepo:** pnpm workspaces, Turborepo, workspace layout, base
   documentation, and repository checks.
2. **Web application:** Next.js App Router, TypeScript, Tailwind CSS, ESLint,
   and a minimal app foundation.
3. **API application:** NestJS modular-monolith foundation, versioned
   `/api/v1` API, Swagger, health endpoint, environment loading, and tests.
4. **Database design and integration:** approved Nigeria-first goods
   marketplace database decisions, Neon PostgreSQL and Prisma ORM 7.10.1
   connectivity foundation. The current schema/migration history now includes
   identity, business, audit, vendor-application, vendor-profile, store, and
   store-membership foundations; catalogue and transaction models remain
   unimplemented.

Detailed ecosystem architecture and the expanded roadmap are documented
before the first identity feature phase.

## Stage B — Shared platform foundations

Build only the cross-cutting capabilities required by the launch ecosystem;
extend them when later ecosystems have approved requirements.

### B1. Identity and access control

- Email-based account identity separated from Argon2id password credentials.
- Secure email verification/recovery challenges and multiple authenticated
  sessions with hashed, rotating refresh tokens, reuse detection, individual
  logout, and logout-all.
- Global roles limited to `SUPER_ADMIN`, `ADMIN`, `OPERATIONS`, and
  `CUSTOMER_SUPPORT`, with explicit least-privilege permissions. Marketplace
  capabilities are specialized profiles owned by their ecosystem modules,
  not global roles.
- Backend authorization combines staff RBAC with resource ownership,
  business-scoped membership, and later mandate/profile checks. A role never
  grants ownership or unrestricted resource access.
- Append-only security audit for credential/session and privileged
  authorization events, with secret-free metadata.

**Design checkpoint (historical):** see
[Identity Schema Design](./database/IDENTITY_SCHEMA_DESIGN.md) for the
logical entities, constraints, security design, and unresolved policy
decisions. Identity models and migration files now exist; the active roadmap
above governs remaining implementation and never assumes those migrations
have been applied to an environment.

#### Phase 5.1.3 onward implementation gates

1. Resolve email normalization, password/session/refresh retention,
   verification/recovery, staff permission matrix/bootstrap, business
   membership, and audit/privacy policies that block implementation.
2. Map the approved identity design to Prisma 7.10.1, review relation/delete
   behavior and generated SQL, add custom partial indexes/check constraints,
   then validate on a designated development/test database only.
3. Implement account and Argon2id credential services, email challenge
   lifecycle, safe errors, rate limits, DTO/log redaction, and account-state
   transitions.
4. Implement sessions and refresh rotation with transactional conditional
   token consumption, successor lineage, replay-triggered session
   revocation, individual logout, and logout-all.
5. Implement protected staff role/permission management and audit. Confirm
   role checks cannot bypass resource ownership.
6. Add business membership only with approved scoped roles, invitations,
   acceptance, revocation, and owner-transfer policy.
7. Test concurrency, reuse, session revocation, uniqueness, authorization
   denial, business isolation, audit redaction, and migration constraints;
   run API checks and retain health/Swagger regressions.
8. Add Goods `VendorProfile` in the goods phase, not identity migration.
   Enforce exactly one User-or-Business owner, permit multiple profiles per
   user, and scope all vendor access. Add other ecosystem profiles in their
   own phases.

**Depends on:** completed API and database foundation. **Enables:** every
ecosystem.

### B2. Profiles, business membership, and verification

- Separate account identity from vendor and other specialized profiles.
- Goods MVP vendor profiles may belong to individuals or registered
  businesses; one user may own or be associated with multiple vendor
  profiles, and a vendor may own multiple stores.
- Shared Business and BusinessMembership represent business identity and
  scoped membership. Membership is not global authorization or proof of
  ownership of every business resource.
- Define verification evidence, reviewer process, access, and retention
  before storing sensitive information.

**Depends on:** B1. **Enables:** goods onboarding, services, storage,
affiliates, and agents.

### B3. Location and addresses

- Country-explicit addresses and locations with Nigeria as initial scope.
- User delivery addresses and transaction-time snapshots.
- Reusable location references suitable for service coverage, facilities, and
  managed listings without prematurely standardizing all geo workflows.

**Depends on:** B1. **Enables:** goods delivery, service coverage, storage,
and agent listings.

### B4. Media

- Protected media/document storage behind backend authorization.
- Object-storage integration (planned Cloudflare R2) when required.
- Store metadata and object references; define access and retention policy
  for sensitive documents.

**Depends on:** B1/B2. **Enables:** goods catalogue and later listings.

### B5. Messaging and notifications

- Establish notification and messaging requirements from initial workflows.
- Add email/SMS delivery using planned Resend and Termii integrations only
  when the applicable flows are scoped.
- Add delivery tracking, retry/outbox, and user preferences as required.

**Depends on:** B1 and applicable profile/workflow phases. **Enables:** all
ecosystems' customer and operational communications.

### B6. Audit and support foundation

- Audit privileged access, profile/verification decisions, and financial
  state transitions with actor, target, time, request correlation, and
  minimized metadata.
- Establish support access controls and escalation process before exposing
  sensitive customer or vendor records.

**Depends on:** B1. **Enables:** administrative operations and all launch
workflows.

### B7. Financial foundation

- Implement append-only double-entry ledger with per-currency balancing,
  immutable posted journals, compensating entries, and idempotency.
- Establish account mapping and domain source references without inventing
  commission rates, tax, fee treatment, or earnings timelines.
- Add transaction and concurrency tests; make duplicate processing safe.

**Depends on:** B1, database foundation, and finance-owner decisions.
**Enables:** payments, commissions, refunds, and settlements.

### B8. Payments and reconciliation

- Integrate Paystack for initial customer payment flows after verifying
  account capabilities and provider behavior.
- Verify provider events server-side, compare amount/currency against domain
  transaction, enforce idempotency, and maintain auditable reconciliation.
- Keep provider calls outside database transactions; persist verified results
  atomically with state and ledger changes.

**Depends on:** B7 and approved payment/webhook policy. **Enables:** goods
checkout, services, storage, and later affiliate qualification.

### B9. Settlements

- Build vendor payable eligibility, settlement requests, administrative
  approval/rejection, payout submission, failure handling, and audit history.
- Use Paystack payout only if supported and enabled.
- Establish processing and retry policies without assuming timelines.

**Depends on:** B6-B8 and approved payout/earnings policies. **Enables:**
goods vendor finance and later applicable recipient settlements.

## Stage C — Goods Marketplace (recommended first MVP)

### C1. Vendor and store operations

**M2 implementation status:** implemented in the NestJS API and Next.js route
foundation, including vendor applications, approval transactions, vendor
profiles, unique-slug stores, store membership, staff permissions, ownership
checks, audit events, migration SQL, and focused tests. The migration is
create-only and has not been applied to any local or remote database.

**M2R1 authentication status:** login, signed access JWTs, refresh rotation,
current-session logout, logout-all, `/auth/me`, HTTP access guards, and
request-principal integration are implemented. Real HTTP authentication tests
are included. No migration is required for authentication.

**M2R2 remediation status:** primary application submission, conditional
lifecycle transitions, self-approval prevention, store owner/manager/member
authorization, vendor store-status transitions, final-state application
validation, uniqueness race handling, and repeatable staff permission
provisioning are implemented. Remaining M2 concurrency verification depends on
the optional designated local PostgreSQL test database.

- Complete individual/business onboarding and approved verification.
- Support one vendor with multiple stores and server-side ownership checks.
- Add operational review and audit.

**Depends on:** B1-B4 and B6.

### C2. Catalogue and inventory

- Add categories, products, attributes, product media, and approved SKU and
  moderation rules.
- Track inventory per product and warehouse with concurrency-safe changes.
- Add variants, stock movements, or reservations only when MVP requirements
  are settled.

**Depends on:** C1, B3/B4.

### C3. Pricing, cart, and checkout

- Define price, discount, shipping, tax, and rounding allocations before
  implementation.
- Build carts and checkout across multiple stores.
- Create a parent order and distinct vendor/store suborders.
- Snapshot item name, SKU, vendor/store, price, quantity, currency, and
  applicable vendor/category commission terms.
- Protect inventory and order creation transactionally; do not make provider
  network calls inside the database transaction.

**Depends on:** C1-C2, B7-B8, and approved allocation policies.

### C4. Order payment and fulfillment

- Verify Paystack payment before paid-state transitions.
- Implement parent/suborder lifecycle, fulfillment, shipment tracking needed
  for launch, and customer/vendor notifications.
- Provide operational status and support tools.

**Depends on:** C3, B5-B8.

### C5. Returns, refunds, and vendor finance

- Define cancellation/return/refund policy and item-level refund allocation.
- Reverse or adjust financial entitlements using compensating ledger entries.
- Request vendor settlements with required administrative approval and
  auditable provider outcome.
- Reconcile provider payments, refunds, and payouts.

**Depends on:** C4, B6-B9, owner-approved policies.

**Goods MVP exit gate:** end-to-end onboarding, catalogue, stock-safe
multi-store checkout, verified payment, parent/suborders, fulfillment,
item-level refund handling, ledger correctness, admin-approved settlements,
support, and production readiness criteria pass.

## Stage D — Services Marketplace

1. Define professional identity/verification and service categories.
2. Add professional profiles, skills, coverage, service listings/packages,
   and approved availability rules.
3. Support fixed-price purchase and request-a-quote workflows as distinct
   pricing paths; do not assume one model suits every service.
4. Add booking/service-order lifecycle, schedule conflict handling,
   rescheduling/cancellation, completion evidence, and payment integration.
5. Add reviews and disputes tied to verified service transactions.
6. Connect service transactions to shared ledger, approved commission policy,
   refunds/adjustments, settlement, support, audit, and notifications.

**Depends on:** B1-B8 and goods MVP operational learnings. Product approval is
required for pricing, cancellation, completion, refunds, and payout policies.

## Stage E — Storage Marketplace

1. Define owner verification and facility/listing vocabulary.
2. Decide fixed units versus divisible capacity; evaluate pricing, operational
   measurement, concurrent reservation, and user experience.
3. Define availability, reservation holds/expiry, overlap prevention, and
   occupancy invariants before implementing booking.
4. Add facilities, listings, units or capacity allocations, reservations,
   rental agreements, rental periods, intake, access, retrieval, extensions,
   cancellations, and disputes as approved.
5. Add rental payments and financial lifecycle through shared payment and
   ledger interfaces.

**Depends on:** B1-B8, location/media, and owner-approved capacity, access,
liability, cancellation, and dispute policies.

## Stage F — Affiliate & Marketing Marketplace

1. Define affiliate eligibility, verification, campaign governance, and
   eligible source transaction types.
2. Add affiliate profiles, campaigns/offers, enrollment, and tracking links.
3. Implement click/attribution records with approved privacy, attribution
   window, and fraud requirements.
4. Record conversions only against qualifying verified domain transactions.
5. Calculate commission events, adjustments/reversals, and settlements
   through the shared financial engine.
6. Add monitoring and fraud-prevention controls before broad rollout.

**Depends on:** B1, B6-B9; at least one source ecosystem transaction flow;
approved attribution, commission, fraud, privacy, and settlement policies.

## Stage G — Agents Marketplace

1. Define agent verification and owner/business relationships.
2. Establish enforceable mandates with scoped resources, actions, start/end,
   revocation, and audit. Obtain legal approval for the mandate model.
3. Add approved listing categories and managed listings while preserving the
   owner's ownership and authority.
4. Add leads, inquiries, appointments/viewings, and offers where appropriate.
5. Add compensation agreements only after legal, financial, and product
   approval; link relevant events to source transactions and ledger.
6. Add disputes and support access rules.

**Depends on:** B1-B6, resource-level authorization, and approved mandate,
ownership, compensation, and dispute policies.

## Stage H — Shared marketplace features

Deliver shared features when their semantics and launch requirements are
known:

- Search and discovery, initially using fit-for-purpose database queries;
  evaluate Meilisearch only after measured need.
- Reviews and trust/reputation linked to verified transactions and moderated
  under approved policies.
- Promotions and coupons with explicit funding, stacking, and allocation
  rules.
- Support and disputes with domain-aware evidence and permissions.
- Analytics and recommendations with privacy, access, and data-quality
  controls.

**Depends on:** the relevant ecosystem transactions and trust/support
policies. Do not force all ratings, disputes, or promotions into identical
domain rules.

## Stage I — Admin and operations

Build protected internal capabilities for:

- Staff authentication, least-privilege RBAC, resource-scoped access, and
  audit.
- User/profile verification, vendors, professionals, storage owners,
  affiliates, and agents as each ecosystem launches.
- Catalogue/listing moderation, orders/bookings/rentals, support, disputes,
  and platform settings.
- Payment/refund/commission/settlement operations, administrative settlement
  approval, reconciliation queues, and exception handling.

**Depends on:** B1/B6 and the corresponding domain workflows. Administrative
actions must use backend authorization and produce audit records.

## Stage J — Production readiness

- Security threat modeling, dependency and access reviews, privacy and
  jurisdiction review, secure secret management, and incident response.
- Performance and load testing for the actual launch scope; database query
  and index review.
- Reliability, observability, structured redacted logs, alerts, health
  checks, backups, restore exercises, and recovery targets.
- Unit, integration, end-to-end, concurrency, payment webhook, idempotency,
  and reconciliation tests.
- CI/CD, migration review/rollback strategy, deployment gates, staging
  validation, and controlled rollout.
- Accessibility, UX quality, customer support readiness, and launch
  acceptance sign-off.

**Depends on:** the agreed initial launch scope and all of its critical
workflows.

## Stage K — Mobile and expansion

- Build Flutter clients against the stable, versioned `/api/v1` API, with
  mobile-specific secure session and push-notification design.
- Expand country by country only after currency/minor-unit, tax, payment,
  verification/KYC, privacy, retention, support, and operational requirements
  are approved.
- Scale infrastructure based on measured needs. Consider Redis, BullMQ,
  Meilisearch, and additional deployment capacity incrementally.

**Depends on:** stable API contracts, production readiness, and explicit
regional launch approval.

## Recommended launch order and dependencies

Recommended order:

1. Shared foundation needed by the first launch.
2. Goods Marketplace MVP.
3. Services Marketplace.
4. Agents Marketplace.
5. Storage Marketplace.
6. Affiliate & Marketing Marketplace.

This keeps the first release focused on the already-approved goods
marketplace, while using its operational evidence to refine shared
capabilities. Services can follow on the shared identity, trust, and finance
base. Agents can follow services, or proceed earlier only if mandate and
authorization policies are ready. Storage is sequenced after capacity and
conflict semantics are decided. Affiliates follow verified source transactions
and approved attribution/fraud policy. The order can change with product-owner
approval; no two ecosystems are required to launch together.

See [Master Architecture](./architecture/MASTER_ARCHITECTURE.md),
[Ecosystems](./product/ECOSYSTEMS.md), and
[Database Architecture](./database/DATABASE_ARCHITECTURE.md) for aligned
boundaries and approved constraints.

# Spacimore Marketplace MVP Scope

## Purpose and priority

Phase 3.9 is a launch-readiness and operational-verification phase. It does not
add marketplace features and does not authorize live financial operations,
migrations or deployment.

This document is the active product boundary for the first Spacimore release.
The first release is a general-merchandise, multi-vendor Goods Marketplace,
not a cosmetics-only catalogue or a single-vendor storefront. It must support
a deliberately selected launch assortment across multiple categories and
subcategories, with category-relevant attributes and variants.

The MVP succeeds when one customer can browse and buy goods from one or more
stores, vendors can fulfil their suborders, operations can coordinate
delivery, finance can reconcile the payment and calculate vendor earnings,
and an authorized operator can approve and record settlement. The first
complete transaction is the priority over theoretical completeness.

This is a planning document. It does not authorize implementation, schema
changes, migrations, database access, or deployment. The sequential plan is
in [Development Roadmap](../DEVELOPMENT_ROADMAP.md), and the transaction
sequence is in [Marketplace Operational Flow](../architecture/MARKETPLACE_OPERATIONAL_FLOW.md).

## Product boundary

### Included in the Goods MVP

- A public marketplace homepage, category/subcategory navigation, product
  search, basic filters and sorting, and store/product detail pages.
- General merchandise from multiple approved categories, including
  electronics, fashion, footwear, sportswear, home and kitchen, beauty,
  accessories, baby products, and other launch-approved categories.
- Product brands, images, sale pricing where applicable, availability,
  specifications/attributes, and variants such as size, colour, or model
  where the product requires them.
- Customer account, saved delivery addresses, a signed-in cart that can span
  stores, checkout, order history/details, tracking, and transactional order
  notifications.
- Individual and registered-business vendor applications, review, approval,
  store management, store-scoped staff access, product moderation, catalogue,
  stock, vendor order processing, earnings, and settlement history.
- Parent orders with vendor/store suborders, server-calculated NGN-kobo
  totals, verified Paystack payment, auditable financial allocation,
  delivery, eligible cancellation/return/refund workflows, and controlled
  settlement.
- Marketplace administration and operations for the launch workflows:
  customers and vendors, catalogue moderation, orders, payments, delivery
  coordination, finance exceptions, staff permissions, and audit history.

### Explicitly excluded from this release

- Services, Storage, Affiliate, and Agents ecosystems.
- Flutter applications.
- Microservices, a mandatory dedicated worker service, Redis/BullMQ, or a
  separate search cluster before measured need.
- A complete fleet-management product, automated courier dispatch, or
  mandatory third-party courier API integration.
- Guest-cart checkout, wishlists, reviews, advanced promotions/coupons,
  recommendations, multi-country launch, or complex analytics unless a
  launch decision explicitly makes one necessary.
- A wallet, escrow product, or mutable vendor-balance source of truth.

Phase 3.7 adds controlled refunds, refund history, reconciliation runs,
discrepancy resolution and a finance operations dashboard.

Phase 3.8 adds vendor earnings, an immutable ledger, a provisional configurable
commission policy, delivered-suborder settlement eligibility, per-store
settlement batches, mock payout orchestration and vendor/admin finance
dashboards. It does not make Paystack collected funds a withdrawable balance
and does not initiate live transfers. A 5% provisional default commission and
seven-day delivery hold are recorded as unresolved policy assumptions.

Discounted product prices are in scope; coupon/promotion campaigns and their
funding/allocation rules are not assumed. Basic category-aware attributes and
needed variants are in scope; a universal product-information-management
platform is not.

## Storefront scope

The Phase 3.0 Next.js storefront provides anonymous marketplace discovery:
homepage, search, category browsing, brand browsing, product detail, variant
selection, eligible vendor-offer selection, and stock presentation. Search and
filter state are represented in URL query parameters. Product prices are
rendered from integer NGN-kobo strings. The UI does not create ratings,
reviews, discounts, promotions, delivery promises, or cart state.

The header includes a cart count entry point and account/login navigation.
Phase 3.1 provides a browser-persistent guest cart and a PostgreSQL-backed
authenticated customer cart. Guest cart state stores no prices or stock
claims; it is server-validated when displayed and merged after sign-in.
Cart lines identify listing variants rather than canonical products alone,
so two vendors and multiple variants remain distinct. Server-derived integer
NGN-kobo sale/base prices, price-change warnings, availability issues, and
quantity controls are in scope. Phase 3.3 also provides authenticated
checkout, one parent order, store suborders, immutable purchase/address
snapshots, and active inventory reservations in PENDING_PAYMENT/UNPAID state.
Phase 3.4 adds Paystack initialization and verified server-side payment
confirmation for existing orders. Refunds, delivery fees, fulfilment, ledger
capture, and settlement remain excluded or later-phase work. Phase 3.2 address
management is a separate customer
account feature used by checkout and does not mutate an existing order snapshot.

Phase 3.5 provides store-scoped vendor fulfilment for paid suborders:
owners and active managers can view authorized suborders, begin processing,
prepare products and mark an order ready for dispatch. `FULFILLED` on a vendor
suborder is the readiness state; it does not mean delivered or completed.
Customer address snapshots and purchased item snapshots are read-only and are
restricted to the authorized store. Fulfilment transitions use transactional
status checks and audit history. They do not consume inventory again, change
payment status or totals, create logistics assignments, or complete the parent
order. Logistics, delivery tracking, handover and delivery completion remain
later-phase work.

Phase 3.6 adds manual operations logistics on each fulfilled vendor suborder.
Operations staff can schedule and confirm pickups, assign internal staff or
recorded providers, dispatch shipments, record delivery outcomes and preserve
append-only event history. Vendor and customer views disclose only their
authorized logistics progress. Failed deliveries and exceptions do not cancel
orders, refund customers or mutate inventory.

## Repository baseline observed

The current worktree has a pnpm/Turborepo monorepo, a Next.js web app, a
NestJS modular-monolith API, Prisma/PostgreSQL integration, Swagger, and a
reserved worker workspace. The API schema includes identity, vendor/store,
catalogue, listing, media, and inventory foundations. Cart, address, order,
delivery, payment, refund, ledger, and settlement models remain future work.

Existing API implementation to reuse:

- Account registration, email verification through a database outbox,
  Argon2id password hashing, login, signed short-lived access JWTs, rotating
  hashed refresh tokens, logout/logout-all, and `/auth/me`.
- Access/principal guards, staff permission checks, trusted-origin checks,
  permission-provisioning SQL, and append-only audit helpers.
- Individual/business vendor applications, review/approval, vendor profiles,
  store creation and status, store membership records, ownership checks, and
  vendor/admin API controllers.
- Focused identity, authentication HTTP, and vendor onboarding tests.

Existing web routes include login and vendor/admin route foundations, but
the marketplace homepage is a placeholder and vendor/admin pages are not yet
an end-to-end operational console. The browser auth helper keeps the access
token in memory and uses the refresh cookie; protected customer/vendor/admin
journeys still need consistent session restoration, route behavior, and API
integration.

Migration directories cover identity, verification email delivery,
vendor/store management, staff permissions, catalogue/media, and inventory
foundations. Their presence does not establish whether any environment has
applied them; this assessment did not access a database.

### Existing constraints and gaps to account for

- Global `UserRole` values are staff roles (`SUPER_ADMIN`, `ADMIN`,
  `OPERATIONS`, `CUSTOMER_SUPPORT`). A customer is an authenticated user, not
  a public role grant. Vendor authority comes from vendor/store ownership and
  scoped membership, not from changing a global role.
- Store membership supports owner/manager/member concepts, but the current
  API has no member acceptance flow. Registered-business membership and
  store-level authorization also need an explicitly tested relationship.
- The current schema makes `VendorProfile.userId` unique and required and
  makes `businessId` unique when present. This does not match older design
  text proposing multiple vendor profiles per person/business. Decide whether
  the broader cardinality is actually needed for launch before expanding it;
  do not redesign identity speculatively.
- Staff permission provisioning exists for vendor operations and the
  `CATALOGUE_MANAGE` catalogue-administration scope. The catalogue permission
  is assigned to `ADMIN`; `SUPER_ADMIN` access remains a server-side bypass.
  Other operational, logistics, finance, and broader marketplace-admin
  scopes and safe initial staff provisioning remain to be delivered.
- Shopping, customer commerce, orders, payment, delivery, refunds, ledger,
  and settlement workflows remain future work; catalogue, listing, inventory,
  cart, and customer-owned address API foundations are implemented.

Phase 3.2 exposes authenticated customer address management at
`/api/v1/addresses` and `/account/addresses`. Addresses use free-text state,
city, LGA, neighbourhood and street details rather than a hardcoded Nigerian
geography catalogue. A customer's first address becomes default; deleting a
default promotes the oldest remaining address, and deleting the last address
leaves no default. PostgreSQL uniqueness and a user-row transaction lock
protect concurrent default changes. Saving an address does not validate its
physical location or serviceability. Checkout and immutable order delivery
snapshots remain out of scope.

## Actors and minimum authorization model

| Actor | Minimum MVP access rule |
|---|---|
| Customer | A verified, active account may manage its own profile, addresses, cart, orders, and support requests. Every resource query is scoped to the authenticated user. |
| Individual vendor | An approved vendor profile plus ownership or authorized store membership is required for store resources. |
| Registered-business vendor | The approved vendor/business relationship and explicit active membership determine access; business membership alone must not grant access to every store or order. |
| Store owner/staff | Owner, manager, and member actions are scoped to a store. Define and enforce write/read permissions and invitation acceptance server-side. |
| Operations/support | Only explicitly granted staff permissions; redact sensitive payment and personal data not needed for the task. |
| Logistics | Assigned deliveries only for routine updates; elevated exception actions require separate permissions and audit. |
| Finance | Payment, refund, ledger, and settlement access is limited to finance permissions and audited actions. |
| Administrator/super administrator | Staff role and permission checks are enforced by the API. No public registration, customer-selected role, or client-supplied role is trusted. |

Reuse the current account and session foundation. Do not make SSO, social
login, MFA, a new identity provider, or a global vendor/customer role model a
precondition for the first transaction. Before launch, finish the necessary
password recovery, staff bootstrap, permission matrix, resource isolation,
cookie/origin protections, and audit decisions that the actual workflows
require.

## Transaction and financial invariants

- One customer checkout may contain items from multiple stores. It creates
  one parent order and one vendor/store suborder per participating store.
- The parent owns the customer checkout/payment relationship; each suborder
  owns its vendor processing and delivery progress. Sibling suborders can
  proceed independently.
- The server revalidates product status, current price, variant, stock,
  address/serviceability, delivery charge, and total at final checkout.
  Order items preserve transaction-time product, SKU, store/vendor, quantity,
  price, discount, applicable fee/tax allocation, and commission terms.
- Inventory is protected against overselling with a transactional reservation
  or equivalent conditional decrement. Reservation duration, release rules,
  and warehouse allocation must be approved before implementation.
- Paystack initiation, verification, webhook handling, retries, and refunds
  are server-side. Provider calls occur outside database transactions.
  Duplicate or out-of-order provider events must not duplicate state changes
  or financial postings.
- All monetary amounts use integer kobo in PostgreSQL `BIGINT`/Prisma
  `BigInt`, plus an explicit currency code. Never use floating-point currency
  calculations.
- A verified payment and vendor entitlement are recorded through an
  append-only, balanced double-entry ledger with source references and
  idempotency. Corrections and refunds use compensating entries. A displayed
  earnings total may be a derived view, never an editable balance.
- Settlement consumes eligible ledger payable entries, requires an auditable
  approval, records a provider/reference and outcome, and cannot settle the
  same payable twice. Do not assume a wallet or escrow.

## Recommended initial logistics model

Use an operations-coordinated hybrid for launch: vendors prepare and hand off
each paid suborder; an operator assigns delivery to an available internal
delivery person, an approved third-party courier, or vendor delivery when
that option is approved for the zone. Maintain delivery records, assignments,
status history, references, exceptions, and proof of delivery in the
marketplace API. Start with manual assignment and human exception handling;
do not build a fleet-management system or courier integrations first.

This is a recommendation, not an approved delivery policy. Before
implementation, decide who contracts the courier, which delivery modes and
zones are launchable, who pays/receives delivery fees, what proof is accepted,
and whether failed deliveries can be reattempted or returned. Fee values,
service levels, and liability are not set here.

## Catalogue moderation boundary

Canonical products and vendor listings have separate moderation states and
separate publication states. Staff use existing `CATALOGUE_MANAGE` authorization
for both moderation queues and decisions. Approved canonical products do not
approve attached listings, and approved listings do not imply available stock.
The existing enum has no return-for-correction state, so correction requests
use `REJECTED` with a required reason in audit feedback.

Phase 2.8 exposes vendor inventory and movement APIs under the owning store.
Owners and active managers can initialize and adjust stock; only owners can
make absolute adjustments. Inventory is tracked per listing variant and
store-owned location. Available quantity is on-hand minus reserved (which
remains zero until checkout reservations are introduced); stock status is
computed using an optional per-balance low-stock threshold. Every new change
records an immutable movement with the actor, reason, before/after quantities,
and an atomic audit event. A location with stock cannot be deactivated.

Inventory status never overrides moderation or publication state: zero
available quantity is not purchasable, and stock cannot make a suspended or
unpublished listing purchasable. Administrative inventory inspection uses the
existing `CATALOGUE_MANAGE` permission and preserves the `SUPER_ADMIN` bypass.
Direct vendor and administrative listing update APIs cannot self-approve
moderation fields.

### Phase 2.9 public discovery APIs

The API provides anonymous, read-only catalogue discovery under
`/api/v1/catalogue` plus `GET /api/v1/marketplace/home`. Product listing and
search return stable `{ items, page, limit, total }` pagination. Filters
include category (descendants by default), brand, integer-kobo price range,
availability, and up to ten searchable normalized attributes. Sorting is
stable by publication time, name, or the lowest eligible base offer price.
The home response is `{ categories, products }`, with `products` using the
same paginated response shape.
`GET /catalogue/search` uses `q` for title and description substring search;
it does not search SKUs or use an external search engine.

Public product cards and details contain canonical product/category/brand
data, approved image URLs, active canonical variant/options, a base-price
range, and a boolean in-stock/purchasable status. Product details also include
up to 200 eligible vendor listing-variant offers, with store name/slug/public
description, offer title, NGN-kobo base price, public listing image and
variant selection. Responses do not expose exact inventory counts, vendor
SKUs, sale-price fields, moderation/audit data, or vendor/account/financial
records. A product with no eligible offers has a null price, no offers, and
`purchasable: false`. Ratings, reviews, comparative prices, discounts, and
promotional pricing are not fabricated; `salePriceKobo` is not used by public
discovery.

Offer eligibility requires an approved, published, searchable canonical
product in a visible active category; an approved, active and published
listing; an active listing variant (and active canonical variant when mapped);
an active store belonging to the approved vendor; and positive available stock
at an active store-owned inventory location. Out-of-stock lifecycle-eligible
offers may be displayed as unavailable but are never marked purchasable.
Availability is on-hand minus reserved, summed across active store locations;
only the boolean is public.

Search is a bounded PostgreSQL substring query with validated pagination and
filter inputs. It has no relevance ranking or dedicated full-text index and
may become scan-heavy as the catalogue grows. Approved public images require
`R2_PUBLIC_ASSET_DOMAIN`; when it is not configured, public image URL fields
are null rather than exposing storage keys or inventing a host. Store pages,
customer UI, cart, checkout, stock reservations, ratings, and promotions remain
outside Phase 2.9.

## Decisions that must remain explicit

Product, operations, finance, and legal owners must confirm these before the
dependent phase; none is silently fixed by this scope:

- Initial launch categories, product/brand data requirements, attribute
  ownership, variant/SKU rules, and moderation evidence.
- Individual/business verification evidence, business ownership cardinality,
  staff invitations/acceptance, and store-role permissions.
- Initial delivery zones, pickup/delivery modes, fee calculation and
  allocation, courier responsibility, proof, and reattempt/return rules.
- Inventory reservation expiry, stock release, order/payment expiry, and
  vendor acceptance/rejection deadlines.
- Commission precedence and calculation, discount funding, Paystack fee,
  tax and delivery-fee treatment, rounding, and order/suborder allocations.
- When vendor earnings become payable, returns/hold window, settlement
  eligibility, approval matrix, payout rail/capability, and payout failure
  reconciliation. Paystack payout use depends on business account capability;
  an approved alternative must be recorded and reconciled, never represented
  by manually changing a vendor balance.
- Customer cancellation, returns, refund eligibility and allocation,
  chargeback/dispute handling, and notification content/retention.
- Launch-country privacy, financial/audit retention, and document access.

Resolve each decision only as its implementation dependency is reached. A
decision that is not needed for the first secure transaction must not delay
unrelated customer or catalogue work.

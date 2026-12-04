# Marketplace Operational Flow

## Scope and ownership

Before controlled launch, the operational flow is subject to the deployment,
database migration, security, policy and external-dependency runbooks in
`docs/`. Live financial and production operations remain outside automated
implementation testing.

This flow describes the first Goods Marketplace transaction inside the
existing NestJS modular monolith and PostgreSQL database. The API owns
business rules and authorization; the Next.js app presents workflows.
Payments, orders, catalogue, inventory, fulfilment, logistics, finance, and
administration remain domain modules in one backend deployment. No Services,
Storage, Affiliate, Agents, or Flutter work is included.

The detailed product boundary is in
[Marketplace MVP Scope](../product/MARKETPLACE_MVP_SCOPE.md). Delivery
sequence and gates are in [Development Roadmap](../DEVELOPMENT_ROADMAP.md).

Vendor listing operations are owner/member-scoped and precede inventory:
approved active stores may offer approved, published canonical products;
listing variants carry store-specific SKUs and integer kobo prices; staff
may inspect and suspend listings under existing vendor administration
authorization. Listing publication does not imply stock availability.

Vendor listing media follows the same store and manager authorization boundary:
an owner or active store manager initializes and finalizes listing uploads,
orders media and selects the primary listing image. Canonical product media
requires `CATALOGUE_MANAGE` staff authorization.

## Inventory lifecycle

Inventory belongs to a vendor listing variant at a store-owned
`InventoryLocation`, not to the canonical product variant. Inventory APIs
verify store membership for every request. Active store members may inspect
their store's balances and movement history; owners and active managers may
manage locations and stock, while absolute quantity setting is owner-only.
Staff inspect cross-store inventory with the existing `CATALOGUE_MANAGE`
permission (`SUPER_ADMIN` retains its bypass).

Initialize each variant/location balance once, allowing zero stock. Thereafter
an explicit increase, decrease, or authorized absolute adjustment locks the
balance, checks available on-hand quantity and the reserved-quantity
invariant, and atomically updates the balance, appends a movement, and records
the actor/reason/quantities in audit history. Supported idempotency keys make
retries safe. Movement history is paginated and can be filtered by variant,
location, type, reference, and time.

`availableQuantity` is computed as on-hand minus reserved; it is not separately
stored. Status is `OUT_OF_STOCK` at zero available, `LOW_STOCK` above zero and
at/below the configurable per-balance threshold, otherwise `IN_STOCK`. A
location with nonzero on-hand or reserved stock cannot be deactivated. Stock
status does not override listing moderation/publication: zero stock is not
purchasable, and a suspended listing is not made purchasable by inventory.
Reservations, order consumption, and payment-driven changes are not part of
this phase.

## Phase 3.3 checkout and awaiting-payment orders

Checkout begins only for an authenticated customer with a saved owned address
and an eligible persisted cart. The API revalidates every listing variant,
authoritative kobo price, active store/vendor/listing/product/variant state,
and active-location available stock. It reports price changes and invalid items
before order creation.

Order creation uses a serializable PostgreSQL transaction. It locks the
customer and inventory balance rows, creates one parent marketplace order,
one suborder per distinct store, immutable order-item and address snapshots,
and active inventory reservations. Reservation stock remains `reservedQuantity`
until later release or consumption phases; it is not permanently sold by
checkout. The cart is cleared only after the complete order transaction
succeeds.

The resulting parent status is `PENDING_PAYMENT` and payment status is
`UNPAID`. Delivery fees are not calculated or charged. Reservations record
a configurable 30-minute expiry. The payment expiry worker idempotently
cancels expired unpaid orders and releases active reservations; verified
successful payments protect reservations from expiry/release.

## Phase 3.0 storefront discovery

The Next.js storefront consumes the read-only public discovery endpoints
without adding business rules or persistence. It exposes homepage category
and product sections, paginated search and discovery, category and brand
pages, and product detail data. URL parameters preserve search, filters,
sorting, and pagination.

Variant and vendor-offer controls are presentation-only in this phase.
Selection is constrained to public offer/variant combinations returned by the
API. The UI does not reserve stock or mutate inventory. The cart route is a
responsive empty-state entry point because cart and checkout belong to later
implementation phases.

## Phase 3.1 cart

Guest carts are browser-local and persist in `localStorage`. They contain only
listing-variant IDs and quantities. On display or sign-in merge, the API
revalidates every line without trusting browser prices or stock claims.
Authenticated carts are persisted in `Cart` and `CartItem` records owned by
the authenticated `User`. The API is the only authority for product
eligibility, current NGN-kobo price, active-location stock, and cart totals.

One cart line represents exactly one `ListingVariant`. This keeps the same
canonical product offered by two stores separate and keeps different mapped
catalog variants separate within a store. Re-adding an identical line merges
quantity. Cart quantity changes do not reserve stock. The checkout phase must
perform definitive revalidation and reservation before order creation.

## Phase 3.2 customer addresses

Authenticated customers manage delivery locations independently from the
cart through `/api/v1/addresses` and `/account/addresses`. The API derives the
owner from the authenticated principal for every operation; address IDs are
never authorization inputs. Reads and mutations are scoped to that user, and
responses omit the owning user ID and internal account data.

Each address records the recipient and phone, HOME/WORK/OTHER label, state,
city, LGA, optional town/neighbourhood and building detail, street, landmark,
delivery instructions, default status, and timestamps. Locality fields are
free text; no state/LGA catalogue, map integration, geocoding, location
verification, or serviceability decision is implied.

The first saved address becomes default. Only one default may exist per user,
enforced by a PostgreSQL partial unique index. Create, default-change, and
delete workflows lock the owning user row in a database transaction so
concurrent operations serialize. Deleting the default promotes the oldest
remaining address; deleting the last leaves the account without a default.
Lifecycle audit events contain the resource type/ID and action, never address
or phone values.

Saved addresses can be selected by a future checkout through the list API and
address ID. Checkout must revalidate applicable delivery rules and copy the
selected address into an immutable order delivery snapshot; this phase does
not add checkout behavior or couple addresses to the cart.

## Phase 2.9 public discovery

Anonymous read-only endpoints are served by the catalogue module:

- `GET /api/v1/marketplace/home`
- `GET /api/v1/catalogue/products` and `/api/v1/catalogue/search`
- `GET /api/v1/catalogue/categories` and
  `/api/v1/catalogue/categories/{slug}/products`
- `GET /api/v1/catalogue/brands` and
  `/api/v1/catalogue/brands/{slug}/products`
- `GET /api/v1/catalogue/products/{slug}`

Product listing/search uses bounded page/limit values, stable sorting,
category-descendant and brand filters, NGN-kobo base-price bounds, availability,
and up to ten searchable normalized category attributes. Search matches
product name and descriptions by PostgreSQL substring; it does not search
vendor SKUs, provide relevance ranking, or depend on an external search
service. Category and brand endpoints expose only active public records.

An offer is lifecycle-eligible only when the canonical product is approved,
active, searchable, and in an active visible category; the listing is approved,
active, and published; the vendor and its owning store are approved/active;
the listing variant is active; and any mapped canonical variant is active.
Current availability is calculated from on-hand minus reserved stock at active
locations owned by that store. Out-of-stock eligible offers may be returned
with `purchasable: false`; inactive, suspended, rejected, unpublished, or
cross-store/mismatched-vendor offers are excluded. Products without eligible
offers have no price and are never marked purchasable.

Public responses serialize NGN kobo as decimal strings, ignore
`salePriceKobo` because promotional pricing is not implemented, and expose
only boolean stock availability (not inventory counts or movement history).
Approved canonical/listing media is converted to a URL only through the
configured R2 public asset domain; if absent, the URL is null and object keys
are not returned. Reviews, ratings, discounts, reservation, and storefront UI
remain out of scope.

## Recommended launch logistics

Begin with operations-coordinated hybrid delivery, not a fleet product:

1. A vendor prepares and hands off a paid suborder.
2. A marketplace operator assigns an internal delivery person, an approved
   third-party courier, or an approved vendor-delivery option.
3. The assignment and each status update are recorded against the suborder's
   delivery, with actor, time, reference, exception reason, and proof metadata.
4. An operator handles failed delivery, retry, return-to-vendor, or customer
   escalation manually.

Implement delivery zones, fees, assignment, pickup/dispatch, status tracking,
delivery confirmation, and exception records. Defer fleet routing, driver
onboarding/telematics, automated dispatch, and courier integrations. The
operating party, fee payer/recipient, zone coverage, accepted proof, service
levels, and reattempt policy require owner approval.

## Happy-path transaction

### 1. Vendor and catalogue readiness

- A customer account is an active, verified `User`. The customer does not
  receive a global marketplace role.
- A vendor applies as an individual or registered business. Authorized staff
  review and approve the application; approval enables a vendor profile and
  store operations.
- Store owner and active store membership checks scope product, stock, and
  suborder access. Staff permissions are separate from vendor membership.
- A vendor creates category-assigned products, brand/attribute data, needed
  variants, images, prices and availability. Moderation/approval makes a
  product discoverable.
- Canonical products and vendor listings move independently through
  `DRAFT`, `SUBMITTED`, `APPROVED`, `REJECTED`, `SUSPENDED`, or `ARCHIVED`.
  Staff with `CATALOGUE_MANAGE` review both queues. Rejection or correction
  feedback requires a reason, and decisions are audit logged.

### 2. Browse and build a multi-store cart

- The customer browses active products, category/subcategory pages, search
  results, filters, sorting, and store/product details.
- The customer adds available products/variants to a signed-in cart. The
  server checks active product/store state and valid quantity, but treats the
  cart as non-authoritative for price or final stock.
- Product discovery starts with indexed PostgreSQL queries. Add a dedicated
  search service only after measured need.

### 3. Quote and place checkout

- The customer selects an owned delivery address. The API determines whether
  each vendor/store can serve it and calculates item and delivery totals from
  current server-side data in integer kobo.
- Before creating records, the API revalidates catalogue state, price,
  variants, inventory, quantities, applicable commission/fee rules, and
  delivery serviceability.
- In one database transaction, reserve/decrement stock safely; create one
  parent order and one vendor/store suborder for each store; snapshot item,
  address, pricing, commission, and applicable allocation data; and create an
  idempotent payment attempt.
- No Paystack, email, R2, or courier network call runs inside that database
  transaction. If a transaction fails, it must not leave partial order
  records or inventory reservation.

Reservation expiry, release after a failed/abandoned payment, multiple
warehouses, and which delivery/discount/tax amounts are allocated to each
suborder are explicit decisions before implementation.

### 4. Verify payment and post financial records

- The API initializes a Paystack payment using a server-generated reference
  and the parent-order amount/currency.
- A browser redirect is not proof of payment. A signed webhook and/or
  server-to-server verification confirms the reference, amount, currency, and
  expected order state.
- The payment event is deduplicated and checked for idempotency. Only a
  verified result moves the parent order to paid and makes child suborders
  eligible for vendor action. Mismatched, repeated, stale, or failed events
  are recorded for reconciliation without duplicate fulfilment.
- The payment, order, and ledger state changes commit atomically after
  verification. Ledger journals are append-only, balanced per currency, and
  keyed to the source payment/order. External provider calls remain outside
  the transaction.
- Vendor payable, platform commission, fees, tax, and delivery treatment are
  posted according to the approved chart/account mapping and captured
  transaction snapshot. Do not invent rates or netting rules.

### 5. Vendor fulfilment and delivery

- Each vendor sees only its authorized store suborders. It accepts or rejects
  under an approved policy, then records preparation, packing, and handoff.
- Operations can see the parent order and every child order, coordinate
  vendor delays or stock exceptions, and act only with explicit permissions.
- Each eligible suborder receives its own delivery record, fee/zone
  reference, assignment, and append-only status history. Its status progresses
  independently of sibling suborders.
- A delivery confirmation stores the approved proof/reference metadata and
  actor/time. Failed delivery, reattempt, cancellation, and return events are
  auditable exceptions rather than silent status edits.
- The customer can view parent and suborder status and receive the approved
  transactional notifications.

Final state names, legal transitions, vendor response deadlines, proof
requirements, and exception rules are not assumed by this document.

### 6. Reconcile, refund, and settle

- Finance reconciles the captured parent-order amount against Paystack and
  the order/suborder allocation. Differences enter an exception queue; staff
  cannot resolve a difference by editing a balance.
- Cancellation, return, and refund requests are checked against order state,
  item/quantity/amount already refunded, and approved policy. Provider refunds
  are idempotent; successful refunds create linked compensating ledger
  postings and item allocations.
- Phase 3.8 derives vendor earnings from posted ledger entries and immutable
  order-item commission snapshots. Its provisional eligibility policy requires
  confirmed payment, delivered suborder shipment and a seven-day hold.
  Delivery completion alone does not silently set a
  universal payout rule.
- A settlement request reserves eligible payable entries, receives
  permission-scoped approval/rejection, and triggers payout through an
  enabled provider capability or an explicitly approved, auditable
  alternative. Record provider/manual transfer reference and outcome; a
  failed payout remains reconcilable and retryable without duplicating
  liability or payout.

## Parent order and suborder responsibilities

| Record/workflow | Owner | Required behavior |
|---|---|---|
| Parent order | Orders | Customer checkout, address snapshot, total, aggregate status, payment relationship |
| Vendor/store suborder | Orders/fulfilment | Vendor-specific item set, commercial snapshot, independent acceptance and preparation |
| Inventory reservation | Inventory | Atomic stock protection, source order reference, exactly-once release/consumption |
| Payment attempt/event | Payments | Paystack reference, verified amount/currency, event deduplication and reconciliation |
| Delivery | Logistics | Zone/fee reference, assignment, delivery state/history and proof metadata |
| Ledger journal/entry | Finance | Balanced kobo postings, source/idempotency references, immutable posted history |
| Refund | Refunds/payments/finance | Provider outcome and item/quantity allocation, compensating postings |
| Settlement | Finance | Eligible payable allocation, approval, payout reference/outcome and audit |
| Staff/vendor audit | Audit/owning domain | Actor, permissioned action, target, request correlation, outcome and minimized metadata |

Parent-order aggregate state is derived from payment and its independent child
states; it must not overwrite suborder history. Order-item and payment
snapshots remain authoritative when live catalogue data changes.

### Vendor fulfilment boundary

Vendor fulfilment operates only on `VendorSuborder` records. Store owners and
active manager memberships may list and update authorized store suborders;
regular active members have read access only. The lifecycle is
`PENDING_PAYMENT -> CONFIRMED -> PROCESSING -> FULFILLED`. In this phase,
`FULFILLED` means ready for dispatch, not delivered or completed.

Begin-processing and ready-for-dispatch use conditional updates inside
serializable transactions and append audit events. Eligibility requires a
paid, non-cancelled parent order and the expected suborder status. Processing
may move a confirmed parent to `PROCESSING`; vendor actions never mark the
parent `FULFILLED` or `COMPLETED`, consume stock, or alter payment/snapshot
data. Logistics handover, dispatch, tracking and delivery completion belong
to later operations work.

Phase 3.6 moves logistics handover into the operations domain. A
`VendorSuborder` ready for dispatch is lazy-initialized as exactly one
`LogisticsShipment`. The shipment lifecycle is awaiting pickup, scheduled,
picked up, in transit, out for delivery, delivered or failed, with return and
exception states reserved for governed follow-up. Completion is the only
delivery action that can complete the parent order, and only after every
non-cancelled suborder shipment is delivered.

### Refund and reconciliation boundary

Phase 3.7 does not refund automatically on delivery failure, cancellation,
complaint or detected discrepancy. An authorized operator creates a refund
against a successful verified payment; review and approval are explicit;
processing is provider-mediated; completion is recorded only from a confirmed
provider outcome. `RefundEvent` and `AuditLog` retain lifecycle evidence.
Concurrent refunds are checked transactionally against remaining kobo
payable. Reconciliation records discrepancy evidence and requires explicit
operator resolution. Vendor settlement and payout remain deferred.

## Minimum security and financial controls

- Every protected API route requires authentication; every customer resource
  is owner-scoped; vendor writes check vendor/store membership and action
  rights; staff workflows require explicit permissions.
- Customer-controlled IDs, roles, prices, discounts, stock, commissions,
  delivery charges, and status values are not authorization or calculation
  inputs.
- Provider events, order creation, inventory changes, refunds, and settlement
  processing are idempotent and safe under retry/concurrent delivery.
- Amounts are integer kobo; ledger postings balance by currency. Posted
  journals and audit events are not updated/deleted to repair an error.
- Secrets, raw payment credentials, refresh tokens, and sensitive vendor
  documents do not appear in client responses or audit/log metadata.
- Reconciliation and exceptional state transitions have an explicit operator,
  permission, reason, and audit trail.

## Decisions required before dependent implementation

- Launch categories and category-specific attributes/variants/SKUs.
- Inventory reservation expiry, release, warehouse allocation, and
  out-of-stock behavior.
- Paystack enabled capabilities, verification/webhook contract, amount and
  currency checks, fee treatment, and event retention.
- Commission precedence, rounding, discount funding, tax, delivery-fee
  allocation, and parent-to-suborder totals.
- Vendor acceptance/rejection policy and when earnings become eligible.
- Delivery mode/zone, fee payer and recipient, operating party, evidence,
  failed-delivery retry/return, and customer communication rules.
- Cancellation/return/refund eligibility, item allocation, and any hold
  window before settlement.
- Settlement approval roles, full versus partial payable allocation, payout
  provider or approved alternative, retry, and reconciliation policy.
- Data retention, sensitive document access, and operational support access.

The roadmap orders these decisions so only the policy needed for the next
phase blocks its implementation; unknown policy is never encoded as an
assumption.

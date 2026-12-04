# Goods Marketplace Architecture

## Architectural boundary

The Goods Marketplace is implemented inside the existing NestJS modular
monolith and PostgreSQL database. It must not introduce microservices or
separate goods deployments. The worker workspace may host scheduled or
polling jobs only while preserving ownership by the relevant NestJS module.

## Target modules

- `vendors` — application, verification, approval, vendor profile, stores,
  store membership, and store isolation
- `catalogue` — categories, products, images, variants, moderation, and
  pricing
- `inventory` — warehouses, stock, reservations, movements, and concurrency
- `cart` — signed-in carts and cart items
- `addresses` — customer address records and order snapshot integration
- `checkout` — price/stock revalidation and parent/suborder creation
- `orders` — parent order, suborders, items, lifecycle, cancellation,
  audit
- `payments` — Paystack initiation, verification, webhooks, events,
  idempotency, reconciliation
- `fulfilment` — vendor acceptance, picking, packing, dispatch, and status
- `logistics` — zones, fees, deliveries, assignments, status history,
  proof-of-delivery metadata
- `returns` — return requests and operational decisions
- `refunds` — refund records and item allocations
- `reviews` — purchase-verified review and moderation
- `promotions` — launch promotions/coupons only when product policy exists
- `finance` — commission policy, ledger accounts/journals/entries,
  settlements
- `operations` — exception work queues and cross-domain coordination
- `administration` — staff operational actions and marketplace configuration

## M2 vendor module implementation

The `VendorsModule` owns vendor applications, vendor profiles, store lifecycle,
store memberships, and M2 authorization. It reuses `User`, `Business`,
`BusinessMembership`, staff roles, permissions, and `AuditLog`; it does not
duplicate account or business identity.

Application state transitions and approval are transactional. Approval creates
the vendor profile and, for registered businesses, the business and owner
membership atomically. Draft stores require an approved vendor, while
activation is allowed only through a vendor-safe state transition and
administratively suspended stores cannot be reactivated by vendors.

Store access combines direct owner identity with active `StoreMembership`.
Administrative actions require staff permissions and use the existing
RBAC tables. The web routes are presentation shells until the existing session
principal adapter is connected to browser authentication.

M2R2 uses conditional updates or row locks for lifecycle transitions. Primary
application submission creates `SUBMITTED` atomically with submitted timestamp,
review history, and audit events. Approval checks reviewer/applicant identity,
existing vendor profiles, expected status, and creates approval records in one
transaction.

Store writes require direct owner access or an active `MANAGER` membership.
Active `MEMBER` memberships are read-only in M2. Vendor status changes are
limited to activation/deactivation transitions and cannot alter suspended
stores. Administrative status changes use separate staff permissions.

Shared capabilities remain in identity, audit, location, media, notifications,
payments, ledger/finance, and support modules. Goods modules must expose
interfaces rather than reading another module's internals.

## State ownership

The customer checkout is owned by a parent `Order`. Each store/vendor portion
is owned by a `VendorOrder` suborder. Each suborder owns its fulfilment state;
payment owns the parent transaction state. Logistics owns delivery records and
delivery status history. Financial state is owned by payments, refunds,
commissions, ledger journals, and settlements.

A suborder must not derive its lifecycle solely from the parent order.
Independent suborders may proceed through different states while the parent
order exposes a stable aggregate state.

## API boundaries

All endpoints use `/api/v1`. DTO validation is mandatory, and Swagger
documents public, vendor, operations, logistics, finance, and admin contracts.
Authorization combines staff RBAC, active staff permissions, vendor/store
ownership, business membership, and resource state.

The API is the business-rule authority. The web and future Flutter clients
only present workflow controls. Client-supplied status, owner, price, discount,
commission, or stock values must be revalidated or ignored.

## Financial architecture

All kobo values are `BIGINT` in PostgreSQL and serialized safely across API
boundaries. At checkout, the order and order items snapshot:

- product name and SKU
- store and vendor references
- unit price and currency
- quantity
- discounts
- shipping/tax allocations
- commission policy/rate/amount
- final line amount

The append-only ledger consists of immutable journals and entries. Every
posted journal has equal debit and credit per currency. Corrections use
compensating journals. Mutable vendor balances are never authoritative.

Payment webhook/provider events and external calls occur outside database
transactions. Domain state and ledger changes remain atomic after verification.
Every provider event and payment/settlement operation is idempotent.

## Concurrency and integrity

Checkout is transactional:

1. Revalidate the cart, active products, variant, price, and stock.
2. Reserve or decrement inventory with conditional updates.
3. Create the parent order and vendor/store suborders.
4. Create immutable order items and commercial snapshots.
5. Calculate delivery and totals.
6. Create an idempotent payment initiation record.

The database transaction must not wait on Paystack or R2.

Refunds are constrained to the parent order, payment, order items, quantities,
and refundable amounts. Inventory corrections are append-only movements
where movement history is enabled. State transitions are checked transactionally
and audited.

## Media and logistics

Product media is stored in object storage when implemented. PostgreSQL stores
object keys, display metadata, and authorization context. Public product images
may be CDN-addressable; verification documents and proof of delivery remain
protected.

Delivery is modeled internally as zones, deliveries, assignments, status
history, notes, and proof metadata. It exposes a provider-neutral integration
interface for future external couriers.

## Security boundaries

- Secure HttpOnly session cookies and existing refresh-token design
- Argon2id password credentials are unchanged
- Backend authorization on every vendor, customer, order, finance, and admin
  endpoint
- Least-privilege staff roles and permissions
- Secret-free, append-only audit events
- Immutable commercial and financial snapshots
- Webhook signature/time-window validation and provider reference reconciliation
- Protected admin, operations, logistics, finance, and support routes

## Deferred infrastructure

Redis, BullMQ, Meilisearch, R2, Resend, Termii, and external courier providers
are introduced only when measurable needs justify them. The existing database
outbox pattern may support notifications and delivery work until a dedicated
worker is necessary.

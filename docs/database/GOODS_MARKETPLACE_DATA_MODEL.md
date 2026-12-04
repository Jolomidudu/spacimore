# Goods Marketplace Data Model

## Scope

This model proposes goods-only additions beyond the existing identity and
business foundation. M2 implements the vendor and store models below through
the `20261127220740_vendor_onboarding_store_management` migration; catalogue,
inventory, cart, checkout, and later domains remain proposed.

## M2 implemented models

- `VendorApplication`: one active application per applicant is enforced for
  draft/submitted/under-review/action-required states through a partial unique
  index and service checks.
- `VendorApplicationReview`: append-only internal review history.
- `VendorProfile`: unique user ownership and optional registered-business
  linkage; lifecycle values are pending approval, approved, suspended, and
  rejected.
- `Store`: vendor and owner linkage, unique slug, address/contact metadata,
  logo/banner JSON metadata, and draft/active/inactive/suspended status.
- `StoreMembership`: store-scoped owner, manager, and member foundation with
  invite/active/suspended/revoked status. It complements, rather than replaces,
  existing `BusinessMembership`.

The active-application partial unique index is custom SQL in the M2 migration
because Prisma schema generation in this repository does not declare a partial
index. It remains enforced in PostgreSQL and must be retained in migration
history. The migration is also supplemented by repeatable M2 permission
provisioning for staff roles.

## Reusable existing models

| Existing model | Goods reuse |
|---|---|
| `User` | Customer, vendor applicant, reviewer, operations, logistics, support, and actor |
| `Business` | Registered-business vendor identity |
| `BusinessMembership` | Business-scoped administration/member invitation baseline |
| `Role` / `Permission` / `RolePermission` / `UserRole` | Staff role and permission checks |
| `AuditLog` | Append-only operational, moderation, fulfillment, refund, and financial audit |
| `AuthSession` / `RefreshToken` | Protected browser/API sessions |
| `PasswordCredential` | Existing account authentication |

Existing identity rules do not provide vendor-profile ownership or goods
resource authorization. Those relationships must be added to the goods domain.

## Proposed goods models

### Vendor and store

`VendorApplication` or `VendorProfile`:

- either `ownerUserId` or `businessId`, exactly one required
- individual/registered-business onboarding type
- submitted evidence and status
- review, rejection/suspension reasons
- timestamps and reviewer references

Recommended lifecycle: `DRAFT`, `SUBMITTED`, `UNDER_REVIEW`, `APPROVED`,
`REJECTED`, `SUSPENDED`, `CLOSED`. Final enum values require product approval.

`VendorVerification` may keep purpose/status/reviewer/document metadata and
protected document-object references. Sensitive document contents do not belong
in PostgreSQL.

`Store`:

- vendor/profile owner
- name, slug, country, status
- description and branding metadata
- soft-delete where approved
- unique store slug and query indexes

`StoreMembership` is required when vendor users need operations separate from
the shared `BusinessMembership`. It should carry store/vendor scope, role,
status, invitation, acceptance, and revocation.

### Catalogue and inventory

`Category`:

- optional parent, name, slug, status, position
- unique slug and cycle prevention
- hierarchical subcategories

`Product`:

- store, primary category, status, SKU, name, description
- `priceKobo BIGINT`, `currency CHAR(3)`
- discount rule reference only where implemented
- timestamps and recoverable deletion state
- unique `(storeId, sku)`

`ProductVariant`:

- product, normalized option values, SKU, price override or discount
- availability, status
- unique variant SKU policy

`ProductImage`:

- product/variant association as needed
- object key, alt text, position
- unique `(productId, position)`

`ProductAttribute`:

- product, normalized name, display name/value

`Warehouse`:

- store, name/status/location reference

`Inventory`:

- warehouse, product/variant, available and reserved quantities
- unique `(warehouseId, productId, variantId)` subject to variant policy
- non-negative quantity checks and conditional updates

`InventoryMovement`:

- append-only quantity delta, reason, source type/id, actor, timestamps

Inventory movement is required when movement traceability is selected for MVP;
at minimum, inventory reservations/changes must be auditable enough to
reconcile stock.

### Addresses, cart, and checkout

`CustomerAddress`:

- user owner
- recipient/contact details
- country, region, locality, address lines, postal code
- default address metadata

`Cart` and `CartItem`:

- one active cart per customer
- product/variant and positive quantity
- unique `(cartId, productId, variantId)`

Checkout snapshots use immutable commercial fields rather than live joins.

### Orders and fulfilment

`Order` is the parent customer order:

- customer, status, currency
- subtotal, discount, delivery fee, tax, total
- delivery-address snapshot
- checkout/payment idempotency key
- timestamps

`VendorOrder` is one vendor/store suborder:

- parent order, vendor/store
- status, suborder totals
- unique `(orderId, storeId)`

`OrderItem`:

- suborder, optional product/variant reference
- immutable name, SKU, store/vendor, unit price, quantity
- discount/tax allocations
- commission policy/rate/amount snapshot
- final line amount

`FulfilmentEvent`:

- suborder or shipment
- status, actor, notes, timestamps
- append-only status history

`Shipment` and `ShipmentItem` are launch-required only if multiple parcels or
partial fulfilment are selected. Otherwise the suborder and delivery records
can establish fulfilment. If included, shipment items allocate quantities.

### Delivery

`DeliveryZone`:

- country/region/locality coverage
- active status and configuration

`DeliveryFeeRule`:

- zone, item/order minimum/maximum, weight/distance/flat rule fields
- effective window and active status
- explicit currency and integer kobo amount

`Delivery`:

- eligible paid suborder/order
- zone, fee, address snapshot
- state and timestamps

`DeliveryAssignment`:

- delivery and personnel/partner identity
- assignment status/actor/timestamps

`DeliveryStatusHistory`:

- append-only state, notes, actor, timestamps

`ProofOfDelivery`:

- object key/reference, type, actor, received-by, captured timestamp

### Payment, refund, return, and review

`Payment`:

- parent order, Paystack provider, provider reference
- status, amount/currency, idempotency key
- authorized/captured/failed timestamps

`PaymentEvent`:

- provider event ID, payment, payload minimized, received/processed timestamps
- unique `(provider, providerEventId)`

`ReturnRequest`:

- customer, order/suborder/order items
- reason, status, evidence references, decisions, timestamps

`Refund`:

- payment/order/suborder as applicable
- provider reference, amount/currency, status

`RefundItem`:

- refund, order item, quantity, amount kobo

`Review`:

- customer, product, order item
- rating, body/status
- purchase-verified reference

### Financial

`CommissionPolicy`:

- optional vendor/category targets
- effective window, fixed/rate terms, status
- precedence and allocation rules to be approved

`LedgerAccount`:

- account code/type, optional vendor reference, currency/status
- no mutable balance as sole truth

`LedgerJournal`:

- source type/id, idempotency key, currency/status/effective/posting time
- optional reversal relationship

`LedgerEntry`:

- journal, account, debit/credit kobo
- immutable after posting

`Settlement`:

- vendor, status, amount/currency, request/approval actors
- payout provider/reference, idempotency key, timestamps

`SettlementEntry`:

- settlement and ledger entry allocation
- one ledger entry settles at most once in MVP

`ReconciliationRecord`:

- provider, statement/reference, totals, discrepancies, status

## Integrity rules

- UUID primary keys and explicit foreign keys
- `RESTRICT` for order, payment, ledger, and account records
- all timestamps `TIMESTAMPTZ`
- kobo `BIGINT`, never decimal or floating point
- unique provider event/reference/idempotency records
- PostgreSQL check constraints for positive quantities and non-negative amounts
- exactly one vendor profile owner: user or business
- unique active vendor-user or store membership pairs
- unique `(storeId, sku)`, inventory pair, cart item, address default as
  policy permits
- query indexes on customer orders, suborder status, store/catalogue status,
  payment state, ledger account/time, settlement state, and delivery assignment

## Model classification

Required for a usable MVP:

- VendorApplication/Profile, VendorVerification, Store, StoreMembership
- Category, Product, ProductVariant, ProductImage, ProductAttribute
- Warehouse, Inventory
- CustomerAddress, Cart, CartItem
- Order, VendorOrder, OrderItem
- DeliveryZone, DeliveryFeeRule, Delivery, DeliveryAssignment,
  DeliveryStatusHistory, ProofOfDelivery
- Payment, PaymentEvent
- ReturnRequest, Refund, RefundItem
- CommissionPolicy, LedgerAccount, LedgerJournal, LedgerEntry,
  Settlement, SettlementEntry

Consider after measured MVP need:

- inventory movement history if current invariants require stronger tracing
- Shipment/ShipmentItem for partial parcel fulfillment
- Promotion/Coupon/CouponRedemption
- Wishlist
- Review if launch trust policy is approved
- full reconciliation records

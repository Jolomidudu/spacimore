# Checkout and Order Design

## Scope

Phase 3.3 creates an awaiting-payment marketplace order without initiating or
verifying payment. It does not calculate delivery fees, promise delivery
serviceability, settle vendors, or fulfil suborders.

## Parent order

`MarketplaceOrder` belongs to one authenticated customer. It stores the human
readable order number, lifecycle and payment states, NGN currency, product
subtotal, delivery fee (`0` until a legitimate delivery system exists), total
payable, immutable address snapshot, timestamps, and reservation expiry.

The initial lifecycle is `PENDING_PAYMENT` and the initial payment lifecycle
is `UNPAID`. Later payment or fulfilment phases may transition these states;
checkout does not confirm payment.

## Vendor suborders and item snapshots

One `VendorSuborder` is created per distinct `(orderId, storeId)`. This grouping
can separate multiple stores that belong to the same vendor. Suborders store
vendor/store ownership, status, and subtotal. `OrderItem` snapshots canonical
product, listing, variant, store, vendor, title, variant description, SKU,
image key, quantity, unit kobo price, and line kobo total.

## Address snapshot

Checkout copies the owned saved address into the parent order. Later address
updates or deletion do not affect the immutable order snapshot.

## Checkout flow

Authenticated checkout validates the full cart and selected address, recalculates
authoritative sale/base kobo prices, validates catalogue/listing/store/vendor/
variant eligibility, and verifies active-location stock. Price changes are
reported rather than silently applied.

The order transaction locks the customer, inventory balances, and active stock
location rows; creates suborders/items/reservations; records a stock
`RESERVATION` movement; clears the cart; and records transactional audit
events. The transaction fails atomically on any critical validation or stock
change.

## Idempotency

Checkout keys are scoped by customer and hashed. A replay returns the original
order. The record retains the address ID and a hash of address plus ordered
listing variants/quantities. Reuse with a conflicting address or item request
is rejected.

## Inventory reservations

Available stock is `onHandQuantity - reservedQuantity`. Active reservations
remain in `reservedQuantity` and do not change on-hand stock or create a sale
consumption movement. Each order item may have one or more reservations across
active store locations.

Reservations carry status, expiry, and release/consume timestamps. The
provisional expiry is a configurable 30 minutes. No worker exists in this
phase, so expiry is recorded but not automatically released. A future worker
must lock balances, convert expired `ACTIVE` reservations to `EXPIRED`, and
incrementally release `reservedQuantity` plus an idempotent `RELEASE` movement.

## Delivery fees

No nationwide zone/rate model exists. Checkout exposes no delivery fee and
always uses product subtotal as the payable amount; this is not a promise that
delivery is free.

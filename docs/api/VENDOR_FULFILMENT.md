# Vendor Order Fulfilment

## Architecture

Fulfilment is store-scoped and operates on `VendorSuborder`, not directly on
the parent `MarketplaceOrder`. One parent order may contain suborders from
multiple stores.

## Lifecycle

- `PENDING_PAYMENT`: checkout-created, unpaid suborder.
- `CONFIRMED`: payment reconciliation confirmed the suborder.
- `PROCESSING`: an authorized store owner or manager began preparation.
- `FULFILLED`: the vendor marked the suborder ready for dispatch.
- `CANCELLED`: existing cancellation state; no vendor action creates it.

`FULFILLED` means vendor readiness in this phase, not delivery or completion.

## APIs

- `GET /api/v1/vendors/stores/:storeId/orders`
- `GET /api/v1/vendors/stores/:storeId/orders/:vendorOrderId`
- `GET /api/v1/vendors/orders/:vendorOrderId`
- `POST /api/v1/vendors/stores/:storeId/orders/:vendorOrderId/process`
- `POST /api/v1/vendors/stores/:storeId/orders/:vendorOrderId/ready-for-dispatch`

List support includes pagination, status filtering and order/suborder
reference search. The store-scoped detail API remains supported; the direct
suborder detail route resolves access through the suborder's store membership
before returning any order data.

## Authorization

The store owner has read and write access. An active `MANAGER` membership has
write access. An active `MEMBER` membership has read access. Store and vendor
eligibility are checked. A store must be `ACTIVE`; `DRAFT`, `INACTIVE`, and
`SUSPENDED` stores are denied fulfilment access. Suborder lookups require the
correct store.

No new global permission is required for this phase.

## Transitions

Begin processing accepts `CONFIRMED -> PROCESSING`. Ready for dispatch accepts
`PROCESSING -> FULFILLED`. Both require a paid, non-cancelled parent order and
the expected current suborder status. Conditional updates and serializable
transactions prevent invalid and concurrent transitions.

## Audit and disclosure

Successful transitions are recorded transactionally in `AuditLog` with actor,
store, parent order and previous/new status metadata. Vendor detail responses
expose only fulfilment history relevant to the suborder. They do not expose
payment credentials, provider references or reconciliation records.

Customer recipient, phone, address snapshot and delivery instructions are
disclosed only for the authorized store suborder, and only the delivery fields
needed for fulfilment are returned. The vendor projection excludes customer
account identifiers, shipment assignment details, proof-of-delivery keys,
internal logistics notes, and operational failure/exception notes. Shipment
status, pickup/delivery progress, public tracking reference, and event
timestamps remain visible.

## Parent/suborder consistency

Processing transitions keep a paid, non-cancelled parent in `PROCESSING`.
Ready-for-dispatch transitions derive the parent status transactionally from
the non-cancelled suborders: `FULFILLED` when all are fulfilled,
`PARTIALLY_FULFILLED` when at least one is fulfilled and another remains,
and `PROCESSING` when none are fulfilled.

## Inventory and frontend

Fulfilment actions do not consume, release or adjust inventory and do not
create movement records. The vendor UI provides `/vendor/orders` and
`/vendor/orders/[suborderId]` with paginated search/filter, store summaries,
purchase snapshots, shipping details, fulfilment and shipment timelines, and
confirmed lifecycle actions. The prior store-nested detail route remains
available for compatibility.

## Schema gate

No schema change or migration is required. Existing suborder statuses,
timestamps and audit log support this phase.

# Operations and Logistics

## Model

`LogisticsShipment` is one-to-one with `VendorSuborder`. It is initialized only
for suborders in `FULFILLED` status. The parent `MarketplaceOrder` is not a
shipment owner because one parent may contain several vendor suborders.

The model records aggregate shipment status, pickup status, delivery status,
manual tracking reference, provider name, assigned staff user, pickup/delivery
timestamps, failure reason, exception note and optional proof-of-delivery
metadata. `LogisticsShipmentEvent` stores append-only chronological event history.

## Lifecycle

`AWAITING_PICKUP -> PICKUP_SCHEDULED -> PICKED_UP -> IN_TRANSIT ->
OUT_FOR_DELIVERY -> DELIVERED`

Failure is represented by `DELIVERY_FAILED`. Exception reporting does not
cancel or refund an order. `RETURN_PENDING` and `RETURNED` are reserved states
and are not implemented as automated return behavior.

## Operations

Staff with `LOGISTICS_MANAGE` schedule and reschedule pickup, confirm or fail
pickup, assign or reassign internal users/providers, dispatch, mark out for
delivery, complete or fail delivery and report exceptions. `LOGISTICS_VIEW`
controls read access. Super administrators, administrators and operations
roles receive the permissions through the migration.

API routes are under `/api/v1/admin/logistics/shipments`.

The operations UI is available at `/admin/operations`, with the shipment
queue at `/admin/logistics/shipments` and shipment history/actions at
`/admin/logistics/shipments/:shipmentId`. The overview reads the shipment
list endpoint's aggregate counts; it does not calculate metrics from the
current page. The queue supports page/pageSize, shipment/pickup/delivery
statuses, store and vendor IDs, shipment creation dates, exception-only,
pickup due state, and search across shipment/order/suborder identifiers,
vendor/store names, customer email/ID and tracking reference.

Shipment detail includes only delivery-contact/address fields needed by
operations, the vendor display name and store, and the append-only event
timeline. Delivery reattempt information is displayed from the existing
event metadata; it is informational and does not schedule another attempt.
Payment details, customer email, proof object keys and authentication data
are not returned by the logistics detail serializer.

## Authorization and audit

Every operation requires staff authentication and permission checks.
Conditional lifecycle updates run in serializable transactions. Assignment
requires an existing internal `OPERATIONS`, `ADMIN` or `SUPER_ADMIN` user.
Third-party providers are manual text records. Each state change and tracking
event is transactional, while audit logs retain staff actor and resource
metadata without sensitive recipient data.
Read-only staff with `LOGISTICS_VIEW` can browse queues and shipment history;
mutation controls are shown only with `LOGISTICS_MANAGE`, and each API
mutation independently enforces that permission.

## Visibility

Vendors see only shipment progress for their authorized suborders. Customers
see only their own parent order suborder progress and safe tracking events.
Internal notes, staff identifiers and proof object keys are not returned by
customer APIs.

## Parent-order aggregation

Delivery completion is recorded on a shipment. The parent order becomes
`COMPLETED` only when all non-cancelled suborders have delivered shipments,
the parent remains paid and it is not cancelled. One delivered suborder does
not complete a multi-vendor parent order.

## Deferred policy

This phase has no courier APIs, GPS, route optimization, automated provider
selection, shipping labels, inventory mutations, automated returns, refunds,
settlements or payment changes. Reattempt scheduling, return-to-vendor policy,
proof-of-delivery storage policy and courier escalation remain product policy
decisions.

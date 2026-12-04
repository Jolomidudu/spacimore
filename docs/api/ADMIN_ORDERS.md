# Administrative order visibility

## Routes

Both read-only endpoints are versioned under `/api/v1/admin/orders`:

- `GET /api/v1/admin/orders` lists parent marketplace orders.
- `GET /api/v1/admin/orders/:orderId` returns a parent order with its existing
  item snapshots, vendor suborders, payment attempts, refunds, shipments and
  relevant audit history.

The list accepts bounded `page` (1–10,000) and `pageSize` (1–100), `search`
(order number, suborder number, customer email/ID or order ID), parent
`status`, `paymentStatus`, vendor `fulfilmentStatus`, `from`/`to`, customer
email/ID, vendor/store names or identifiers, and `sortBy`/`sortOrder`.
Date-only `to` values include the entire UTC date. The result always includes
pagination metadata.

## Permission and privacy

Both routes require the existing `LOGISTICS_VIEW` staff permission through
`AccessAuthGuard`, `AuthenticatedPrincipalGuard`, and `PermissionGuard`.
Customer and vendor identities without that staff permission cannot access
these endpoints. Viewing a parent order records `ADMIN.ORDER_VIEWED`; the
response includes only the customer and delivery details needed for support
and operations, and never returns credentials, session material, payment
authorization URLs, or raw provider payloads.

## Representation

Historical item names, variants, quantities and NGN/kobo prices come from the
immutable `OrderItem` snapshots. Money is serialized as integer-kobo strings.
Vendor suborders expose their current status, store/vendor identity and any
existing shipment plus event history. Payment attempts, webhook event
summaries, payment discrepancies, refund/event history and audit events are
read from their existing records. Audit history is limited to the latest 100
events across the parent and its related records.

This phase is intentionally read-only. Cancellation, parent-order status
changes, inventory release, payment changes, refund initiation/adjustment,
vendor payout changes and new fulfilment transitions are not exposed here.
Those actions require separate approved business rules and authorization
design.

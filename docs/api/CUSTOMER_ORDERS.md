# Customer orders and tracking API

All endpoints require an authenticated session and use the authenticated
principal as the customer identity. Customer IDs are never accepted from
request parameters.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/orders?page=1&pageSize=20` | Paginated order history, including parent, payment, and vendor fulfilment statuses |
| `GET` | `/api/v1/orders/{orderId}` | Customer-owned order, purchase and delivery snapshots, safe payment history, and per-vendor shipment status |
| `GET` | `/api/v1/orders/{orderId}/tracking` | Shipment progress for each vendor suborder in the owned order |
| `GET` | `/api/v1/orders/{orderId}/suborders/{suborderId}/tracking` | Tracking for one suborder, scoped to the owned parent order |
| `GET` | `/api/v1/orders/{orderId}/shipments/{shipmentId}/tracking` | Tracking for one shipment, scoped through its suborder and owned parent order |

Page sizes are limited to 100. Monetary values are serialized as integer
strings in kobo. A missing or non-owned order, suborder, or shipment returns
the same not-found response. Shipment events expose customer-facing event type,
time, and tracking reference only; internal notes and metadata, payment
authorization URLs and references, audit activity, and vendor financial data
are not included.

The endpoints are read-only. Multiple vendor suborders remain distinct because
their shipments may progress independently.

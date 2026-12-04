# Goods Marketplace API Plan

## Conventions

All goods endpoints belong under `/api/v1` and use DTO validation,
`ValidationPipe`, Swagger/OpenAPI, server-side authorization, request
correlation, and minimized audit metadata.

Money is accepted and returned in integer kobo, with a currency code. API
clients must not use JavaScript numbers as the source of truth for values
outside safe integer range.

## M2 vendor and administration endpoints

Vendor endpoints:

- `POST /vendors/applications`
- `GET /vendors/me`
- `GET /vendors/applications/me`
- `PATCH /vendors/applications/me`
- `POST /vendors/applications/me/resubmit`
- `POST /vendors/stores`
- `GET /vendors/stores`
- `GET /vendors/stores/{storeId}`
- `PATCH /vendors/stores/{storeId}`
- `GET|POST /vendors/stores/{storeId}/members`

Administration endpoints:

- `GET /admin/vendor-applications`
- `GET /admin/vendor-applications/{applicationId}`
- `POST /admin/vendor-applications/{applicationId}/start-review`
- `POST /admin/vendor-applications/{applicationId}/approve`
- `POST /admin/vendor-applications/{applicationId}/reject`
- `POST /admin/vendor-applications/{applicationId}/request-information`
- `GET /admin/vendors`
- `GET /admin/vendors/{vendorId}`
- `PATCH /admin/vendors/{vendorId}/status`
- `GET /admin/stores`
- `PATCH /admin/stores/{storeId}/status`

## Authentication endpoints

- `POST /auth/login`
- `POST /auth/refresh`
- `POST /auth/logout`
- `POST /auth/logout-all`
- `GET /auth/me`

Protected vendor and administration endpoints require a valid 10-minute access
JWT. Web refresh tokens use the HttpOnly `spacimore_refresh` cookie. API/mobile
clients may submit and receive a refresh token explicitly. Authentication
guard execution precedes principal and permission checks.

M2R2 uses direct `SUBMITTED` application creation, conditional application
transitions, owner/manager store-write authorization, and dedicated vendor
store-status transitions. Duplicate applications and store-slug collisions
return controlled conflict responses.

Every vendor/store mutation is server-authorized. The existing session
principal adapter must populate `request.user.id`; permissions are resolved
from active `UserRole`, `RolePermission`, and `Permission` records.

## Marketplace discovery

### Public catalogue

- `GET /marketplace/home`
- `GET /catalogue/categories`
- `GET /catalogue/categories/{slug}`
- `GET /catalogue/categories/{slug}/attributes`
- `GET /catalogue/categories/{slug}/products`
- `GET /catalogue/brands`
- `GET /catalogue/brands/{slug}`
- `GET /catalogue/brands/{slug}/products`
- `GET /catalogue/products`
- `GET /catalogue/products/{slug}`
- `GET /catalogue/search?q=...`

The Phase 2.9 discovery responses use page/limit pagination, stable sorting,
active category/brand filters, integer-kobo price bounds, stock availability,
and normalized searchable attributes. Search matches product name and
descriptions using bounded PostgreSQL substring queries; it does not search
SKUs, rank relevance, or require an external index. Public products require
approved/published/searchable canonical records in active visible categories.
Offers additionally require an approved/published/active listing, approved
vendor, active owning store, active listing variant and (when mapped) active
canonical variant. Public stock is a boolean computed from on-hand minus
reserved at active store-owned locations; exact quantities are private.
Responses serialize base prices as decimal integer-kobo strings and do not
use `salePriceKobo` or fabricate ratings/promotions. Approved media URLs use
`R2_PUBLIC_ASSET_DOMAIN`; without it, URLs are null. No schema change or
migration is part of Phase 2.9.

## Customer

- `GET|PUT|DELETE /addresses`
- `POST /addresses/{addressId}/default`
- `GET|POST|PATCH|DELETE /cart`
- `POST /cart/items/{itemId}/quantity`
- `POST /checkout/quote`
- `POST /checkout`
- `POST /payments/paystack/initialize`
- `POST /payments/paystack/verify`
- `POST /orders/{orderId}/cancel`
- `GET /orders`
- `GET /orders/{orderId}`
- `POST /orders/{orderId}/items/{itemId}/return`
- `POST /orders/{orderId}/items/{itemId}/refund-request`
- `POST /products/{productId}/reviews`

The checkout quote is a server-generated price, stock, delivery, and total
preview. The final checkout revalidates the cart and does not trust quote or
submitted commercial values.

## Vendors

### Applications and stores

- `POST /vendor-applications`
- `GET /vendor-applications/me`
- `PATCH /vendor-applications/{applicationId}`
- `POST /vendor-applications/{applicationId}/documents`
- `GET /vendor-stores`
- `POST /vendor-stores`
- `PATCH /vendor-stores/{storeId}`
- `PATCH /vendor-stores/{storeId}/status`
- `GET|POST|PATCH|DELETE /vendor-stores/{storeId}/members`

### Catalogue and inventory

- `GET|POST /vendor-stores/{storeId}/categories` for tenant-specific
  catalogue operations where category assignment is not administrator-owned
- `GET|POST /vendor-stores/{storeId}/products`
- `GET|PATCH|DELETE /vendor-stores/{storeId}/products/{productId}`
- `POST /.../products/{productId}/archive`
- `POST /.../products/{productId}/images`
- `PATCH /.../products/{productId}/images/{imageId}`
- `GET|POST|PATCH /.../products/{productId}/variants`
- `GET|PATCH /vendor-stores/{storeId}/inventory`
- `GET /vendor-stores/{storeId}/inventory/movements`

### Vendor order and finance

- `GET /vendor/suborders`
- `GET /vendor/suborders/{suborderId}`
- `POST /vendor/suborders/{suborderId}/accept`
- `POST /vendor/suborders/{suborderId}/reject`
- `POST /vendor/suborders/{suborderId}/pick`
- `POST /vendor/suborders/{suborderId}/pack`
- `POST /vendor/suborders/{suborderId}/handoff`
- `GET /vendor/sales`
- `GET /vendor/commissions`
- `GET /vendor/earnings`
- `GET /vendor/settlements`
- `POST /vendor/settlements/requests`

Vendor endpoints require active vendor status, active store scope, and
store/suborder membership/ownership. `/vendor` routes must never accept a
store or suborder owned by another vendor.

## Operations

- `GET /operations/orders`
- `GET /operations/orders/{orderId}`
- `GET /operations/suborders`
- `GET /operations/suborders/{suborderId}`
- `GET /operations/payments`
- `GET /operations/exceptions`
- `POST /operations/suborders/{suborderId}/escalate`
- `POST /operations/orders/{orderId}/cancellation`
- `POST /operations/refunds/{refundId}/review`
- `POST /operations/returns/{returnId}/review`
- `POST /operations/disputes/{disputeId}/escalate`

Operations actions require explicit permissions and produce audit events.
Sensitive user/payment details are minimized in list responses.

## Logistics

- `GET|POST|PATCH /logistics/zones`
- `GET|POST|PATCH /logistics/fee-rules`
- `GET /logistics/deliveries`
- `GET /logistics/deliveries/{deliveryId}`
- `POST /logistics/deliveries/{deliveryId}/assign`
- `POST /logistics/deliveries/{deliveryId}/pickup`
- `POST /logistics/deliveries/{deliveryId}/dispatch`
- `POST /logistics/deliveries/{deliveryId}/transit`
- `POST /logistics/deliveries/{deliveryId}/delivered`
- `POST /logistics/deliveries/{deliveryId}/failed`
- `POST /logistics/deliveries/{deliveryId}/proof`
- `GET /logistics/assignments`

External courier adapters are not public API concerns in this phase. Assignment
may use internal personnel or delivery partners stored in platform records.

## Administration

- `GET|PATCH /admin/customers`
- `GET|POST|PATCH /admin/staff`
- `GET|POST|PATCH|DELETE /admin/roles`
- `GET|POST|PATCH /admin/permissions`
- `GET /admin/vendor-applications`
- `POST /admin/vendor-applications/{applicationId}/approve`
- `POST /admin/vendor-applications/{applicationId}/reject`
- `POST /admin/vendors/{vendorId}/suspend`
- `GET|POST|PATCH|DELETE /admin/categories`
- `GET|PATCH|DELETE /admin/products`
- `GET /admin/orders`
- `GET /admin/payments`
- `POST /admin/payments/{paymentId}/reconcile`
- `GET|POST|PATCH /admin/commission-policies`
- `GET /admin/ledger/accounts`
- `GET /admin/ledger/journals`
- `GET /admin/settlements`
- `POST /admin/settlements/{settlementId}/approve`
- `POST /admin/settlements/{settlementId}/reject`
- `POST /admin/settlements/{settlementId}/process`
- `GET|POST|PATCH /admin/delivery-zones`
- `GET|POST|PATCH /admin/delivery-fee-rules`
- `GET /admin/returns`
- `GET /admin/refunds`
- `GET /admin/disputes`
- `GET|POST|PATCH /admin/promotions`
- `GET|POST|PATCH /admin/settings`
- `GET /admin/audit-logs`
- `GET /admin/analytics`

Staff role assignment is never exposed as a public registration or profile
endpoint.

## Webhooks

- `POST /webhooks/paystack`

The webhook verifies provider signature and replay window, applies provider
event idempotency, compares amount/currency/order, and atomically records the
verified result. It does not mutate financial state without verification.

## Proposed NestJS controllers/modules

- `GoodsModule`
- `MarketplaceDiscoveryController`
- `VendorsModule` / `VendorApplicationsController` / `StoresController`
- `CatalogueModule` / `CategoriesController` / `ProductsController`
- `InventoryModule` / `InventoryController`
- `CartModule` / `CartController`
- `AddressesModule` / `AddressesController`
- `CheckoutModule` / `CheckoutController`
- `OrdersModule` / `OrdersController` / `SubordersController`
- `PaymentsModule` / `PaystackController`
- `FulfilmentModule` / `FulfilmentController`
- `LogisticsModule` / `LogisticsController`
- `ReturnsModule` / `RefundsModule`
- `ReviewsModule`
- `CommissionAndSettlementModule`
- `OperationsModule`
- `AdministrationModule`

Shared `AuditLogService`, Prisma, and identity exports remain reused rather
than duplicated.

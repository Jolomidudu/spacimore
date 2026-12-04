# System Architecture

## Approved direction

Phase 3.9 operational-readiness work strengthens health diagnostics,
provider timeout handling, CI quality gates and launch documentation. It does
not change the modular-monolith architecture or introduce workers, live
provider integrations or deployment infrastructure.

Spacimore is a pnpm-workspace monorepo orchestrated with Turborepo. The
platform is intended to support five marketplace ecosystems, delivered in
phases rather than simultaneously. The backend remains a single NestJS
**modular monolith**: cohesive domain modules in one application and
deployment, not independently deployed microservices.

The persistence foundation is Neon Cloud PostgreSQL accessed by Prisma ORM
7.10.1 through the Neon driver adapter. Database connectivity has been
integrated. The schema/migrations include identity, business, audit, vendor
onboarding/store, catalogue, listing/media, inventory, and the Phase 3.1
cart/cart-item and Phase 3.2 customer-address foundations. Checkout, order,
payment, delivery, and settlement remain future phases.
Migration-file presence does not establish whether an environment has applied
them.

The active implementation priority is the general-merchandise Goods
Marketplace MVP. Services, Storage, Affiliate, Agents, and Flutter are
deferred until the Goods transaction reaches its launch gate.

Phase 3.5 vendor fulfilment is implemented in the existing vendor and orders
domain modules. Suborder list/detail and lifecycle actions are store-scoped,
membership-authorized and audited. The existing `VendorSuborderStatus`,
`MarketplaceOrder` and `AuditLog` models are sufficient; no migration is
required. Vendor `FULFILLED` means ready for dispatch, not delivery completion.

## Approved technology stack

- **Web:** Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui,
  Lucide React, React Hook Form, Zod, TanStack Query, and Zustand.
- **Backend:** NestJS, TypeScript, versioned REST API, Swagger/OpenAPI, Prisma,
  and PostgreSQL.
- **Database:** Neon Cloud PostgreSQL. Initial launch geography is Nigeria;
  initial currency is NGN, stored as integer kobo in `BIGINT`/Prisma `BigInt`.
- **Payments:** Paystack is the initial customer payment provider; vendor
  payouts may use Paystack subject to supported and enabled capabilities.
- **Planned infrastructure:** Cloudflare R2 for object storage; Resend and
  Termii for email/SMS; Redis and BullMQ for background work; Meilisearch for
  search; GitHub Actions for CI/CD.
- **Future clients:** Flutter applications will use the same versioned API.
- **Hosting direction:** Vercel for web, Render for the NestJS API, and Neon
  for managed PostgreSQL.

These are architectural choices, not a requirement to install or provision
every planned service before its feature phase. Preserve explicit country and
currency so future geographic expansion can be designed without treating it
as an MVP requirement.

## Checkout and order persistence

The checkout domain is a NestJS modular-monolith workflow backed by
PostgreSQL transactions. A parent `MarketplaceOrder` owns immutable delivery
address fields and one or more `VendorSuborder` records grouped by
`(order, store)`. `OrderItem` records snapshot the purchased catalogue,
listing, variant, store, vendor, quantity, and kobo price.

### Operations logistics

Phase 3.6 introduces `LogisticsShipment` as a one-to-one operational resource
for a fulfilled `VendorSuborder`. `LogisticsShipmentEvent` is append-only
chronological tracking history. Shipment status, pickup status and delivery
status are separate enum-backed fields. Internal assignments reference existing
authorized users; third-party providers are manually recorded names. Logistics
actions use serializable transactions and `AuditLog`, and do not alter payment,
totals, inventory or order quantities.

### Phase 3.7 finance operations

Refunds attach to a successful, verified `PaymentAttempt` and the matching
parent order, with optional suborder/item scope. `Refund` and append-only
`RefundEvent` records preserve integer-kobo balances, lifecycle actors,
idempotency references and safe provider metadata. Reconciliation runs inspect
payment/order consistency and create/resolve `PaymentDiscrepancy` records
without rewriting historical payment or order totals. Finance APIs require
separate view, request, review, approval, process and reconciliation
permissions. Provider initiation is not treated as completion.

Inventory reservations use `InventoryBalance.reservedQuantity`,
`InventoryReservation`, and append-only reservation movements. Checkout locks
balances and recalculates available stock; it does not permanently consume
on-hand quantity. Active reservations expire after a configurable 30-minute
interval. The payment phase adds an idempotent server-worker sweep that
rechecks paid/active state before cancelling expired unpaid orders and
releasing reservations.

Checkout keys are customer-scoped and hashed. A repeated key returns the
existing order only for the same address and item request; conflicting reuse
is rejected. Delivery fee calculation is deliberately absent because no
approved zone/rate architecture exists.

## Workspace boundaries

- `apps/web` owns browser presentation and calls the API. It does not own
  business rules, secrets, or authorization decisions.

### Storefront presentation boundary

The storefront uses Next.js App Router server components for API-backed
homepage, search, category, brand, and product-detail rendering. A small client
component owns browser-only gallery, variant, and selected-offer state. Public
API data is fetched with `NEXT_PUBLIC_API_BASE_URL` plus the `/api/v1`
prefix; browser code never receives storage credentials or inventory quantities.
Public media URLs are backend-generated. Amounts are integer kobo strings and
are formatted in the web app without floating-point conversion.
- `apps/api` owns API transport, validation, authorization, domain workflows,
  and persistence. NestJS modules organize platform capabilities and the five
  ecosystem domains.
- `apps/worker` is reserved for background processing introduced when
  required. It is not a separate business microservice; asynchronous work must
  preserve domain ownership and share deliberate application interfaces.
- `packages/shared-types`, `packages/validators`, and `packages/config`
  contain reusable contracts, schemas, and configuration. They must not
  become a home for server-side business logic.

## Modular monolith and domain boundaries

NestJS modules provide ownership and dependency boundaries, not independent
deployment boundaries. Modules share application lifecycle and PostgreSQL.
Cross-module collaboration should use explicit interfaces/events rather than
reaching into another module's internal implementation.

The target boundaries include:

- **Shared platform:** identity/access, profiles and verification, business
  membership, locations, media, messaging/notifications, payments, ledger and
  finance, audit, support, and administration.
- **Goods:** vendors/stores, categories/catalogue, inventory, cart/checkout,
  customer-owned delivery addresses, parent orders and vendor/store
  suborders, fulfillment, returns, and refunds.
- **Services:** professional profiles, service categories/listings, quotes,
  availability, bookings/service orders, completion, and service disputes.
- **Storage:** owners/facilities/listings, units or capacity allocations,
  availability, reservations, rental agreements, occupancy, and retrieval.
- **Affiliates:** campaigns/offers, enrollment, tracking/attribution,
  conversions, commission events, adjustments, and settlements.
- **Agents:** agent profiles, mandates/authorizations, managed listings,
  leads, appointments, and approved compensation workflows.

The financial engine is shared infrastructure; it does not make each
ecosystem transaction a generic order. Goods orders, service bookings, and
storage rentals retain distinct domain states. Affiliate conversions and
agent compensation refer to qualifying source events. Shared payment and
ledger workflows preserve those source references and audit history.

## Identity and authorization

Keep accounts ecosystem-neutral. One account may have multiple roles and
specialized profiles; a user must not need a second account to become a
vendor or participate in another ecosystem. Not every capability should be a
global role: specialized profiles and domain permissions may better express
professional, storage-owner, affiliate, or agent state.

Distinguish account, role, permission, specialized profile, verification,
business membership, resource ownership, and scoped authorization/mandate.
Enforce both broad RBAC and resource-level permission checks in the backend.
An agent's ability to manage an offering never grants ownership of it.
Verification and authorization in one context do not automatically grant
access in another.

## Shared financial architecture

Use an append-only double-entry ledger. Posted journals balance by currency
and are immutable; corrections use linked compensating entries. Make
payments, provider events, commissions, refunds, adjustments, payouts,
settlements, and reconciliation idempotent and auditable. Never use a
mutable calculated balance as the only financial source of truth.

Initial NGN amounts are integer kobo in PostgreSQL `BIGINT`/Prisma `BigInt`,
not floating point. Paystack is the initial payment provider. Vendor
settlements require administrative approval in the goods MVP; payout through
Paystack is conditional on supported capabilities. No commission percentage,
tax rate, affiliate attribution policy, or final settlement timeline is
established outside the provisional 5% commission and seven-day hold in the
Phase 3.8 implementation.

## API, security, and data flow

- Version REST endpoints under `/api/v1/` and document them with Swagger.
- Validate API inputs and enforce role, permission, ownership, membership, and
  mandate checks server-side.
- Customer address records are owner-scoped. The address API uses free-text
  Nigerian locality fields, does not claim delivery serviceability, and keeps
  order-time address snapshots in the future checkout/order workflow.
- Keep secrets out of browser code. Use secure HttpOnly browser session
  cookies, Argon2id password hashing, and refresh-token rotation as
  authentication is implemented.
- Protect verification documents and sensitive media. Store references and
  metadata in PostgreSQL, not document contents.
- Verify payment webhooks and provider transaction status. Apply financial
  state changes idempotently and audit important actions.
- Use PostgreSQL transactions for workflows requiring atomic database state,
  but do not hold them open while calling external providers.

The web or future Flutter client calls the versioned API. The API validates
the request, authorizes the actor and resource, applies domain-specific rules
in the owning module, and accesses PostgreSQL through Prisma. External
integrations belong behind backend module boundaries.

## Infrastructure evolution

Introduce Cloudflare R2, Resend, Termii, Redis, BullMQ, and Meilisearch only
when the corresponding product or operational phase requires them. Use
measurements to justify cache/search infrastructure. Background processing
can use the reserved worker workspace while retaining the modular monolith's
domain ownership. Do not split the backend into microservices prematurely.

Phase 2.6 uses the NestJS storage module and an AWS S3-compatible R2 client.
Upload credentials are never returned to clients. The backend validates image
MIME type and size, creates target-scoped object keys, issues 15-minute
presigned PUT URLs and verifies the object before persisting media metadata.
Approved public media may use `R2_PUBLIC_ASSET_DOMAIN`; no public delivery
domain is assumed when it is not configured.

## Related documentation

- [Customer Address Management](../product/ADDRESS_MANAGEMENT_DESIGN.md)
  documents the Phase 3.2 address model, API, ownership controls, default
  lifecycle, and checkout boundary.
- [Catalogue and Inventory Design](../product/CATALOGUE_AND_INVENTORY_DESIGN.md)
  defines the Phase 2 catalogue, listing, variant, attribute, media, and
  inventory architecture.
  Phase 2.4 adds canonical product and variant administration at
  `/api/v1/admin/catalogue/products` under `CATALOGUE_MANAGE` authorization.
  Phase 2.5 adds store-scoped vendor listing and variant APIs at
  `/api/v1/vendors/stores/:storeId/listings` and administrative oversight at
  `/api/v1/admin/listings`; it does not introduce inventory or payment behavior.
  Phase 2.7 separates catalogue and listing moderation from publication,
  inventory, and store eligibility. Both moderation queues use
  `CATALOGUE_MANAGE`; actions are transactional and audit logged. The existing
  enum lacks a return-for-correction state, so correction uses `REJECTED`
  together with a moderation reason. Phase 2.8 provides store-scoped inventory
  locations, listing-variant balances, concurrency-safe stock changes,
  movement history, computed stock status, and `CATALOGUE_MANAGE`-protected
  administrative inspection. Checkout reservations and order-driven stock
  changes remain deferred. Phase 2.9 adds anonymous read-only discovery at
  `/api/v1/marketplace/home`, `/api/v1/catalogue/products`,
  `/api/v1/catalogue/search`, public category/brand browse routes, and product
  detail. It reuses PostgreSQL/Prisma without schema changes or an external
  search service. Offer eligibility combines canonical product and listing
  moderation/publication, store/vendor status, listing-variant status, and
  active-location stock; public responses expose only boolean availability
  and integer-kobo base offer prices. Search is bounded substring matching
  without relevance ranking or a dedicated full-text index. Public image
  URLs depend on the configured `R2_PUBLIC_ASSET_DOMAIN`; without it, URL
  fields are null.

- [Master Architecture](./MASTER_ARCHITECTURE.md) describes the product and
  platform architecture.
- [Ecosystems](../product/ECOSYSTEMS.md) defines ecosystem boundaries.
- [Database Architecture](../database/DATABASE_ARCHITECTURE.md) documents
  persistence and financial data standards.
- [Development Roadmap](../DEVELOPMENT_ROADMAP.md) defines the delivery
  sequence and dependencies.
- [Marketplace MVP Scope](../product/MARKETPLACE_MVP_SCOPE.md) defines the
  active first-release boundary.
- [Marketplace Operational Flow](./MARKETPLACE_OPERATIONAL_FLOW.md) defines
  the proposed Goods transaction and logistics flow.

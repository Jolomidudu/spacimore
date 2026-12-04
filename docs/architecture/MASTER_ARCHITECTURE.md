# Spacimore Master Architecture

## Purpose and status

Spacimore is a Nigeria-first platform intended to support five related
marketplace ecosystems. This document describes the target product and
technical architecture; it does not implement features, database models, or
infrastructure.

The approved implementation foundation remains a pnpm monorepo orchestrated
by Turborepo, a Next.js web application, and a NestJS modular monolith using
Neon PostgreSQL and Prisma ORM 7.10.1. The current Prisma schema and migration
history include identity, business, audit, vendor-application, vendor-profile,
store, and store-membership foundations; catalogue, inventory, customer
commerce, payments, delivery, and settlement models are not yet present.
Ecosystems and capabilities in this document are a target design, not a
commitment to launch them simultaneously. The active first-release scope is
the general-merchandise Goods Marketplace; the other ecosystems are deferred.

The initial launch market is Nigeria, with NGN amounts stored as integer kobo
using PostgreSQL `BIGINT`/Prisma `BigInt`. Paystack is the initial customer
payment provider and the planned payout provider subject to supported
capabilities. Preserve explicit country and currency information so
multi-country expansion remains possible without assuming it is part of MVP.

## Product architecture: five ecosystems

1. **Goods Marketplace:** Multi-vendor physical-goods commerce. It supports
   vendors and stores, catalogue and inventory, multi-store checkout, a parent
   order with store/vendor suborders, fulfillment, delivery, returns, refunds,
   and vendor settlements.
2. **Services Marketplace:** Discovery and hiring of verified professionals,
   with profiles, skills, categories, service listings/packages, coverage,
   availability, quote requests, bookings, completion, reviews, and disputes.
   The initial service workflows should prioritize fixed-price offers and
   request-a-quote; pricing models may vary by service.
3. **Storage Marketplace:** Discovery and reservation of storage facilities
   and capacity, with owner profiles, listings, capacity/availability,
   reservations, agreements, rental periods, occupancy, intake/retrieval,
   payments, extensions, cancellations, and disputes. A facility, listing,
   physical unit, capacity allocation, and rental booking are distinct
   concepts.
4. **Affiliate & Marketing Marketplace:** Affiliate profiles and enrollment,
   campaigns/offers, trackable links, clicks, attribution, conversions,
   commission calculation and adjustments, settlements, and fraud-prevention
   foundations. Earnings must refer to qualifying, verified domain
   transactions and the shared financial engine.
5. **Agents Marketplace:** Verified agents authorized to list, promote,
   coordinate, or manage offerings for another person or business. It includes
   mandates/authorizations, owner-agent relationships, managed listings,
   leads, inquiries, appointments/viewings, optional offers, compensation
   agreements, and audit history. Managing an offering does not transfer its
   ownership.

Product and operational policies for each ecosystem are defined separately
from this architecture. The platform must not presume identical pricing,
fulfillment, refund, verification, or compensation rules across ecosystems.

## Shared platform capabilities

Shared capabilities support multiple ecosystems, but domain modules remain
authoritative for their own records and workflows:

- **Identity and access:** accounts, authentication, sessions, permissions,
  resource-level authorization, business memberships, specialized profiles,
  verification, and mandates.
- **Trust:** identity/business/professional verification, reputation, and
  dispute/support workflows, with evidence access restricted by policy.
- **Location and address:** reusable location references and user/business
  addresses, with country explicit.
- **Discovery and content:** search, categories/taxonomies where appropriate,
  media references, and ecosystem-specific listings.
- **Communications:** messaging and notification delivery, introduced when
  product workflows require them.
- **Money movement:** payment attempts and verification, provider references,
  idempotency, append-only double-entry ledger, commissions, refunds,
  adjustments, payouts, settlements, reconciliation, and financial audit.
- **Operations:** administrative tools, support, audit logging, promotions,
  analytics, and platform settings.

Shared infrastructure does not imply a single generic record for all business
concepts. Reuse primitives only when their semantics are genuinely shared.
Each capability is added in its roadmap phase; it is not a request to
prematurely create all modules or tables.

## Identity and authorization

Keep identity ecosystem-neutral. A single account can act as a shopper and
later gain other capabilities without creating another account. Distinguish:

- **Account:** credentials and authenticated principal.
- **Role:** a broad capability or administrative grouping; not every
  ecosystem capability needs to be a global role.
- **Permission:** an allowed action, checked by the backend.
- **Specialized profile:** domain data for a vendor, professional, storage
  owner, affiliate, or agent.
- **Verification:** evidence and decision state for a defined subject and
  purpose; verification in one context does not imply verification in every
  other context.
- **Ownership:** the person or business that owns a resource or offering.
- **Business membership:** a user's membership and scoped authority within a
  business.
- **Authorization/mandate:** explicit, scoped, time-bounded authority for an
  agent or other actor to perform defined actions for a resource owner.

Use role-based access control for broad permissions and resource-level checks
for ownership, membership, mandate scope, and resource state. The API is
authoritative; client-provided role or resource identifiers are never proof
of access. Avoid creating a global role for every possible profile state.

## Transaction and financial architecture

Use domain-specific transaction records rather than one universal order:

- Goods use a parent checkout/order with store/vendor suborders and immutable
  order-item commercial snapshots.
- Services use bookings and service orders with their own quote, schedule,
  completion, cancellation, and dispute lifecycle.
- Storage uses reservations and rental agreements with explicit capacity,
  rental period, occupancy, and intake/retrieval lifecycle.
- Affiliate conversions and commission events refer to qualifying source
  transactions; they are not goods orders.
- Agent-related transactions and compensation refer to the managed offering,
  mandate, and approved compensation agreement.

All relevant domains integrate with shared payment, verification, ledger,
commission, refund/adjustment, settlement, payout, reconciliation, and
dispute-adjustment capabilities through defined module interfaces. Paystack is
the approved initial payment provider. Vendor payouts are planned through
Paystack only if the required capability is supported and enabled.

Financial records use an append-only, double-entry ledger. Posted journals
must balance per currency and are never edited or deleted; corrections use
linked reversing or compensating journals. Idempotency and unique provider
references prevent duplicate processing. Amounts in the initial NGN scope are
integer kobo in `BIGINT`, never floating point. Do not invent commission
rates, attribution windows, taxes, fee treatment, or settlement timelines.

The MVP goods decisions remain in force: one checkout may contain products
from multiple stores, its parent order groups into vendor/store suborders,
refunds support order-item-level tracking, commissions are configurable by
vendor or category and snapshotted at checkout, inventory is tracked by
product and warehouse, and vendor settlements require auditable
administrative approval.

## Technical architecture and module boundaries

The backend remains one NestJS application and deployment, organized as a
modular monolith. NestJS modules are code and ownership boundaries, not
separately deployed services. Modules should expose deliberate interfaces;
avoid reaching into another module's internal implementation.

Target boundaries include:

- Shared platform modules: identity/access, profiles/verification, locations,
  media, messaging/notifications, payments, finance/ledger, audit, support,
  and administration.
- Ecosystem modules: goods catalogue/inventory/commerce/fulfillment; services
  discovery/booking; storage discovery/reservation/rental; affiliate
  campaigns/attribution/conversions; agents/mandates/managed listings.
- Platform-wide discovery and promotions may coordinate ecosystem modules
  through explicit contracts without owning their transaction state.

Technology responsibilities:

- **Next.js App Router:** browser experience; calls the versioned API and
  does not own business rules, credentials, or authorization decisions.
- **NestJS:** REST API under `/api/v1`, validation, authorization, domain
  workflows, and integration boundaries; document endpoints with Swagger.
- **Neon PostgreSQL and Prisma:** relational persistence and migrations,
  owned by the API. Financial workflows use appropriate database
  transactions.
- **Cloudflare R2:** planned object storage for media and sensitive
  documents, with access controls; store references/metadata rather than
  document contents in ordinary database rows.
- **Paystack:** initial payment integration and conditional payout
  integration, verified server-side.
- **Resend and Termii:** planned email and SMS delivery integrations,
  introduced with notification workflows.
- **Redis and BullMQ:** later options for caching and asynchronous work when
  operational needs justify them. The reserved worker workspace is not a
  separate business service.
- **Meilisearch:** later search infrastructure if database-backed discovery
  no longer meets measured requirements.
- **Flutter:** future clients use the same stable, versioned backend API.

Adopt infrastructure incrementally; do not install or provision every listed
technology in advance. Do not introduce microservices prematurely.

## Launch strategy and MVP recommendation

The proposed order is sensible with a small sequencing adjustment:

1. **Shared platform foundation:** identity/access, profiles needed for the
   first launch, audit, location, media, payment/ledger primitives, and
   operational controls. Build only the capabilities needed to support goods
   safely; avoid speculative implementations for all ecosystems.
2. **Goods Marketplace:** launch the first complete marketplace transaction
   path, from vendor onboarding and catalogue through checkout, fulfillment,
   refunds, and approved settlements.
3. **Services Marketplace:** reuse account, trust, discovery, communication,
   payment, finance, review, and support capabilities while implementing
   service-specific quote/booking/completion lifecycles.
4. **Agents Marketplace:** add mandates and resource-scoped authorization
   before managed listings, leads, appointments, or compensation.
5. **Storage Marketplace:** launch after reservation/capacity semantics and
   conflict prevention are explicitly selected and tested.
6. **Affiliate Marketplace:** add after transaction verification, attribution
   policy, fraud controls, and financial reversal/settlement workflows are
   operational.

Goods is the recommended MVP because its core catalogue and order model is
already the most developed approved domain. Each later ecosystem has
different operational and policy risks. The architecture supports all five
from the beginning, but launch gates, acceptance criteria, and owner-approved
policies are required before each phase.

## Unresolved decisions

The architecture deliberately leaves these for product, legal, finance, and
operations owners:

- Which capabilities and user journeys are required for each launch, and the
  exact verification evidence, reviewer process, and retention policy.
- Whether a specialized profile can be attached to a person, business, or
  both; business membership lifecycle and fine-grained permissions.
- Agent mandate form, legal effect, scope, revocation, dispute ownership, and
  compensation terms.
- Service cancellation, rescheduling, completion evidence, pricing models,
  refund/dispute handling, and provider payout eligibility.
- Storage capacity representation (fixed units versus divisible capacity),
  reservation holds/expiry, overlap prevention rules, access controls,
  liability, cancellation, and dispute policy.
- Affiliate enrollment, eligible transactions, attribution model/windows,
  fraud rules, commission calculation, reversals, and settlement eligibility.
- Commission precedence and calculation mechanics, earnings-availability
  milestone, payout capability, holds/reserves, settlement/retry timelines,
  tax treatment, and reconciliation operations. No rates or timelines are
  assumed.
- Country-specific currency units, tax, payment, KYC, privacy, and retention
  requirements before geographic expansion.

These are not reasons to collapse domain boundaries or create speculative
tables. Resolve them before implementing the affected behavior.

## Related documentation

- [Ecosystems](../product/ECOSYSTEMS.md) defines ecosystem scope and boundaries.
- [System Architecture](./SYSTEM_ARCHITECTURE.md) records the technical
  implementation architecture.
- [Marketplace MVP Scope](../product/MARKETPLACE_MVP_SCOPE.md) defines the
  active first-release boundary.
- [Marketplace Operational Flow](./MARKETPLACE_OPERATIONAL_FLOW.md) describes
  the target first Goods transaction.
- [Database Architecture](../database/DATABASE_ARCHITECTURE.md) records
  persistence and financial data standards.
- [Development Roadmap](../DEVELOPMENT_ROADMAP.md) defines phased delivery
  and dependencies.

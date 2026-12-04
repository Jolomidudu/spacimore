# Spacimore Marketplace Ecosystems

## Purpose

Spacimore is a Nigeria-first platform with five planned marketplace
ecosystems. This document defines their product boundaries and shared
capabilities. It is an architecture and planning document, not a commitment
to launch every ecosystem at once or an implementation specification for
every policy.

The recommended first commercial launch is the Goods Marketplace. Later
ecosystems can reuse identity, trust, discovery, communication, payments,
finance, support, and operations while retaining their own domain workflows
and transaction records.

## 1. Goods Marketplace

A multi-vendor marketplace for physical goods.

**Core concepts:** vendors, stores, categories, products, attributes,
variants, media, pricing, warehouses, inventory, carts, wishlists, checkout,
orders, fulfillment, shipments, returns, refunds, and vendor settlements.

**MVP transaction shape:** one checkout can include products from multiple
stores. It creates a parent order and separate vendor/store suborders. Order
items preserve product name, SKU, price, quantity, store/vendor, and applied
commission terms as transaction-time snapshots.

Inventory is tracked per product and warehouse. Refunds support item-level
tracking. Commission policies may target a vendor or category, with effective
terms snapshotted for the purchase. Vendor settlements require administrative
approval in the MVP.

## 2. Services Marketplace

A marketplace for finding and hiring verified professionals, including
tradespeople, educators, drivers, mechanics, designers, cleaners, builders,
software developers, and other service providers.

**Core concepts:** professional profiles, skills, service categories,
listings, packages, pricing, coverage areas, availability, quote requests,
bookings, service orders, completion records, reviews, and disputes.

Prioritize fixed-price offers and request-a-quote flows initially. Do not
assume a single pricing model: some services may be fixed-price, quote-based,
time-based, or otherwise require a separately approved model. A service
booking/order has its own lifecycle; it is not forced into the goods order
and suborder model.

**Dependencies:** shared identity and verification, locations, discovery,
messaging/notifications, payment and ledger primitives, support, and audit.
Define cancellation, completion, refund, and dispute policy before launch.

## 3. Storage Marketplace

A marketplace that connects storage-space owners with people and businesses
that need storage. Examples include warehouses, rooms, containers, units,
household/business inventory, agricultural storage, and possibly refrigerated
storage if approved for scope.

**Core concepts:** storage owner profiles, facilities, listings, units or
capacity allocations, capacity, availability, reservations, rental
agreements, rental periods, occupancy, intake, retrieval, rental payments,
extensions, cancellations, and disputes.

Keep these concepts distinct:

- A **facility** is a physical location or operation.
- A **listing** describes an offer discoverable by customers.
- A **unit** is a separately identifiable space, if the capacity model uses
  fixed units.
- A **capacity allocation** represents reserved or occupied quantity/space.
- A **reservation/rental** is a customer's time-bounded transaction.

The design must prevent overlapping allocations and oversubscription. Do not
finalize the capacity model until fixed units and divisible capacity have
been compared for operational accuracy, concurrency, pricing, and customer
experience. No storage liability, access, cancellation, or insurance policy
is implied here.

**Dependencies:** shared identity/verification, location, discovery, media,
payments/ledger, notifications, support, and concurrency-safe reservation
logic.

## 4. Affiliate & Marketing Marketplace

A marketplace in which enrolled marketers promote eligible goods or services
and can earn rewards from qualifying transactions.

**Core concepts:** affiliate profiles, campaigns, campaign offers,
enrollment, tracking links, click events, attribution, conversions,
commission calculations, adjustments/reversals, settlements, and fraud
prevention foundations.

An affiliate conversion must reference a qualifying source transaction whose
status and payment have been verified under the relevant domain's rules.
Affiliate commission events integrate with the shared financial engine; they
are not independent balances or generic orders.

Do not invent commission rates, attribution windows, cookie/device rules,
eligible transaction types, fraud thresholds, or reversal policies. Record
and approve those policies before building tracking or payout behavior.

**Dependencies:** domain transaction verification, identity, campaign
operations, attribution policy, fraud controls, ledger, adjustments, and
settlements.

## 5. Agents Marketplace

A marketplace for agents who are authorized to list, promote, coordinate, or
manage offerings on behalf of individuals or businesses. Potential offerings
include houses, apartments, land, vehicles, commercial property, and approved
goods or services.

**Core concepts:** agent profiles and verification, owner-agent relationships,
mandates/authorizations, managed listings, leads, inquiries, appointments,
viewings, optional offers, compensation agreements, and audit history.

An agent's ability to manage or promote a listing does not make the agent its
owner. Authorization must be explicit, scoped to resources and permitted
actions, revocable, and checked by the backend. The platform must retain the
resource owner's identity and a history of authorization and management
actions.

Do not invent legal requirements, ownership rules, mandate terms, agent
compensation, or dispute allocation. Resolve them with the relevant owners
before implementation.

**Dependencies:** identity and verification, business membership/resource
authorization, media, discovery, messaging, lead/appointment operations,
audit, and approved compensation policy.

## Shared capabilities

Ecosystems can reuse platform capabilities while retaining domain-specific
data and state transitions:

- Identity, authentication, permissions, profiles, and business membership.
- Identity, business, professional, vendor, storage-owner, affiliate, and
  agent verification as their policies are approved.
- Resource ownership, scoped authorization, and agent mandates.
- Addresses, locations, media storage/references, search, and discovery.
- Messaging, notifications, customer support, reviews, and disputes.
- Payment initiation and verification, provider references, idempotency,
  append-only double-entry ledger, commissions, refunds, adjustments,
  settlements, reconciliation, and financial audit.
- Promotions, analytics, platform settings, and administrative operations.

Use a shared capability only where its meaning and controls are common. Do
not force all ecosystem workflows into one user role, listing, order, booking,
or commission policy.

## Cross-ecosystem transaction principles

- Goods orders, service bookings/orders, and storage rentals are distinct
  domain transactions.
- Affiliate conversions and agent compensation are related financial events,
  not generic orders.
- Shared payments and finance link to domain transactions through explicit
  source references and idempotent workflows.
- All monetary records carry a currency. Initial NGN amounts use integer
  kobo in PostgreSQL `BIGINT`/Prisma `BigInt`; no floating-point financial
  values.
- Posted ledger journals are append-only and double-entry. Correct errors
  with compensating entries, not edits or deletion.
- A verified payment or approved policy transition is required before
  recognizing relevant financial entitlements. Exact policy depends on the
  transaction domain and is not specified here.
- Disputes, refunds, cancellations, and commissions can have different rules
  in each ecosystem; the shared financial engine must preserve their distinct
  sources and audit trails.

## Recommended launch sequence

1. Shared foundation needed for launch, including identity/access, audit,
   profiles, verification, location, media, and payment/ledger capabilities.
2. Goods Marketplace as the first end-to-end MVP.
3. Services Marketplace, reusing shared capabilities but implementing
   service-specific quoting, booking, and completion.
4. Agents Marketplace, after scoped authorization and mandate workflows are
   established.
5. Storage Marketplace, after capacity and reservation-conflict policies are
   decided.
6. Affiliate & Marketing Marketplace, after attribution, fraud, transaction
   eligibility, and commission reversal policies are approved.

This order is a recommendation, not an irreversible product decision. The
architecture supports all five ecosystems from the beginning; each launch
requires its own approved scope and readiness criteria. See the
[Development Roadmap](../DEVELOPMENT_ROADMAP.md) for phase dependencies.

## Decisions still required

Product, finance, legal, trust, and operations owners must decide the
following before implementation of affected features:

- Profile-to-person/business relationships and role/permission granularity.
- Verification evidence, review process, and retention by profile type.
- Goods commission precedence/calculation, earnings eligibility, refund
  allocation, and settlement processing policy.
- Service pricing, cancellation, rescheduling, completion, refunds, and
  disputes.
- Storage fixed-unit versus divisible-capacity model, conflict/expiry rules,
  access, liability, and cancellation.
- Affiliate enrollment, attribution, eligible transactions, rates, fraud,
  reversals, and settlement rules.
- Agent mandate/legal form, action scope, revocation, listing ownership,
  compensation, and disputes.
- Country-specific requirements for any expansion beyond Nigeria.

No commission percentages, tax rates, settlement timelines, or legal policies
are set by this document.

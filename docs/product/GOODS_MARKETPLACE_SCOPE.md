# Goods Marketplace Scope

> Active pivot: [Marketplace MVP Scope](./MARKETPLACE_MVP_SCOPE.md) is the
> authoritative first-release scope. This earlier Goods scope remains
> reference material where it is consistent with that document.

## Purpose

This document defines the first-release scope for the Spacimore Goods
Marketplace. It is an audit and planning specification, not an implementation
commitment. The Goods Marketplace is the only ecosystem in this phase.

## Existing foundation

The repository has a working monorepo structure, Next.js App Router
foundation, NestJS modular monolith, Prisma 7.10.1/Neon/PostgreSQL integration,
Swagger setup, health checks, and an implemented identity foundation:

- `User`, `PasswordCredential`, `VerificationChallenge`, `AuthSession`,
  `RefreshToken`
- `Role`, `Permission`, `RolePermission`, `UserRole`
- `Business`, `BusinessMembership`
- `AuditLog` and secret-minimized audit helpers
- email verification and a database-backed verification email outbox
- Argon2id password credentials and refresh-token hashing/rotation design

The web application has a marketplace placeholder plus login and vendor/admin
route foundations. Vendor application review, vendor profiles, stores,
store memberships, and their API controllers/services are implemented in the
current worktree. The Prisma schema includes these vendor/store models, but
there are no catalogue, inventory, customer shopping, order, payment,
delivery, refund, ledger, or settlement models or API modules yet. The worker
workspace is reserved and has no implementation. The shared-types,
validators, and config packages have no source packages yet.

## MVP customer scope

### Required

- Discover active products through the marketplace homepage, categories, and
  subcategories
- Search and filter products
- View product details, images, price, discount, variants, availability, and
  selected store/vendor context
- Maintain a signed-in cart containing products from multiple stores
- Review and edit cart quantities
- Manage saved delivery addresses
- Select a delivery address and delivery zone at checkout
- Create a parent order and one suborder per vendor/store
- Calculate delivery fee and totals server-side in NGN kobo
- Initiate and verify Paystack payment
- Receive order confirmation and view order history/detail
- Track independently progressing vendor suborders and deliveries
- Cancel an order or suborder only while policy permits
- Request a return or refund for eligible items
- Submit a purchase-verified product review after fulfilment

### MVP limits

- Signed-in carts only; guest cart persistence is not required
- One primary product category; variant support is required only for clearly
  identified launch variants
- Product wishlist is optional for first launch
- Promotions are included only after the underlying checkout and allocation
  rules are approved
- No external courier integration
- No guest checkout unless separately approved

## MVP vendor scope

- Individual or registered-business vendor application
- Submit evidence and wait for administrator review
- Create and manage one or more stores after approval
- Manage store status, profile, branding metadata, and business information
- Add, edit, archive, and submit products for moderation
- Upload and order product images
- Define variants and availability for launch categories
- Set price and discount values within approved rules
- Manage warehouses and stock
- Receive and accept/reject suborders
- Pick, pack, dispatch, and update fulfilment status
- View orders, suborders, sales, commission calculations, earnings, and
  settlement history
- Receive refunds and cancellations with immutable order snapshots

## M2 implementation boundary

M2 implements vendor onboarding and store operations only:

- individual and registered-business applications;
- draft, submitted, under-review, action-required, approved, and rejected
  application states;
- approved vendor profiles and administrative suspension/reactivation;
- registered-business `Business` and owner `BusinessMembership` creation on
  approval;
- store creation, ownership, status, unique slugs, and store-level membership;
- server-side permission, ownership, and cross-vendor isolation checks;
- application review history and secret-minimized audit events;
- vendor and administration route foundations in the Next.js application.

Products, cart, checkout, payment, inventory, logistics, settlements, and
sales statistics remain outside M2.

### M2R2 remediation boundaries

M2R2 hardens the implemented vendor/store workflow. It adds direct submission
to `SUBMITTED`, conditional lifecycle transitions, self-approval prevention,
owner/manager/member store authorization, explicit vendor-controlled store
status transitions, complete individual/business final-state validation,
concurrent duplicate/slug error handling, and repeatable staff permission
provisioning. It does not add catalogue or later marketplace domains.

Business membership may authorize vendor operations, but a membership alone
must not prove store or suborder ownership. Store and suborder checks remain
resource-specific.

## Operations scope

- View all parent orders and suborders
- Check payment verification and reconciliation state
- Monitor vendor acceptance and fulfilment
- Detect failed, delayed, split, cancelled, and refunded orders
- Coordinate independent suborders
- Request or execute cancellation and refund workflows within permission
- Receive and triage returns and disputes
- View inventory and fulfilment exceptions
- Record auditable operational actions

## Logistics scope

- Delivery zones and service areas
- Zone/fee configuration
- Delivery created only for eligible paid suborders
- Assignment to internal personnel or delivery partners
- Pickup, dispatch, in-transit, delivered, failed-delivery, and cancelled states
- Delivery notes and proof-of-delivery metadata
- Delivery history and timestamps
- No external courier API integration in this release

## Administration scope

- Manage customers and staff accounts
- Review vendor applications
- Approve, suspend, or reject vendors and stores
- Moderate products
- Manage categories and subcategories
- View and act on orders, suborders, and fulfilments
- Reconcile payments and payment events
- Configure commission rules
- Review vendor balances/ledger results and settlement requests
- Approve or reject settlements
- Configure delivery zones and fees
- Manage delivery assignments
- Process refunds, returns, and disputes
- Manage promotions and marketplace settings
- Manage staff roles and least-privilege permissions
- View audit logs and marketplace analytics

Public role assignment is prohibited. Staff users receive roles and permissions
only through protected administrator workflows.

## Minimum acceptance boundary

The first release is usable when a customer can discover a product, place a
multi-store checkout, complete verified payment, track suborders and delivery,
and request an eligible cancellation/return. It is operational when vendors
can onboard and fulfil approved suborders, operations can coordinate
exceptions, logistics can manage delivery, finance can reconcile and settle,
and administrators can audit and moderate the workflow.

# Catalogue and Inventory Design

## Purpose

This document defines the architecture for the Goods Marketplace catalogue
and inventory foundation. It is an implementation specification for a later
Phase 2 subphase; it does not authorize schema changes or implementation.

It builds on the existing identity, vendor, store, membership, permission,
and audit foundations. It follows the modular-monolith, PostgreSQL/Prisma,
and `/api/v1` conventions in [System Architecture](../architecture/SYSTEM_ARCHITECTURE.md),
[Goods Marketplace Architecture](../architecture/GOODS_MARKETPLACE_ARCHITECTURE.md),
[Goods Marketplace MVP Scope](./MARKETPLACE_MVP_SCOPE.md), and
[Development Roadmap](../DEVELOPMENT_ROADMAP.md).

## 1. Architecture overview

Catalogue and inventory are separate Goods-domain modules:

- `catalogue`: category taxonomy, brands, canonical products, attribute
  definitions, product variants, product media, and moderation.
- `inventory`: stock ownership, warehouses or locations, stock balances,
  inventory movements, and future reservations.
- `vendors`: approved vendor/store ownership and store membership remain in
  the existing vendor module.
- `listings`: the vendor-facing offer/workflow should be owned by a dedicated
  module or by the catalogue module's listing boundary. It must not be
  hidden inside `CatalogProduct` or `Store`.

PostgreSQL remains the source of truth. Prisma models are logical in this
document until a migration is separately approved. Public discovery reads
must expose only approved, published catalogue records and active offers.
Draft/vendor-only data must remain inaccessible through public API paths.

## 2. Domain definitions

| Domain record | Owning responsibility |
|---|---|
| Category | Marketplace taxonomy and category rules |
| Brand | Marketplace-managed brand identity |
| CatalogProduct | Marketplace canonical product identity, description, category, brand, and approval state |
| ProductVariant | One canonical variation of a catalog product, such as size and colour |
| ProductAttributeDefinition | Typed attribute definition and validation rules |
| CatalogProductAttributeValue | Validated category-specific value on a catalogue product |
| ProductListing | A vendor/store's offer to sell a catalogue product |
| ListingVariant | A sellable listing/variant combination with vendor SKU and offer price |
| Warehouse/InventoryLocation | Store-owned physical stock location |
| InventoryBalance | On-hand and reserved quantities for a listing variant/location |
| InventoryMovement | Append-only audited stock change |

## 3. Product, listing, variant, and SKU

These concepts must remain distinct:

- **CatalogProduct** is the canonical marketplace record. It describes what
  the item is, independently of who sells it.
- **ProductListing** is one vendor/store offer for a catalog product. One
  store should have at most one active listing per catalog product.
- **ProductVariant** is a canonical form of the catalog product, such as
  a 128 GB black smartphone or UK size 42 red shoe.
- **ListingVariant** is the vendor/store's sellable form of a variant. It
  holds the vendor SKU, offer price/sale price, and listing-specific status.
- **SKU** is a vendor-specific inventory identifier. It belongs to
  `ListingVariant`, not to the canonical catalogue product or category.

Canonical variants may use no commercial price. A listing variant may add
pricing, stock, vendor SKU, and availability. For a non-variant product,
create one `ListingVariant` row with `variantId = null`; do not create a
fake product variant or SKU at the catalogue level.

If several vendors sell the same smartphone, they share the approved
`CatalogProduct` and canonical variants where appropriate, but retain
separate `ProductListing`, `ListingVariant`, SKU, price, stock, fulfilment
settings, and moderation records.

The model should support canonical catalogue creation by approved staff or
vendors, but final product ownership is a policy decision. In the MVP,
staff moderation is authoritative. A vendor-created canonical product can
be implemented as a submission candidate and linked to the vendor that
introduced it, never as implicit marketplace ownership.

## 4. Category architecture

Use an adjacency-list hierarchy with `parentId`, depth, full path, status,
position, and timestamps:

- `Category.parentId` is nullable for the root.
- A category has a unique normalized global slug.
- A category can be inactive, hidden, or archived independently of its
  descendants.
- Sorting is by `position`; stable secondary sorting uses `name`.
- Cycle prevention belongs in domain services and should be backed by
  transactional validation or a database technique when concurrency requires
  it. Never rely only on client input.
- For large descendant queries, add a closure table in a later migration if
  measured query needs justify it. Adjacency alone is sufficient for MVP.

Do not hardcode the category tree or category names in application code.
Store descriptions and category images as moderated metadata and object
references. Category visibility and public searchability are separate fields
so an inactive category can be retained without deleting its history.

Initial categories and subcategories remain administrator-owned configuration.
The launch category set should be seed/configuration data or database records,
not switch statements or frontend route lists.

## 5. Attribute architecture

Use a **hybrid typed attribute model**:

- `AttributeDefinition` is a marketplace-level, typed field definition.
- `CategoryAttribute` connects an attribute to each category and defines
  requiredness, ordering, searchability, variation eligibility, and
  inherited behavior.
- `AttributeOption` normalizes selectable values for
  `SINGLE_SELECT` and `MULTI_SELECT`.
- `CatalogProductAttributeValue` stores validated values for a product.

Use separate typed columns plus an option join table:

- `textValue TEXT` for text
- `numberValue NUMERIC` or an explicit decimal type for exact non-currency
  measurements
- `booleanValue BOOLEAN`
- `singleOptionId` or a normalized option join for selection
- `multiOptionId` join rows for multi-select

Do not store arbitrary JSON as the primary attribute value. JSON is suitable
only for presentation metadata, units, or non-searchable import evidence;
it must not replace validated typed values.

Each attribute definition has a stable `code`, display name, data type, unit,
and status. Unit conversion rules require a separate approved unit model.
Do not expose free-form unit strings for numeric attributes until a
controlled unit registry is implemented.

Category inheritance should be explicit: a child category can inherit
attributes from its ancestors and can override display labels or requirement
rules. Override behavior must be decided, not silently inferred.

This design avoids migrations for a new attribute, preserves database
consistency, supports search/filtering indexes, and avoids the maintenance
cost of one JSON field per category.

## 6. Brand architecture

Use a global `Brand` record with:

- name and normalized slug
- optional description
- optional logo object key and metadata
- visibility and moderation status
- timestamps and optional archived state

`CatalogProduct.brandId` is optional. Brand is not a category attribute and
is not assumed for every general-merchandise product.

Brand names and slugs are unique when active. Do not delete a brand that is
referenced by historical catalogue records; archive or suspend it instead.

Brand administration is staff-controlled for MVP. Vendors may suggest a
brand but should not create a marketplace-wide brand silently.

## 7. Product and variant architecture

### CatalogProduct

Recommended fields:

- `id`, `name`, `slug`
- `shortDescription`, `description`
- `categoryId`, `brandId?`
- `moderationStatus`, `visibilityStatus`
- `searchable`, `publishedAt?`
- `identifiers` such as GTIN/EAN/MPN when policy-approved
- `createdByUserId?`, `submittedAt`, `reviewedAt`, timestamps

Use a globally unique immutable public slug. Generate a deterministic
normalized slug, add a suffix on conflict, and retain the old slug as an
`CatalogSlugHistory` row if redirects or URL stability are required.
Slug stability and redirect behavior must be approved; the minimum is to
retain the current slug and never recycle it while referenced.

Product status should be separated from moderation:

- moderation status: draft, submitted, approved, rejected, suspended,
  archived
- publication/search fields: publication state or published timestamp,
  searchable flag

Do not expose an arbitrary `status` string supplied by a vendor.

### Canonical variants

Use category-owned variation definitions:

- `VariationDefinition`: stable code, display name, category applicability
- `VariationOption`: normalized option and display label
- `CategoryVariationRule`: requiredness, ordering, and allowed combinations

A product variant is identified by its product and option combination:

```text
CatalogProductVariant
  id
  catalogProductId
  status
  optionSignature
  timestamps

CatalogProductVariantOption
  variantId
  variationDefinitionId
  variationOptionId
```

Use a canonical option-signature hash for uniqueness and fast lookup. The
signature must derive only from normalized option IDs and be immutable.
Variant SKU and price do not belong here.

Category variation rules allow size/colour for shoes, storage/colour for
phones, size/colour for shirts, and model/configuration for appliances
without changing schema or API shape.

## 8. Vendor listing architecture

`ProductListing` fields:

- `catalogProductId`
- `vendorId`
- `storeId`
- base/vendor-specific title, short description, and description overrides
- moderation status
- active/published state
- timestamps and suspended/archived dates

Constraints:

- unique `(storeId, catalogProductId)` for the MVP listing rule
- listing store and vendor must agree; enforce with service validation and
  referential checks
- store membership cannot bypass store/vendor ownership checks
- listing may reference only an approved catalogue product, or only a
  pending product if staff policy permits a controlled submission

`ListingVariant` fields:

- `listingId`
- optional `catalogVariantId`
- `vendorSku`
- `currency`
- `basePriceKobo`
- optional `salePriceKobo`
- listing variant status
- timestamps

Constraints:

- unique `(listingId, catalogVariantId)` where variant is non-null
- for no-variant listings, application logic or a partial unique index
  permits only one row with `catalogVariantId IS NULL`
- vendor SKU normalized; unique `(storeId, vendorSku)`
- sale price must be positive and <= base price in the current implementation
- unless a future approved promotion policy changes that rule
- no float monetary fields

The store may use vendor-specific title or description where policy permits,
but the canonical product remains the search/content identity. Vendor
overrides must be moderated as listing content rather than silently rewriting
the canonical product.

## 9. Phase 2.5 vendor listing implementation

Vendor listing APIs are exposed beneath
`/api/v1/vendors/stores/:storeId/listings`. Store owners and active store
managers may create, search, retrieve, update, publish, and manage listing
variants. Every mutation verifies the store owner/vendor status and the
specific store membership boundary.

Listings link only to canonical products that are approved, published, and
searchable. They begin as `DRAFT`/`INACTIVE`, remain independent of canonical
publication and inventory availability, and require approval before vendor
publication. Listing variant canonical mappings must belong to the listing's
canonical product and be active.

Vendor SKUs are unique within a store. Canonical variant mappings are unique
per listing, and a listing may contain one unmapped variant for a
non-variant offer. Monetary values use positive integer kobo strings and are
returned as strings to preserve `BigInt` precision.

Administrators use `/api/v1/admin/listings` under existing
`VENDOR_ADMIN_MANAGE` authorization. Listing and variant creation, updates,
status changes, SKU changes, price changes, and administrative lifecycle
actions are audit logged. No inventory, promotion, discount, or payment
behavior is included.

## 10. Phase 2.7 catalogue and listing moderation

Canonical product and vendor listing moderation use separate existing enums:
`DRAFT`, `SUBMITTED`, `APPROVED`, `REJECTED`, `SUSPENDED`, and `ARCHIVED`.
There is no separate “returned for correction” enum. A correction request uses
`REJECTED` plus a moderation reason and the
`CATALOGUE.PRODUCT_RETURNED_FOR_CORRECTION` or
`VENDOR.LISTING_RETURNED_FOR_CORRECTION` audit action.

Canonical product publication is separate from moderation. A product can be
`APPROVED` while remaining `INACTIVE`; active publication requires
`APPROVED` moderation, active publication status, and searchable eligibility.
Listing moderation is independent: an approved product does not approve a
listing. Approval of a listing does not create inventory or make the listing
active; store eligibility and listing publication remain separate checks.

Existing `CATALOGUE_MANAGE` permission covers canonical product and listing
moderation. Listing administration no longer uses `VENDOR_ADMIN_MANAGE` as the
moderation authority. `SUPER_ADMIN` retains the existing permission bypass.

Direct catalogue product and listing moderation fields are not editable by
vendor or general update APIs. Vendors submit draft/rejected listings and
read safe moderation feedback through store-scoped routes. Rejection,
correction, suspension, reinstatement, and publication decisions are recorded
transactionally in audit history. Moderation reason text is retained only in
audit metadata and is exposed to the owning vendor where feedback is allowed.

## 11. Inventory architecture

### Minimum MVP

Use store-owned inventory locations:

```text
InventoryLocation
  id
  storeId
  name
  status
  isPrimary

InventoryBalance
  id
  inventoryLocationId
  listingVariantId
  onHandQuantity
  reservedQuantity
  updatedAt

InventoryMovement
  id
  inventoryLocationId
  listingVariantId
  quantityDelta
  onHandBefore?
  onHandAfter?
  reason
  sourceType
  sourceId
  actorUserId?
  requestId?
  createdAt
```

For MVP, one primary location per store is sufficient. A true warehouse
model can be added now under the name `InventoryLocation` rather than
prematurely adding provider logistics models.

`availableQuantity` is `onHandQuantity - reservedQuantity`. Do not store it
as an independent mutable balance. PostgreSQL checks must keep quantities
non-negative and prevent `reservedQuantity > onHandQuantity`.

Unique `(inventoryLocationId, listingVariantId)` prevents duplicate balances.
Stock is owned by the store/vendor hierarchy and is changed only through
authorized inventory operations.

Phase 2.8 adds `InventoryBalance.lowStockThreshold` as a non-negative integer
defaulting to zero, plus non-negative nullable `InventoryMovement.onHandBefore`
and `onHandAfter` integers. Null snapshots are reserved for legacy movements;
new stock adjustments populate both values. Zero means no low-stock warning
until an authorized store member configures a positive threshold. Computed
status uses available quantity:
`OUT_OF_STOCK` at zero, `LOW_STOCK` above zero and at or below the threshold,
and `IN_STOCK` above the threshold. Inventory APIs must record both movement
snapshots atomically with the balance update; old movement rows, if any, must
not be assigned fabricated snapshots.

The vendor API is store-scoped under
`/api/v1/vendors/stores/:storeId/inventory`. Active store members can read
inventory and movement history; only the owner or an active manager can change
locations, thresholds, or stock. Absolute stock-setting is owner-only. A
location belongs to exactly one store, and a location with on-hand or reserved
stock cannot be deactivated.

Initialize a variant/location balance once, including at zero. Later stock
changes use explicit increase, decrease, or owner-only absolute adjustment
operations; each requires a reason and writes the balance, movement, and audit
record in one transaction. Repeated idempotency keys do not apply the change
twice. Concurrent changes lock the location against deactivation and lock the
balance row before calculating the new quantity. Neither operation creates
reservations or consumes stock for checkout.

Stock status is computed from available quantity; it does not change listing
moderation or publication. Zero available stock is not purchasable, and stock
does not make a suspended or unpublished listing eligible. Staff inventory
oversight reuses `CATALOGUE_MANAGE`, including its existing `SUPER_ADMIN`
bypass.

### Movement history

Every stock-affecting change must produce an append-only
`InventoryMovement` in the same database transaction:

- receipt/restock
- sale/delivery decrement
- cancellation/return increment
- manual correction
- damage/loss
- reserve/release when checkout is implemented
- cycle count or approved adjustment

Movements include an idempotency key where an external workflow or retry
could create a duplicate. Movement deletion is prohibited.

The minimum MVP requires movement history; a mutable stock number alone is
not sufficient for reconciliation. Keep source references typed or use
constrained source enums, never an unconstrained source ID type.

### Reservations

Checkout reservation is a later transaction requirement, not a catalogue
detail. The MVP inventory model may include `reservedQuantity` and movement
reason support, but the dedicated reservation ledger should be introduced
with checkout:

- `InventoryReservation`
- listing variant/location
- quantity
- reservation expiry
- source order/cart
- status
- idempotency key

Reservation expiry, payment expiry, and stock release are unresolved policy
questions. Until they are implemented, inventory may be decremented only
through explicitly auditable operations; do not pretend reservations exist.

### Concurrency

Use transactions and row locks for stock changes. Never read available stock
and then issue a separate unchecked update.
An inventory adjustment API must:

1. verify listing/store/vendor authorization;
2. validate the physical quantity or delta;
3. lock the location and balance and validate the resulting non-negative on-hand quantity;
4. update the balance and insert the movement with before/after quantities;
5. write audit metadata in the same transaction.

## 10. Media architecture

Cloudflare R2 is an S3-compatible object-storage dependency for catalogue
Phase 2.6. The API generates short-lived presigned upload URLs and verifies
uploaded objects with `HeadObject` before creating media metadata.

PostgreSQL stores the R2 object key and finalized metadata:

- `objectKey`
- `mediaType`
- `contentType`
- byte size
- dimensions
- checksum
- alt text
- position
- primary flag
- moderation status
- uploaded by
- timestamps

Server-generated keys:

- catalog product: `catalog-products/{catalogProductId}/{uuid}.{ext}`
- listing: `listing-media/{listingId}/{uuid}.{ext}`

Required R2 environment variables are `R2_ACCOUNT_ID` or `R2_ENDPOINT`,
`R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and optional
`R2_REGION` and `R2_PUBLIC_ASSET_DOMAIN`. Credentials must not be exposed
through API responses or browser environment variables.

Unconfigured storage returns a service-unavailable response rather than
connecting to a real account. Public CDN delivery is only returned for
approved media when `R2_PUBLIC_ASSET_DOMAIN` is configured; otherwise API
metadata does not advertise a public URL.

Enforce:

- no more than one primary image per product/listing
- unique `(productId, position)` and valid positive position
- store-owner/manager authorization for listing uploads
- staff permission for canonical or brand/category uploads
- audit create, replace, reorder, delete, and moderation actions

Replacing an image should create a new asset reference, not overwrite a key
silently unless a draft-only rollback policy allows it. Deleting an asset
should remove the database association, schedule object cleanup, and retain
audit evidence. Published-image deletion needs moderator authority and should
be replaced or temporarily hidden.

Sensitive vendor evidence is outside this public product-media model and
requires protected storage/ACL and retention decisions.

## 11. Moderation architecture

Separate catalogue moderation from listing availability.

Recommended catalogue moderation states:

- `DRAFT`
- `SUBMITTED`
- `APPROVED`
- `REJECTED`
- `SUSPENDED`
- `ARCHIVED`

Recommended listing moderation states:

- `DRAFT`
- `SUBMITTED`
- `APPROVED`
- `REJECTED`
- `SUSPENDED`
- `ARCHIVED`

Publication is represented by separate booleans/timestamps or a derived
state:

- catalogue/listing approved
- store active and vendor approved
- at least one purchasable listing variant
- inventory may have availability policy
- media/moderation policy satisfied

Do not infer publication solely from `DRAFT` or `APPROVED`. Admin suspension
must supersede vendor publication controls. A vendor should only be able to
submit, edit drafts, archive its own listing, and manage active listing state
where the approved policy allows; it cannot approve or publish itself.

Moderation history should contain actor, from/to state, reason code, note,
and timestamp. Attach reviewed evidence as needed. All staff decisions use
existing staff permissions and existing append-only `AuditLog`.

Final self-service versus staff-only catalogue creation, rejection/revision
evidence, appeal process, and archive retention remain business decisions.

## 12. Authorization

Every catalogue mutation uses backend authorization:

- public reads require approved/searchable records
- category/brand/attribute canonical writes require staff catalogue
  permissions
- product submission and listing writes require approved vendor profile plus
  active store access
- store OWNER and MANAGER have write scope; MEMBER role permissions must be
  explicitly defined and may be read-only in MVP
- listing and inventory queries always filter by `vendorId/storeId`; never
  rely only on a route parameter
- inventory changes require store write authorization and vendor approved state
- staff moderation uses permission guard plus resource lookup
- staff suspension cannot be overridden by vendor status endpoints

The `CATALOGUE_MANAGE` system permission is provisioned by
`apps/api/prisma/migrations/20261128200000_catalogue_permission_provisioning`.
That migration grants it to the `ADMIN` staff role through `RolePermission`.
This follows the existing role definitions in the M2 provisioning migration:
`ADMIN` is described as “Platform administration,” while `OPERATIONS` is
described as “Operational vendor review.” Accordingly, `OPERATIONS` retains
only its existing vendor-review grants, and `CUSTOMER_SUPPORT` receives no
catalogue grant. `SUPER_ADMIN` continues to access protected catalogue
endpoints through the server-side `PermissionGuard` bypass rather than an
additional role-permission row. The migration must be applied through the
normal approved database deployment process; it is not applied by this
documentation or by the permission tests.

The existing `VendorProfile.userId` and `Store.ownerUserId`/membership paths
remain the launch authority. Registered-business `BusinessMembership` alone
does not grant store/listing access; an explicit store membership or approved
store ownership is still required.

## 12A. Canonical product and variant APIs

Phase 2.4 exposes staff-only canonical product and variant administration
under `/api/v1/admin/catalogue`. The API uses `CATALOGUE_MANAGE`; the existing
`SUPER_ADMIN` server-side bypass remains unchanged. Canonical product status
is independent of vendor listing and inventory state.

Canonical products support normalized category attributes stored through
`CatalogProductAttributeValue` and `CatalogProductMultiOption`. Attribute
values are validated against category associations, attribute data type,
active attribute status, select options, and required category attributes.
Changing category does not silently discard values: existing values must remain
valid for the new category unless replacement attributes are supplied.

Canonical variants use `CatalogProductVariant`,
`CatalogProductVariantOption`, and the category variation rules. Option
selections must belong to active variations/options configured for the
product category. Required category variations are enforced, duplicate
combinations are rejected, and each variant has a product-scoped deterministic
option signature. A variant referenced by a vendor listing is soft-deactivated
instead of deleted.

Product lifecycle fields remain the existing
`CatalogModerationStatus` and `EntityStatus` publication state. No approval
workflow or automatic vendor-listing publication was introduced by this phase.

## 13. Audit

Reuse `AuditLog`; catalogue and inventory events must extend the existing
target-type/resource allowlist carefully:

- category create/update/archive
- brand create/update/archive
- attribute definition/option change
- catalogue product submit/approve/reject/suspend/archive
- listing submit/approve/reject/suspend/archive
- listing create/update/publish/unpublish
- listing variant/SKU/price change
- inventory location create/update
- inventory adjustment
- inventory reservation/release in checkout phase
- image upload/reorder/delete/moderate

Audit metadata must remain secret-free and minimized. Include resource IDs,
store/vendor IDs, reason codes, source type, request ID, and movement
idempotency key where useful, but never passwords, document contents,
provider secrets, or customer personal data.

Inventory movements are the stock domain history. `AuditLog` is the
actor/decision history. Do not merge both: movements describe quantity
changes and audit describes who/why and moderation decisions.

## 14. Proposed Prisma models

The following names are a recommended design. Exact fields/enums remain
subject to implementation review.

```prisma
model Category {
  id          String   @id @default(uuid()) @db.Uuid
  parentId    String?  @map("parent_id") @db.Uuid
  name        String   @db.VarChar(255)
  slug        String   @unique
  description String?  @db.Text
  imageKey    String?  @map("image_key")
  isVisible   Boolean  @default(true)
  position    Int      @default(0)
  depth       Int      @default(0)
  status      String
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  parent      Category?  @relation("CategoryHierarchy", fields: [parentId], references: [id])
  children    Category[] @relation("CategoryHierarchy")
  products    CatalogProduct[]
  attributes  CategoryAttribute[]

  @@index([parentId, position])
  @@index([status, isVisible])
}

model Brand {
  id          String   @id @default(uuid()) @db.Uuid
  name        String   @db.VarChar(255)
  slug        String   @unique
  description String?  @db.Text
  logoKey     String?
  status      String
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  products    CatalogProduct[]
}

model AttributeDefinition {
  id          String   @id @default(uuid()) @db.Uuid
  code        String   @unique
  name        String
  dataType    String
  unitCode    String?
  status      String
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  categories  CategoryAttribute[]
  options     AttributeOption[]
  values      CatalogProductAttributeValue[]
}

model AttributeOption {
  id            String @id @default(uuid()) @db.Uuid
  attributeId   String @db.Uuid
  code          String
  name          String
  position      Int    @default(0)
  attribute     AttributeDefinition @relation(fields: [attributeId], references: [id])

  @@unique([attributeId, code])
  @@index([attributeId, position])
}

model CategoryAttribute {
  categoryId    String @db.Uuid
  attributeId   String @db.Uuid
  isRequired    Boolean @default(false)
  isSearchable  Boolean @default(true)
  isVariantEligible Boolean @default(false)
  position      Int @default(0)
  category      Category @relation(fields: [categoryId], references: [id])
  attribute     AttributeDefinition @relation(fields: [attributeId], references: [id])

  @@id([categoryId, attributeId])
}

model CatalogProduct {
  id               String  @id @default(uuid()) @db.Uuid
  categoryId       String  @db.Uuid
  brandId          String? @db.Uuid
  name             String
  slug             String  @unique
  shortDescription String?
  description      String? @db.Text
  gtin             String?
  mpn              String?
  moderationStatus String
  visibilityStatus String
  searchable       Boolean @default(false)
  publishedAt      DateTime?
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt
  archivedAt       DateTime?

  category  Category @relation(fields: [categoryId], references: [id])
  brand     Brand? @relation(fields: [brandId], references: [id])
  variants  CatalogProductVariant[]
  images    CatalogProductImage[]
  values    CatalogProductAttributeValue[]
  listings  ProductListing[]

  @@index([categoryId, visibilityStatus, publishedAt])
  @@index([brandId, visibilityStatus])
  @@index([moderationStatus, updatedAt])
}

model CatalogProductVariant {
  id               String @id @default(uuid()) @db.Uuid
  catalogProductId String @db.Uuid
  optionSignature  String
  status           String
  catalogProduct   CatalogProduct @relation(fields: [catalogProductId], references: [id])
  optionValues     CatalogProductVariantOption[]
  listingVariants  ListingVariant[]

  @@unique([catalogProductId, optionSignature])
}

model CatalogProductVariantOption {
  variantId             String @db.Uuid
  variationDefinitionId String @db.Uuid
  variationOptionId     String @db.Uuid
  variant               CatalogProductVariant @relation(fields: [variantId], references: [id])

  @@id([variantId, variationDefinitionId])
  @@index([variationOptionId])
}

model CatalogProductAttributeValue {
  catalogProductId String @db.Uuid
  attributeId      String @db.Uuid
  textValue        String?
  numberValue      Decimal?
  booleanValue     Boolean?
  singleOptionId   String?
  catalogProduct   CatalogProduct @relation(fields: [catalogProductId], references: [id])
  attribute        AttributeDefinition @relation(fields: [attributeId], references: [id])

  @@id([catalogProductId, attributeId])
}

model ProductListing {
  id               String @id @default(uuid()) @db.Uuid
  catalogProductId String @db.Uuid
  vendorId         String @db.Uuid
  storeId          String @db.Uuid
  titleOverride    String?
  descriptionOverride String? @db.Text
  moderationStatus String
  visibilityStatus String
  publishedAt      DateTime?
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt
  archivedAt       DateTime?
  listingVariants  ListingVariant[]

  @@unique([storeId, catalogProductId])
  @@index([vendorId, moderationStatus])
  @@index([storeId, visibilityStatus])
}

model ListingVariant {
  id               String @id @default(uuid()) @db.Uuid
  listingId        String @db.Uuid
  catalogVariantId String? @db.Uuid
  vendorSku        String
  currency         String @db.Char(3)
  basePriceKobo    BigInt
  salePriceKobo    BigInt?
  status           String
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt
  listing          ProductListing @relation(fields: [listingId], references: [id])
  catalogVariant   CatalogProductVariant? @relation(fields: [catalogVariantId], references: [id])
  balances         InventoryBalance[]

  @@unique([listingId, catalogVariantId])
  @@index([listingId, status])
  @@index([status, salePriceKobo])
}

model InventoryLocation {
  id        String @id @default(uuid()) @db.Uuid
  storeId   String @db.Uuid
  name      String
  status    String
  isPrimary Boolean @default(false)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  balances  InventoryBalance[]
  movements InventoryMovement[]
}

model InventoryBalance {
  id                  String @id @default(uuid()) @db.Uuid
  inventoryLocationId String @db.Uuid
  listingVariantId    String @db.Uuid
  onHandQuantity      Int
  reservedQuantity    Int @default(0)
  lowStockThreshold   Int @default(0)
  updatedAt           DateTime @updatedAt
  location            InventoryLocation @relation(fields: [inventoryLocationId], references: [id])
  listingVariant      ListingVariant @relation(fields: [listingVariantId], references: [id])

  @@unique([inventoryLocationId, listingVariantId])
  @@index([listingVariantId])
}

model InventoryMovement {
  id                  String @id @default(uuid()) @db.Uuid
  inventoryLocationId String @db.Uuid
  listingVariantId    String @db.Uuid
  quantityDelta       Int
  onHandBefore        Int?
  onHandAfter         Int?
  reason              String
  sourceType          String?
  sourceId            String? @db.Uuid
  idempotencyKey      String? @unique
  actorUserId         String? @db.Uuid
  requestId           String?
  createdAt           DateTime @default(now())
  location            InventoryLocation @relation(fields: [inventoryLocationId], references: [id])
}

model CatalogProductImage {
  id               String @id @default(uuid()) @db.Uuid
  catalogProductId String @db.Uuid
  objectKey        String
  contentType      String
  sizeBytes        Int
  width            Int?
  height           Int?
  altText          String?
  position         Int
  isPrimary        Boolean @default(false)
  moderationStatus String
  uploadedByUserId String @db.Uuid
  createdAt        DateTime @default(now())
  catalogProduct   CatalogProduct @relation(fields: [catalogProductId], references: [id])

  @@unique([catalogProductId, position])
  @@index([catalogProductId, isPrimary])
}
```

Additional exact constraint requirements:

- `onHandQuantity >= 0`
- `reservedQuantity >= 0`
- `reservedQuantity <= onHandQuantity`
- `basePriceKobo >= 0`
- `salePriceKobo >= 0`
- `salePriceKobo <= basePriceKobo`
- each variant has a nonempty option signature
- listing SKU uniqueness is store-scoped
- one primary inventory location per store
- one primary catalogue image
- multi-select values use a join table to normalized option IDs

Enums should be Prisma enums for a small stable lifecycle. Attribute type,
moderation status, and visibility status may use enums. Do not introduce a
generic string-status field if a PostgreSQL enum can express the approved
states safely.

## 15. Relationship diagram

```mermaid
erDiagram
    CATEGORY ||--o{ CATEGORY : parent_of
    CATEGORY ||--o{ CATEGORY_ATTRIBUTE : defines
    ATTRIBUTE_DEFINITION ||--o{ CATEGORY_ATTRIBUTE : used_by
    ATTRIBUTE_DEFINITION ||--o{ ATTRIBUTE_OPTION : has
    CATEGORY ||--o{ CATALOG_PRODUCT : classifies
    BRAND o|--o{ CATALOG_PRODUCT : brands
    CATALOG_PRODUCT ||--o{ CATALOG_PRODUCT_VARIANT : has
    CATALOG_PRODUCT ||--o{ CATALOG_PRODUCT_ATTRIBUTE_VALUE : describes
    ATTRIBUTE_DEFINITION ||--o{ CATALOG_PRODUCT_ATTRIBUTE_VALUE : types
    CATALOG_PRODUCT_VARIANT ||--o{ CATALOG_PRODUCT_VARIANT_OPTION : consists_of
    CATALOG_PRODUCT ||--o{ CATALOG_PRODUCT_IMAGE : displays
    CATALOG_PRODUCT ||--o{ PRODUCT_LISTING : offered_as
    VENDOR_PROFILE ||--o{ PRODUCT_LISTING : owns
    STORE ||--o{ PRODUCT_LISTING : sells
    PRODUCT_LISTING ||--o{ LISTING_VARIANT : has
    CATALOG_PRODUCT_VARIANT o|--o{ LISTING_VARIANT : concretizes
    STORE ||--o{ INVENTORY_LOCATION : owns
    INVENTORY_LOCATION ||--o{ INVENTORY_BALANCE : holds
    LISTING_VARIANT ||--o{ INVENTORY_BALANCE : stocked_as
    INVENTORY_LOCATION ||--o{ INVENTORY_MOVEMENT : records
    LISTING_VARIANT ||--o{ INVENTORY_MOVEMENT : changes
```

## 16. API endpoint outline

All paths use `/api/v1`.

Public:

- `GET /marketplace/home`
- `GET /catalogue/categories`
- `GET /catalogue/categories/{slug}`
- `GET /catalogue/categories/{slug}/products`
- `GET /catalogue/categories/{slug}/attributes`
- `GET /catalogue/brands`
- `GET /catalogue/brands/{slug}`
- `GET /catalogue/brands/{slug}/products`
- `GET /catalogue/products`
- `GET /catalogue/search?q=...`
- `GET /catalogue/products/{slug}`

Vendor:

- `GET|POST /vendors/stores/{storeId}/listings`
- `GET|PATCH|POST /vendors/stores/{storeId}/listings/{listingId}`
- `POST /.../listings/{listingId}/submit`
- `POST /.../listings/{listingId}/unpublish`
- `GET|POST|PATCH|DELETE /.../listings/{listingId}/variants`
- `GET|POST|PATCH|DELETE /.../listings/{listingId}/images`
- `GET|POST /.../inventory-locations`
- `GET|PATCH /.../inventory-locations/{locationId}/balances`
- `POST /.../inventory-locations/{locationId}/adjustments`
- `GET /.../inventory-locations/{locationId}/movements`

Staff catalogue administration:

- `GET|POST|PATCH /admin/categories`
- `GET|POST|PATCH|ARCHIVE /admin/categories/{categoryId}/attributes`
- `GET|POST|PATCH|ARCHIVE /admin/brands`
- `GET|POST|PATCH /admin/attribute-definitions`
- `GET|POST|PATCH /admin/catalogue/products`
- `POST /admin/catalogue/products/{productId}/{approve|reject|suspend|archive}`
- `POST /admin/catalogue/listings/{listingId}/{approve|reject|suspend|archive}`
- `GET|PATCH|DELETE /admin/catalogue/media/{mediaId}`

Admin/staff endpoints require explicit permissions. Vendor endpoints require
approved vendor and store ownership/membership checks. Public endpoints must
exclude unpublished, suspended, rejected, and out-of-policy records.

### Phase 2.9 public discovery contract

The public catalogue uses bounded page/limit pagination (`page` 1-10,000,
`limit` 1-100) and stable `{ items, page, limit, total }` product-list
responses. `/marketplace/home` returns `{ categories, products }`, where
`products` uses that same paginated response. Product filters are category
slug (active visible descendants
included by default), brand slug, minimum/maximum integer NGN kobo, stock
availability, and up to ten repeated `attribute=code=value` filters for
active, searchable category attributes. Supported sorts are `newest`,
`oldest`, `name_asc`, `name_desc`, `price_asc`, and `price_desc`; price sort
uses the lowest eligible base offer price and places products without offers
last. Search accepts `q` and performs case-insensitive substring matching
against product name and descriptions. It does not search SKUs, use relevance
ranking, or use an external search system; large catalogues may require a
dedicated PostgreSQL full-text index after measurement.

Public product cards include title/slug, category and brand, public primary
image URL, active variant count, base-offer price range (decimal kobo strings),
and boolean stock/purchasable status. Details include approved canonical
media, public category attributes (including their searchable flag), active
canonical variants/options (up to 100), and up to 200 eligible listing-variant
offers; `variantsTruncated` and `offersTruncated` indicate bounded results.
Offer details include listing title,
store name/slug/description, approved listing image, variant selection,
`basePriceKobo` as a decimal string, currency `NGN`, and boolean availability.
Vendor SKUs and exact inventory quantities are not returned. Products without
eligible offers have null price and `purchasable: false`; out-of-stock offers
may be visible as unavailable. The legacy `salePriceKobo` field is not used
until an approved promotional-pricing policy exists. No rating, review count,
discount, or comparative price is returned.

Offer eligibility requires an approved, published, searchable canonical
product with an active visible category; an approved and active/published
listing; an approved vendor and active store owned by that vendor; an active
listing variant; an active mapped canonical variant when present; and
positive available stock in active locations belonging to the store.
Availability is calculated as on-hand minus reserved across those locations,
but only its boolean value is public. Rejected, suspended, archived, inactive,
unpublished, or mismatched vendor/store offers are excluded.

Only approved image media is returned. The API converts object keys to URLs
using the configured `R2_PUBLIC_ASSET_DOMAIN`; without that configuration the
URL is null. It does not expose object keys, upload credentials, media
moderation data, internal listing/vendor records, or inventory history.
Categories and brands are limited to active public records. The API adds no
schema or migration; customer storefront UI, reviews/ratings, promotions,
reservation, and search relevance remain future work.

## 17. Frontend workflow outline

Vendor console:

1. select an approved store;
2. search or select an approved catalog product;
3. create a listing draft;
4. add listing title/description override and content;
5. select a canonical variant or mark no-variant;
6. enter vendor SKU, currency, base price, and optional sale price;
7. enter stock for a primary or selected location;
8. upload/add approved product images;
9. submit for moderation;
10. view approval/rejection/suspension state and audit/resolution history.

Staff console:

- category/brand/attribute administration;
- category product and attribute review;
- variant combination review;
- catalogue/listing moderation queue;
- media moderation;
- inventory exceptions and stock movement read-only investigation.

Public marketplace:

- category navigation;
- brand and category filters;
- typed category-aware attribute filters;
- variant selection;
- offer selection across vendors;
- product detail and store-specific offer detail.

The web app must call the API and never calculate ownership, price, stock,
moderation, or availability locally. TanStack Query/cache keys must include
category, listing, variant, and store identifiers as appropriate.

## 18. Implementation subphases

### 2.1A Taxonomy and brands

- category and category closure/adjacency design
- category visibility/ordering/images
- brand models and staff admin API
- attribute definitions/options/category assignments

### 2.1B Canonical catalogue

- catalogue product model and slugs
- typed attributes
- canonical identification fields
- catalogue moderation lifecycle

### 2.1C Listings

- product listing model
- vendor/store ownership scoping
- variant and non-variant sellable row
- vendor SKU and price

### 2.1D Media and inventory

- R2 upload contract design; no media implementation in this subphase
- product image/association metadata
- inventory locations/balance/movement
- atomic adjustment and authorization tests

### 2.2 Variants and media

- category variation rules and canonical variants
- listing variant pricing/SKU
- R2 product upload UI/API
- media moderation and replacement policy

### 2.3 Inventory operations

- only after prices/status/variants are validated
- movement UI and reconciliation
- future checkout reservation

## 19. Testing strategy

Add focused tests when implementation begins:

- category parent/child, slug uniqueness, cycle denial, visibility and ordering;
- attribute value validation across text, numeric, boolean, select, and
  multi-select types;
- unit and category inheritance rules;
- brand optionality and archive behavior;
- product slug uniqueness and moderation transitions;
- canonical variant signature uniqueness and category variation rules;
- listing store/vendor ownership and cross-store access denial;
- listing and variant SKU uniqueness and normalized SKU behavior;
- price/sale-price constraints;
- inventory balance invariants and movement completeness;
- concurrent stock adjustments and idempotent movement retries;
- media MIME/size/key/position/primary constraints;
- staff permission and audit records;
- public discovery excludes draft/rejected/suspended/archived listings.

Use an isolated PostgreSQL test database for migration and concurrency tests.
No Neon/database access is required for this documentation subphase.

## 20A. Shopping cart identity

A cart line is keyed by `ListingVariant`, not by canonical `CatalogProduct`.
The listing variant identity preserves the selected vendor offer/store and
mapped canonical variant. It may be shared by no more than one line in a
cart. Re-adding it increments quantity.

Guest carts remain browser-local and contain only listing-variant IDs and
quantities. Authenticated carts use `Cart` and `CartItem` Prisma models owned
by a `User`. Prices are never trusted from the browser: add, update, retrieve,
guest validation, and sign-in merge operations derive the sale/base NGN kobo
price from the current listing variant. Subtotals sum available line totals
using `BIGINT` arithmetic and serialize as decimal strings.

Availability is revalidated against active inventory locations and active
listing/store/vendor/catalogue/variant lifecycle states. Cart operations do
not reserve or consume stock. Price changes are represented as warnings rather
than silently accepted. Checkout is responsible for definitive stock and
reservation behavior.

## 20. Unresolved business decisions

- Whether approved vendors may create canonical catalogue products or whether
  canonical product creation is staff-only.
- The canonical product status/moderation workflow and appeal/revision rules.
- Whether category slugs must be globally unique or full-path unique.
- Initial launch category set and attribute ownership.
- Whether category attributes can be inherited and how child overrides work.
- Controlled unit registry and unit-conversion policy.
- Brand suggestion/approval workflow and whether brand is required for
  selected categories.
- GTIN, UPC, EAN, ISBN, MPN, and barcode validation requirements.
- Canonical variant SKU or identifier policy.
- Whether vendors may provide listing-specific descriptions and images.
- Whether product/listing variants require approval separately or together.
- Price display includes tax, and whether sale price can equal base price or
  require a discount.
- Inventory location count per store at launch.
- Whether one store must have exactly one primary location.
- Stock oversell tolerance, reservation expiry, and release workflow.
- Maximum movement quantity and allowed manual-adjustment reason codes.
- Media replacement/retention, orphan cleanup, public CDN caching, and
  malware scan policy.
- Final moderation rejection reasons and suspension/archival retention.
- Store role permissions for listing and inventory, beyond owner/manager.
- Vendor SKU global uniqueness versus store-scoped uniqueness.
- Whether listing variant identity is used directly in checkout or an
  additional offer/SKU model is required.

These decisions must not block unrelated implementation work unless the
dependent code requires an answer.

## 21. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Merging canonical product and vendor listing | Keep `CatalogProduct`, `ProductListing`, and `ListingVariant` separate |
| Product schema migration for every attribute | Typed attribute definitions plus category links and option tables |
| JSON attribute inconsistency | Typed values and server/DB validation; JSON only for metadata |
| Category tree cycles or deleted parents | Parent validation, restricted delete, service cycle checks, indexes |
| Duplicate/unstable slugs | Normalize and reserve slug globally; preserve history if redirects are approved |
| Overselling stock | Conditional updates/locks, movement history, reservations in checkout phase |
| Inventory and audit drift | Update balance and movement in the same transaction; reconcile via movement sum |
| Cross-vendor mutation | Scope every query and write to vendor/store plus active membership |
| Unauthorized moderation | Staff permission guards, state-transition validation, audit log |
| Public draft or unapproved content | Separate moderation/publication fields and public query filters |
| R2/database orphan or inconsistency | Store object key first, upload confirmation, scheduled cleanup, audit |
| Excessive variant complexity | Category variation definitions and canonical option signatures; no universal EAV variant schema |
| SKU ambiguity | Store-scoped vendor SKU plus normalized listing variant; separate canonical identifiers |
| Migration churn | Add models in approved subphases only; first implement MVP invariants |

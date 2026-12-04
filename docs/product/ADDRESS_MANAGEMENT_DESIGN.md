# Customer Address Management

## Status and scope

Phase 3.2 adds customer-owned delivery addresses to the NestJS modular
monolith. It does not implement checkout, order creation, delivery pricing,
serviceability, or order snapshots. Addresses are reusable by the future
Flutter client through the versioned REST API.

The customer account page is `/account/addresses`. Address management does
not change the cart and does not require the cart to exist.

## Data model

`UserAddress` belongs to one `User` with `ON DELETE CASCADE`. The model stores:

| Field | Meaning |
|---|---|
| `id`, `userId` | UUID identity and owner relation |
| `recipientName`, `recipientPhone` | Person receiving delivery and contact number |
| `label`, `customLabel` | HOME, WORK, or OTHER and optional user-defined label |
| `state`, `city`, `lga` | Nigerian state, city, and Local Government Area as free text |
| `neighborhood`, `streetAddress` | Optional town/neighbourhood and required street address |
| `buildingDetails`, `landmark` | Optional house/building detail and recognizable landmark |
| `deliveryInstructions` | Optional short delivery guidance |
| `isDefault` | Whether this is the current default for its owner |
| `createdAt`, `updatedAt` | Persistence timestamps |

No exhaustive Nigerian state or LGA dataset is embedded. The system does not
infer coordinates or claim that an address is physically verified or
serviceable.

The Prisma model and migration add the `address_label` enum and
`user_addresses` table, a cascading user foreign key, basic non-empty checks,
and an owner/default/creation index. A PostgreSQL partial unique index on
`user_id WHERE is_default = true` prevents multiple defaults. Prisma schema
does not express this partial unique predicate, so the index is explicitly
created by SQL in the migration and must be retained in future migration
work. The migration is defined but is not executed by this implementation.

## API

All routes are under `/api/v1/` and require the existing access-token and
authenticated-principal guards:

| Method and route | Behavior |
|---|---|
| `GET /addresses` | List the caller's addresses, default first |
| `GET /addresses/:id` | Retrieve one owned address |
| `POST /addresses` | Create an address |
| `PATCH /addresses/:id` | Update supplied address fields |
| `DELETE /addresses/:id` | Delete an address and return its replacement default ID, if any |
| `PATCH /addresses/:id/default` | Set an owned address as default |

The authenticated user ID is the only owner input. Address IDs are validated
as UUIDs. A missing or cross-account address returns the same not-found
response, preventing account-to-address enumeration. The API selects only
public address fields and does not return the owner relation.

## Ownership and audit

Every query and mutation includes the principal's `userId`. The service checks
ownership before update, default change, and deletion; client-supplied owner
IDs are not accepted. The existing access guard requires an active,
email-verified account.

Create, update, delete, and default-set events use the append-only audit
service. Events identify the actor, action, target type, and address UUID;
recipient names, phone numbers, and address details are not placed in audit
metadata. Audit writes are part of the same transaction as address changes.

## Default address lifecycle

- The first address is made default automatically.
- Later addresses are non-default until explicitly selected with the default
  endpoint.
- Setting a default is idempotent and replaces the previous default.
- A default address deletion promotes the oldest remaining address, using
  UUID as a stable tie-breaker.
- Deleting the last address leaves no default.
- Create, set-default, and delete acquire a row lock on the owning user inside
  a transaction. The partial unique index is a database-level backstop against
  multiple defaults.

## Validation

Required fields are recipient name, phone, state, city, LGA, street address,
and label. Text is trimmed and bounded by field-specific lengths. Phone input
accepts Nigerian local `0...` numbers and international E.164-like numbers;
spaces, hyphens, and parentheses are normalized away. Labels are HOME, WORK,
or OTHER. Locality values are not checked against a reference catalogue.

Validation checks syntax and completeness only. Saving does not validate
physical location, delivery serviceability, or a delivery promise.

## Frontend behavior

The responsive customer account page supports list, add, edit, delete, default
selection, loading, empty, error, and success states. Its reusable form
collects structured locality, building, landmark, and delivery instruction
fields. The account dashboard and storefront account navigation link to the
page.

## Future checkout integration

Checkout can list the customer's saved addresses and let the customer select
an address ID. At quote/order creation it must load the owned record, apply
delivery-zone and serviceability policy, and copy the selected values into an
immutable order delivery snapshot. This phase deliberately does not implement
that selection flow, checkout, orders, delivery calculation, logistics, maps,
geocoding, or GPS verification.

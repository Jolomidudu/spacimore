# Vendor Settlement and Payout Architecture

## Scope

Phase 3.8 provides vendor financial accounting, settlement batching and mock
payout orchestration. It does not represent funds held in escrow or a
withdrawable customer/vendor wallet. The existing Paystack integration only
collects customer payments; it is not used for live vendor transfers.

## Financial assumptions

- Currency is NGN and stored in integer kobo using PostgreSQL `BigInt`.
- A successful verified payment proves payment confirmation, not immediate
  vendor payout availability.
- Delivery, refunds, reconciliation discrepancies and payout funding remain
  separate operational concerns.
- Paystack provider fees and taxes are not deducted unless an approved explicit
  policy and provider data exist. Customer delivery fees are not vendor earnings
  in the current checkout implementation, which has a zero delivery fee.

## Commission

The minimum configurable commission policy uses basis points. The MVP migration
creates a provisional 5% default policy. Vendor overrides are stored separately
and order items snapshot the commission basis, basis-point rate and kobo
amount at verified-payment processing. Commission snapshots never change when
policies change later.

## Ledger

`VendorLedgerEntry` is append-only. Sale earnings are credits; marketplace
commission and completed vendor-attributable refunds are debits. Entries include
vendor, store, order, suborder, item, payment, refund and settlement references
where applicable. The unique idempotency key prevents duplicate event posting.
Corrections are new compensating entries, not edits or deletions.

## Settlement eligibility

An entry is eligible only after:

- the payment is successfully reconciled;
- the relevant suborder shipment is delivered;
- the delivered timestamp is at least seven days old;
- no settlement entry already includes the ledger entry;
- no unresolved refund attribution discrepancy or open payment discrepancy
  blocks the relevant suborder.

The MVP uses a seven-day hold as a conservative provisional policy. It may be
changed only through an approved policy update.

## Settlements

Settlements are per store and currency. An admin creates a settlement by
selecting eligible ledger entries transactionally, with an idempotency key.
The settlement stores an immutable amount and entry references. Lifecycle is
`PENDING_REVIEW -> APPROVED -> PROCESSING -> COMPLETED`, with rejection and
cancellation before processing.

## Payout destinations

Payout destinations store masked account numbers and a SHA-256 account
fingerprint, never passwords or full account credentials. Only verified mock
destinations may be used. Live KYC, account-name verification and bank selection
remain unresolved provider integrations.

## Payouts

Payouts use a provider abstraction. The initial provider is mock-only and
generates provider references without initiating live transfers. An approved
settlement is claimed with a conditional `APPROVED -> PROCESSING` database
transition. The same transaction creates its single payout record in
`PROCESSING`, persisting the immutable amount, verified destination reference,
and stable `PAYOUT:<settlement-id>` idempotency key before any provider call.
The database's unique payout-per-settlement and idempotency-key constraints
remain the final duplicate guards. The external request runs only after the
claim transaction commits; concurrent requests return the existing payout
without calling the provider.

The provider receives the persisted idempotency key. Repeated mock-provider
requests with that key return the same reference and outcome, and mismatched
amount/destination details are rejected. A confirmed provider response is
persisted with a conditional payout-state update. Confirmed completion also
transitions the settlement to `COMPLETED`; a definitive rejection records
`FAILED` and its reason. The current model permits only one payout per
settlement, and no retry policy creates another attempt. A failed payout is
therefore retained for review/reconciliation rather than silently retried.

An exception during provider initiation is an ambiguous outcome, not proof of
failure. The payout remains `PROCESSING`, an unresolved outcome is audited,
and the API refuses to initiate it again. Reconciliation looks up the
provider result by the persisted idempotency key even when no provider
reference was saved. A lookup that does not confirm an outcome leaves the
payout processing and unresolved. Provider references are checked against the
persisted payout before reconciliation updates state.

Database concurrency has not been exercised against an isolated PostgreSQL
instance as part of the mocked regression tests. PostgreSQL conditional-update,
transaction, and unique-constraint behavior must still be verified in a
dedicated test database before relying on database-level concurrency evidence.
Any future live provider must offer reliable idempotent initiation and
idempotency-key lookup (or an equivalent authoritative reconciliation API);
otherwise ambiguous submissions must remain blocked for manual provider
investigation. No live transfer is implemented or verified.

Payout rows created by the earlier flow with `PENDING_APPROVAL` are not
re-submitted by the new processing endpoint. Reconciliation can still query
their persisted idempotency key and update an open legacy payout from the
provider's confirmed result; an inconclusive lookup remains blocked in
`PROCESSING`.

## Authorization

Vendors can access only stores they own or for which they hold an active owner/
manager membership. Finance administration requires dedicated
`SETTLEMENT_VIEW`, `SETTLEMENT_MANAGE`, and `PAYOUT_MANAGE` permissions.
Existing refund and reconciliation permissions remain separate.

## Deferred work

Live Paystack Transfers or another payout provider, live bank transfer
credentials, real account-name verification, category/vendor commission policy
APIs, provider webhooks, destination encryption, tax policy and explicit
provider-fee allocation are not implemented.

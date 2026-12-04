# Refunds and Financial Reconciliation

## Scope

Phase 3.7 provides operational refund requests, approval, Paystack provider
initiation, lifecycle history, payment/order reconciliation, discrepancy
resolution and finance reporting. It does not calculate vendor settlements,
payouts, commissions or wallet balances.

## Models

- `Refund` links a refund to a successful `PaymentAttempt`, parent
  `MarketplaceOrder`, and optionally one `VendorSuborder` or `OrderItem`.
- `RefundEvent` is append-only lifecycle/provider history.
- `ReconciliationRun` records source, actor, counts, amount difference and
  completion outcome.
- `PaymentDiscrepancy` records mismatch evidence and optional resolution
  actor, notes and reconciliation run linkage.

Amounts use NGN integer kobo in `BigInt`. Historical payment amounts and
order totals are immutable in the refund workflow.

## Lifecycle

The refund lifecycle is:

`REQUESTED -> UNDER_REVIEW -> APPROVED -> PROCESSING -> COMPLETED`

Terminal alternatives are `FAILED`, `REJECTED`, and `CANCELLED`. Status
transitions are conditional and audited. Cancel is permitted only before
provider processing.

## Authorization

Six permissions separate finance capabilities:

- `FINANCE_VIEW`
- `REFUND_REQUEST`
- `REFUND_REVIEW`
- `REFUND_APPROVE`
- `REFUND_PROCESS`
- `RECONCILIATION_MANAGE`

Administrators receive all permissions. Operations staff receive view,
request and review. `SUPER_ADMIN` retains the server-side global bypass.

No high-value threshold is hardcoded because no approved marketplace policy
exists.

## Provider integration

Refund processing uses the existing `PaystackPaymentProvider` abstraction.
It derives amounts and references only from server-side records. Provider
initiation is separate from completion: pending initiation leaves the refund
in `PROCESSING`; provider processed/failed outcomes become terminal; provider
metadata is minimized. Idempotency keys and provider/internal references
prevent duplicate accounting.

Live credentials and live refunds are not used in tests or implementation
verification.

## Reconciliation

Manual reconciliation compares successful payment attempts with internal
payment order status. Mismatches create open discrepancy records. Resolution
is explicit and requires `RECONCILIATION_MANAGE`; the system never confirms an
order or overwrites financial records solely from a discrepancy.

## Unresolved policies

- Whether refund approval requires two-person separation.
- High-value refund threshold and additional approver policy.
- Refund window and cancellation/return eligibility.
- Provider refund completion webhook contract and retry scheduling.
- Customer/vendor refund visibility scope.
- Refund policy for tax, discounts, delivery fees and partial suborders.
- Ledger posting policy is deferred with settlements.

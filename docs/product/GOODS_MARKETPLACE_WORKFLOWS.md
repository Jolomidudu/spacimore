# Goods Marketplace Workflows

## Customer journey

1. The customer registers through the existing identity flow and verifies
   email.
2. The customer browses the marketplace, category/subcategory pages, search,
   and product detail pages.
3. The customer adds variants and quantities to a signed-in cart. The API
   revalidates availability and store status before adding.
4. The customer maintains or adds a Nigeria-first delivery address.
5. Checkout creates a server-calculated quote for delivery zone, discounts,
   subtotal, delivery, tax if approved, and total.
6. The server revalidates the cart and stock at final checkout, creates one
   parent order and one suborder per store, snapshots commercial terms, and
   creates an idempotent Paystack payment attempt.
7. Paystack authorization/payment events are verified before the order is paid.
8. The parent order becomes paid, while suborders enter vendor acceptance.
9. The customer receives confirmation and tracks the parent order and individual
   suborders.
10. Vendor and logistics events update suborder/delivery status independently.
11. Delivery confirmation records proof and timestamps.
12. The customer may cancel while permitted. Eligible items may be returned or
   refunded. A fulfilled item may become reviewable according to policy.

## Vendor journey

### M2 vendor onboarding and store workflow

1. A verified active account submits an individual or registered-business
   application. One draft/submitted/under-review/action-required application
   is permitted per applicant. Primary submission creates `SUBMITTED`
   directly and records submitted history and audit events.
2. The applicant edits or resubmits an application while it is draft or
   action-required.
3. Administration starts review, requests changes, rejects, or approves.
4. Approval is transactional: the application becomes approved and the vendor
   profile becomes approved; registered businesses also create a `Business`
   and active owner `BusinessMembership`.
5. An approved vendor creates a draft store with a normalized, unique slug.
6. The vendor owner or active store member with authorized access can view the
   store. Only the owner or active manager may modify store settings. Only the
   owner may add or revoke store memberships.
7. The vendor may activate or deactivate a draft/inactive/active store. A
   suspended store or suspended vendor cannot be modified into a usable state
   without administrative reactivation.
8. Administration may suspend or reactivate vendors and suspend/reactivate
   stores. Reactivating a vendor does not automatically reactivate its stores.
9. Every application decision, vendor/store status change, membership change,
   and store mutation records a secret-minimized audit event.

1. An active customer submits an individual or registered-business application.
2. The vendor supplies business, verification, and document metadata.
3. Operations/administration reviews and may request changes or reject/suspend.
4. Approval creates an active vendor profile.
5. The vendor creates and manages stores.
6. Store staff are invited only through store/business-scoped membership.
7. The vendor creates categories/assignments, products, variants, images,
   and warehouse stock.
8. Products enter an approved or moderated status before discovery.
9. A vendor suborder arrives after payment verification.
10. The vendor accepts or rejects according to policy.
11. Approved suborders move to picking, packing, and logistics handoff.
12. Delivery advances independently per suborder.
13. Cancelled, refunded, or disputed suborders produce compensating financial
   records and auditable updates.
14. The vendor views sales, commissions, earnings, settlement eligibility,
   settlement requests, and payout history.

## Operations workflow

1. Operations monitors incoming paid parent orders and suborders.
2. Payment status is checked against verified provider events.
3. Vendor acceptance deadlines, fulfilment delays, failed dispatch, and stock
   exceptions create operational queues.
4. Operations coordinates suborders that belong to the same customer checkout.
5. Cancellation or refund requests are evaluated against policy and evidence.
6. Return and dispute cases are reviewed and escalated.
7. Operations can request a new delivery assignment or correction.
8. Every privileged action records actor, request, target, outcome, reason
   code, and timestamp.

## Logistics workflow

1. A paid eligible suborder creates a delivery record and resolves a zone/fee.
2. Operations or logistics assigns internal personnel or a delivery partner.
3. The assigned party confirms pickup.
4. Dispatch and in-transit events are timestamped.
5. Failed-delivery events capture notes and retry/escalation state.
6. Successful delivery captures receiver/proof metadata and delivered time.
7. Delivery history remains append-only.
8. The suborder may update delivered status, while the parent order derives an
   aggregate state from all suborders.

## Administration workflow

1. Administrators review customers and privileged staff accounts.
2. Vendor applications are underwritten and approved/rejected/suspended.
3. Stores and products are moderated.
4. Categories, commission policy, delivery zones, fees, promotions, and
   settings are controlled through audited admin endpoints.
5. Staff roles and permission mappings are assigned only by authorized staff.
6. Payment events are reconciled against orders and Paystack references.
7. Refunds and returns are checked against item allocations.
8. Disputes and financial exceptions are escalated.
9. Payable entries are derived from posted ledger entries and eligible against
   approved policy.
10. Settlements are requested, approved/rejected, processed, and reconciled.
11. Audit logs and operational reports are reviewed for exceptions.

## Core order lifecycle

The lifecycle families are:

- Parent order: payment pending, paid, processing, partially fulfilled,
  fulfilled, cancelled, partially refunded, refunded
- Vendor suborder: awaiting vendor, accepted, rejected, picking, packed,
  handed off, cancelled, returned, refunded
- Delivery: pending, assigned, picked up, dispatched, in transit, delivered,
  failed, cancelled
- Payment: initiated, pending, captured, failed, cancelled, reversed
- Refund: requested, approved, processing, succeeded, failed, cancelled
- Settlement: requested, pending approval, approved, rejected, processing,
  paid, failed, cancelled

Final enums and allowed transitions require product approval. Database
constraints and transactional services must reject invalid transitions. A
suborder does not have to share the lifecycle state of sibling suborders.

## Cancellation and refunds

- The customer or operations actor requests cancellation only in an allowed
  state.
- Cancellation releases reserved stock and creates explicit audit/ledger
  activity where necessary.
- Refunds require a verified payment and constrained item allocations.
- Refund quantity/amount cannot exceed the refundable remainder.
- Provider refunds and compensating ledger entries are idempotent.
- Cancellation, return, refund, dispute, commission, and settlement decisions
  remain independently auditable.

## Financial settlement eligibility

Vendor earnings are not calculated from mutable balances. At the source of
truth:

1. Verified payment posts the capture journal.
2. Commission is snapshot and a commission journal is posted where eligible.
3. Refunds/reversals post linked compensating entries.
4. Fulfilment/return/hold policy determines when payable entries become
   eligible.
5. Operations/finance requests a settlement from eligible entries.
6. Administration approves or rejects the settlement.
7. Payout processing uses an idempotency key and provider reference.
8. Settlement outcome posts linked journal activity or leaves a retryable
   exception.

Exact commission percentage, refund timing, hold period, payout timeline,
tax treatment, and settlement thresholds remain unresolved decisions.

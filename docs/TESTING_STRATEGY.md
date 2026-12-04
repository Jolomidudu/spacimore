# Testing Strategy

## Existing isolated coverage

The Jest suite covers identity, authentication, vendors, catalogue, inventory,
cart, addresses, checkout DTOs, payments, logistics, refunds and settlements
using mocks or isolated test harnesses. The 2026-11-30 baseline run passed
189 tests; 4 tests were skipped and 2 suites were database-dependent.

## Database-dependent testing

Use a dedicated throwaway PostgreSQL database or container with a separately
owned `DATABASE_URL`. Tests must not use the development database or
production credentials. CI must not connect to live infrastructure.

For focused database integration tests:

1. Apply migrations to the isolated database.
2. Run a seed fixture for accounts, stores and catalogue records.
3. Execute each lifecycle test inside a transaction or with database cleanup.
4. Destroy/reset the test database after the run.

## Required lifecycle additions

- Parent checkout containing offers from two stores.
- Suborder and order-item vendor attribution.
- Reservation allocation and payment amount consistency.
- Independent vendor fulfilment and partial delivery.
- Parent refund attribution and settlement isolation.
- Duplicate Paystack webhook and duplicate payout reconciliation.
- Customer/vendor cross-resource denial.

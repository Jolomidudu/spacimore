# Isolated PostgreSQL test database setup

## Isolation requirements

PostgreSQL integration tests must use an explicitly identified disposable
database. The URL must use a loopback host (`127.0.0.1`, `localhost`, or
`::1`) and a database name ending in `_test`.

Set both safeguards before running a PostgreSQL suite:

```powershell
$env:SPACIMORE_TEST_DATABASE='true'
$env:ISOLATED_POSTGRES_TEST_DATABASE_URL='postgresql://postgres@127.0.0.1:55432/spacimore_phase4_test'
```

`PrismaService` refuses test mode unless the flag is enabled, the URL is
PostgreSQL, the host is loopback, and the database name ends in `_test`.
Development, staging, production, and Neon-style hosts are not accepted.

## Phase 4.0-B1 setup

PostgreSQL 18.6 was initialized as a separate Windows cluster listening only
on `127.0.0.1:55432`. The dedicated database is `spacimore_phase4_test`.

For the isolated database, the Prisma schema was synchronized with
`pnpm exec prisma db push --accept-data-loss` after explicit authorization.
Existing migration deployment was blocked by an unrelated duplicate
permission-ID migration defect; no migration was modified.

## Run and cleanup

```powershell
cd apps/api
$env:SPACIMORE_TEST_DATABASE='true'
$env:ISOLATED_POSTGRES_TEST_DATABASE_URL='postgresql://postgres@127.0.0.1:55432/spacimore_phase4_test'
pnpm test:postgres:checkout
```

The suite does not truncate tables and is intended for a disposable database.
Stop the dedicated cluster after verification:

```powershell
& 'C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe' -D <dedicated-data-dir> stop
```

## Phase 4.0-C setup

The payment lifecycle gate used a second dedicated PostgreSQL 18.6 loopback
cluster on `127.0.0.1:55433`, with database `spacimore_phase4c_test`.

The schema was synchronized only in that disposable database after explicit
authorization. Migration deployment was attempted first and stopped at
`20261129211432_operations_logistics_foundation` because of the existing
duplicate permission-ID seed. No migration or external database was modified.

## Phase 4.0-C1 setup

PostgreSQL 18.6 was initialized in a separate dedicated loopback cluster on
`127.0.0.1:55434`. The database was `spacimore_phase4c1_test`.

The Prisma schema was synchronized only in the disposable database after
explicit authorization. Migration deployment was not used for C1.

Run:

```powershell
$env:SPACIMORE_TEST_DATABASE='true'
$env:ISOLATED_POSTGRES_TEST_DATABASE_URL='postgresql://postgres@127.0.0.1:55434/spacimore_phase4c1_test'
pnpm --dir apps/api test:postgres:c1
```

Stop the cluster after verification with its dedicated data directory.

## Phase 4.0-C2 execution status

The C2 run did not have `SPACIMORE_TEST_DATABASE=true` or
`ISOLATED_POSTGRES_TEST_DATABASE_URL` set. The previously documented loopback
ports were not accepting connections. The API `.env` contains ordinary Neon
database URLs; they were not used or contacted. The checkout PostgreSQL suite
was excluded rather than run against any non-isolated database.

No database was created or provisioned for C2. No migrations, `db push`,
cleanup, or schema changes were performed. PostgreSQL concurrency,
worker-interruption, rollback/retry, webhook/verification races, and
cross-attempt provider transaction uniqueness remain untested in C2.

To run a future database gate, first provision a dedicated disposable local
PostgreSQL database ending in `_test`, independently validate its loopback
host and database name, and ensure the test schema already exists. Do not use
Neon or ordinary development configuration and do not apply migrations or
synchronize schema without explicit authorization. Then set both test
variables and run the focused PostgreSQL suite; stop if provisioning or schema
availability is uncertain.

## Phase 4.0-C3 execution status

C3 used service-level mocks and static/schema checks. No local cluster was
provisioned, no database was contacted or synchronized, and no live Paystack
call or financial transaction was performed. Initialization ambiguity,
discrepancy persistence and provider-contract assumptions remain mock-verified
or unresolved as documented. Cross-attempt transaction-ID uniqueness and
scheduled reconciliation require separate two-connection PostgreSQL testing
and/or approved schema and worker changes.

## Phase 4.0-C4 execution status

C4 did not provision or connect to PostgreSQL. The loopback ports 55432,
55433, 55434 and 55435 were checked and none was accepting connections.
Neon and ordinary development database URLs were not contacted or validated
as test targets. No database was created, migrated, synchronized, cleaned or
modified.

The C4 database gate remains blocked until all of the following are available:

- an explicitly disposable PostgreSQL database whose name ends in `_test`;
- independent loopback URL validation;
- `SPACIMORE_TEST_DATABASE=true`;
- `ISOLATED_POSTGRES_TEST_DATABASE_URL` set to that database;
- a pre-existing or explicitly authorized test schema;
- separate Prisma connections for concurrent tests;
- explicit authorization before migrations or `db push`.

Required C4 PostgreSQL evidence is two-connection uniqueness and rollback,
duplicate/null transaction-ID behavior, discrepancy rollback and dedupe,
different discrepancy-reason traceability, worker interruption recovery and
the already-approved late/competing-success outcomes.

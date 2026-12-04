# Database Migration Runbook

## Safety gate

No migration has been executed for this phase. Do not connect to or mutate a
live or production database.

## Before migration

1. Confirm migration history and ordering in `apps/api/prisma/migrations`.
2. Validate the Prisma schema.
3. Review generated SQL for destructive operations, locks and table rewrites.
4. Confirm a verified backup and restore procedure.
5. Use a dedicated development/test database for rehearsal.
6. Obtain explicit approval for any schema change or potentially destructive migration.

## Deployment sequence

1. Put the application in an approved maintenance or staged state.
2. Back up the target database.
3. Deploy migrations one approved migration set at a time.
4. Verify migration status and expected constraints/indexes.
5. Deploy compatible application code.
6. Run read-only post-migration smoke checks.

## Recovery

- Record migration name, timestamp, operator and database identifier.
- Use forward migrations unless a tested rollback script exists.
- Restore from backup when migration history cannot be safely reversed.
- Reconcile payment, refund, ledger and settlement data before resuming
  financial operations after restoration.

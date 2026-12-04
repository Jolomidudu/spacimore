Static verification report
The migration at migration.sql defines all 12 requested tables, the foreign keys and indexes listed below, seven custom check constraints, the deferred composite same-session token FK, and two audit triggers covering UPDATE, DELETE, and TRUNCATE.

I did not connect to Neon or execute these queries, so I cannot independently confirm the deployed database state. The SQL below is read-only and designed for Neon SQL Editor. Run each query against the confirmed development database, then share the results for review.

1. Expected tables
Expected: all 12 rows report exists = true; expected_table_count is 12. Extra tables are shown for context and may be unrelated to this migration.


WITH expected(table_name) AS (
    VALUES
        ('users'),
        ('password_credentials'),
        ('verification_challenges'),
        ('auth_sessions'),
        ('refresh_tokens'),
        ('roles'),
        ('permissions'),
        ('role_permissions'),
        ('user_roles'),
        ('businesses'),
        ('business_memberships'),
        ('audit_logs')
)
SELECT
    e.table_name,
    to_regclass(format('public.%I', e.table_name)) IS NOT NULL AS exists,
    (SELECT count(*) FROM expected) AS expected_table_count
FROM expected e
ORDER BY e.table_name;


2. Primary keys
Expected: 12 rows; every row reports exists = true. role_permissions has a composite primary key (role_id, permission_id).

WITH expected(table_name, constraint_name) AS (
    VALUES
        ('users', 'users_pkey'),
        ('password_credentials', 'password_credentials_pkey'),
        ('verification_challenges', 'verification_challenges_pkey'),
        ('auth_sessions', 'auth_sessions_pkey'),
        ('refresh_tokens', 'refresh_tokens_pkey'),
        ('roles', 'roles_pkey'),
        ('permissions', 'permissions_pkey'),
        ('role_permissions', 'role_permissions_pkey'),
        ('user_roles', 'user_roles_pkey'),
        ('businesses', 'businesses_pkey'),
        ('business_memberships', 'business_memberships_pkey'),
        ('audit_logs', 'audit_logs_pkey')
)
SELECT
    e.table_name,
    e.constraint_name,
    c.conname IS NOT NULL AS exists,
    CASE WHEN c.oid IS NOT NULL THEN pg_get_constraintdef(c.oid) END AS definition
FROM expected e
LEFT JOIN pg_constraint c
    ON c.conrelid = to_regclass(format('public.%I', e.table_name))
   AND c.conname = e.constraint_name
   AND c.contype = 'p'
ORDER BY e.table_name;


3. Foreign keys and deferred token lineage
Expected: all 17 listed FKs exist, are validated, and use the expected RESTRICT or SET NULL actions. Only refresh_tokens_replaced_by_token_id_session_id_fkey should show is_deferrable = true and is_initially_deferred = true; its definition should reference both id and session_id.

WITH expected(table_name, constraint_name, should_be_deferrable, should_be_initially_deferred) AS (
    VALUES
        ('password_credentials', 'password_credentials_user_id_fkey', false, false),
        ('verification_challenges', 'verification_challenges_user_id_fkey', false, false),
        ('auth_sessions', 'auth_sessions_user_id_fkey', false, false),
        ('refresh_tokens', 'refresh_tokens_session_id_fkey', false, false),
        ('refresh_tokens', 'refresh_tokens_replaced_by_token_id_session_id_fkey', true, true),
        ('role_permissions', 'role_permissions_role_id_fkey', false, false),
        ('role_permissions', 'role_permissions_permission_id_fkey', false, false),
        ('user_roles', 'user_roles_user_id_fkey', false, false),
        ('user_roles', 'user_roles_role_id_fkey', false, false),
        ('user_roles', 'user_roles_assigned_by_user_id_fkey', false, false),
        ('user_roles', 'user_roles_revoked_by_user_id_fkey', false, false),
        ('businesses', 'businesses_created_by_user_id_fkey', false, false),
        ('business_memberships', 'business_memberships_business_id_fkey', false, false),
        ('business_memberships', 'business_memberships_user_id_fkey', false, false),
        ('business_memberships', 'business_memberships_invited_by_user_id_fkey', false, false),
        ('business_memberships', 'business_memberships_revoked_by_user_id_fkey', false, false),
        ('audit_logs', 'audit_logs_actor_user_id_fkey', false, false)
)
SELECT
    e.table_name,
    e.constraint_name,
    c.conname IS NOT NULL AS exists,
    COALESCE(c.convalidated, false) AS is_validated,
    COALESCE(c.condeferrable, false) AS is_deferrable,
    COALESCE(c.condeferred, false) AS is_initially_deferred,
    e.should_be_deferrable,
    e.should_be_initially_deferred,
    CASE WHEN c.oid IS NOT NULL THEN pg_get_constraintdef(c.oid) END AS definition
FROM expected e
LEFT JOIN pg_constraint c
    ON c.conrelid = to_regclass(format('public.%I', e.table_name))
   AND c.conname = e.constraint_name
   AND c.contype = 'f'
ORDER BY e.table_name, e.constraint_name;

4. Unique and regular indexes
Expected: every listed index exists, is valid and ready, and its uniqueness matches expected_unique. Partial indexes should have a non-null predicate; the normalized email index should show lower(email). For the successor/session composite indexes, inspect definition to confirm both columns are present. identical_definition_count should normally be 1; a higher count indicates a duplicate index definition on the same table.

WITH expected(table_name, index_name, expected_unique, expected_partial) AS (
    VALUES
        ('users', 'users_email_key', true, false),
        ('users', 'users_email_normalized_key', true, false),
        ('verification_challenges', 'verification_challenges_token_hash_key', true, false),
        ('verification_challenges', 'verification_challenges_user_purpose_created_at_idx', false, false),
        ('verification_challenges', 'verification_challenges_expires_consumed_at_idx', false, false),
        ('auth_sessions', 'auth_sessions_user_revoked_expires_at_idx', false, false),
        ('refresh_tokens', 'refresh_tokens_token_hash_key', true, false),
        ('refresh_tokens', 'refresh_tokens_replaced_by_token_id_key', true, false),
        ('refresh_tokens', 'refresh_tokens_id_session_id_key', true, false),
        ('refresh_tokens', 'refresh_tokens_replaced_by_session_id_key', true, false),
        ('refresh_tokens', 'refresh_tokens_session_issued_at_idx', false, false),
        ('refresh_tokens', 'refresh_tokens_session_consumed_revoked_idx', false, false),
        ('refresh_tokens', 'refresh_tokens_active_session_key', true, true),
        ('roles', 'roles_code_key', true, false),
        ('permissions', 'permissions_code_key', true, false),
        ('role_permissions', 'role_permissions_permission_id_idx', false, false),
        ('user_roles', 'user_roles_user_assigned_at_idx', false, false),
        ('user_roles', 'user_roles_role_revoked_at_idx', false, false),
        ('user_roles', 'user_roles_active_user_role_key', true, true),
        ('businesses', 'businesses_created_by_created_at_idx', false, false),
        ('business_memberships', 'business_memberships_user_status_created_at_idx', false, false),
        ('business_memberships', 'business_memberships_business_status_created_at_idx', false, false),
        ('business_memberships', 'business_memberships_current_business_user_key', true, true),
        ('audit_logs', 'audit_logs_target_occurred_at_idx', false, false),
        ('audit_logs', 'audit_logs_actor_occurred_at_idx', false, false),
        ('audit_logs', 'audit_logs_request_id_idx', false, false)
)
SELECT
    e.table_name,
    e.index_name,
    i.indexrelid IS NOT NULL AS exists,
    COALESCE(i.indisunique, false) AS is_unique,
    e.expected_unique,
    COALESCE(i.indisvalid, false) AS is_valid,
    COALESCE(i.indisready, false) AS is_ready,
    COALESCE(i.indpred IS NOT NULL, false) AS is_partial,
    e.expected_partial,
    CASE WHEN i.indexrelid IS NOT NULL
         THEN pg_get_expr(i.indpred, i.indrelid)
    END AS predicate,
    CASE WHEN i.indexrelid IS NOT NULL
         THEN pg_get_indexdef(i.indexrelid)
    END AS definition,
    CASE WHEN i.indexrelid IS NOT NULL THEN (
        SELECT count(*)
        FROM pg_index i2
        WHERE i2.indrelid = i.indrelid
          AND pg_get_indexdef(i2.indexrelid) = pg_get_indexdef(i.indexrelid)
    ) END AS identical_definition_count
FROM expected e
LEFT JOIN pg_class idx
    ON idx.relname = e.index_name
LEFT JOIN pg_namespace idx_ns
    ON idx_ns.oid = idx.relnamespace
   AND idx_ns.nspname = 'public'
LEFT JOIN pg_index i
    ON i.indexrelid = idx.oid
   AND i.indrelid = to_regclass(format('public.%I', e.table_name))
ORDER BY e.table_name, e.index_name;

5. Custom check constraints
Expected: all seven rows report exists = true and is_validated = true. Definitions should match the named invariant.

WITH expected(table_name, constraint_name) AS (
    VALUES
        ('verification_challenges', 'verification_challenges_attempt_count_nonnegative_check'),
        ('verification_challenges', 'verification_challenges_expiry_after_creation_check'),
        ('auth_sessions', 'auth_sessions_expiry_after_creation_check'),
        ('refresh_tokens', 'refresh_tokens_expiry_after_issue_check'),
        ('refresh_tokens', 'refresh_tokens_consumption_has_successor_check'),
        ('business_memberships', 'business_memberships_revocation_state_check'),
        ('audit_logs', 'audit_logs_actor_type_user_id_check')
)
SELECT
    e.table_name,
    e.constraint_name,
    c.conname IS NOT NULL AS exists,
    COALESCE(c.convalidated, false) AS is_validated,
    CASE WHEN c.oid IS NOT NULL THEN pg_get_constraintdef(c.oid) END AS definition
FROM expected e
LEFT JOIN pg_constraint c
    ON c.conrelid = to_regclass(format('public.%I', e.table_name))
   AND c.conname = e.constraint_name
   AND c.contype = 'c'
ORDER BY e.table_name, e.constraint_name;

6. Audit append-only triggers
The migration defines two triggers: one covers row-level UPDATE and DELETE, and one covers statement-level TRUNCATE.

Expected: both named triggers exist on public.audit_logs, are enabled, and their definitions cover the specified events.

WITH expected(trigger_name) AS (
    VALUES
        ('audit_logs_reject_update_delete'),
        ('audit_logs_reject_truncate')
)
SELECT
    e.trigger_name,
    t.oid IS NOT NULL AS exists,
    t.tgenabled AS enabled_state,
    pg_get_triggerdef(t.oid, true) AS definition
FROM expected e
LEFT JOIN pg_trigger t
    ON t.tgrelid = to_regclass('public.audit_logs')
   AND t.tgname = e.trigger_name
   AND NOT t.tgisinternal
ORDER BY e.trigger_name;

7. Prisma migration history
Expected: exactly one row for 20261122113000_identity_foundation, with successful = true and rolled_back_at null. If public._prisma_migrations does not exist, the query will error; report that result rather than treating it as success.

SELECT
    migration_name,
    count(*) AS matching_records,
    bool_and(finished_at IS NOT NULL AND rolled_back_at IS NULL) AS successful,
    min(finished_at) AS finished_at,
    bool_or(rolled_back_at IS NOT NULL) AS has_rollback_record,
    max(applied_steps_count) AS applied_steps_count
FROM public."_prisma_migrations"
WHERE migration_name = '20261122113000_identity_foundation'
GROUP BY migration_name;

Static discrepancies
No unexpected destructive SQL was found in the prepared migration. Its DDL has been inspected, but deployed table/index/constraint/trigger state and migration-history status remain unverified until you run the queries. I made no repository or database changes; existing worktree changes are preserved.
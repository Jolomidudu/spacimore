-- Repeatable M2 staff permission provisioning.
-- These permissions are never assigned publicly and never assigned to ordinary users.

INSERT INTO "roles" ("id", "code", "name", "description", "is_system", "created_at", "updated_at")
VALUES
  ('20000000-0000-4000-8000-000000000001', 'SUPER_ADMIN', 'Super administrator', 'Full platform administration', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000002', 'ADMIN', 'Administrator', 'Platform administration', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000003', 'OPERATIONS', 'Operations', 'Operational vendor review', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('20000000-0000-4000-8000-000000000004', 'CUSTOMER_SUPPORT', 'Customer support', 'Customer support access', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE SET
  "description" = EXCLUDED."description",
  "is_system" = EXCLUDED."is_system",
  "updated_at" = CURRENT_TIMESTAMP;

INSERT INTO "permissions" ("id", "code", "description", "is_system", "created_at", "updated_at")
VALUES
  ('10000000-0000-4000-8000-000000000001', 'VENDOR_APPLICATION_REVIEW', 'Review vendor applications', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000002', 'VENDOR_APPROVE', 'Approve vendor applications', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000003', 'VENDOR_REJECT', 'Reject vendor applications', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000004', 'VENDOR_SUSPEND', 'Suspend or reactivate vendor profiles', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('10000000-0000-4000-8000-000000000005', 'VENDOR_ADMIN_MANAGE', 'View and manage vendor profiles and stores', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE SET
  "description" = EXCLUDED."description",
  "is_system" = EXCLUDED."is_system",
  "updated_at" = CURRENT_TIMESTAMP;

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" IN ('SUPER_ADMIN', 'ADMIN')
  AND p."code" IN (
    'VENDOR_APPLICATION_REVIEW',
    'VENDOR_APPROVE',
    'VENDOR_REJECT',
    'VENDOR_SUSPEND',
    'VENDOR_ADMIN_MANAGE'
  )
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" = 'OPERATIONS'
  AND p."code" IN ('VENDOR_APPLICATION_REVIEW', 'VENDOR_ADMIN_MANAGE')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

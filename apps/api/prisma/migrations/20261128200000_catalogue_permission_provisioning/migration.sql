-- Provision catalogue management through the existing staff permission catalogue.
-- SUPER_ADMIN access continues to use the server-side PermissionGuard bypass.

INSERT INTO "permissions" ("id", "code", "description", "is_system", "created_at", "updated_at")
VALUES (
  '10000000-0000-4000-8000-000000000006',
  'CATALOGUE_MANAGE',
  'Manage catalogue categories, brands, attributes, and variations',
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO UPDATE SET
  "description" = EXCLUDED."description",
  "is_system" = EXCLUDED."is_system",
  "updated_at" = CURRENT_TIMESTAMP;

INSERT INTO "role_permissions" ("role_id", "permission_id", "created_at")
SELECT r."id", p."id", CURRENT_TIMESTAMP
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."code" = 'ADMIN'
  AND p."code" = 'CATALOGUE_MANAGE'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

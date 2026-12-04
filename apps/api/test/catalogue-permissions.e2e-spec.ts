import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { PrismaService } from "../src/database/prisma.service.js";
import { AdminCatalogueController } from "../src/catalogue/catalogue.controller.js";
import { AccessAuthGuard } from "../src/identity/security/access-auth.guard.js";
import {
  AuthenticatedPrincipalGuard,
} from "../src/identity/security/authenticated-principal.guard.js";
import {
  REQUIRED_PERMISSION,
} from "../src/identity/security/permission.decorator.js";
import { PermissionGuard } from "../src/identity/security/permission.guard.js";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
const PERMISSION_MIGRATION = readFileSync(
  fileURLToPath(
    new URL(
      "../prisma/migrations/20261128200000_catalogue_permission_provisioning/migration.sql",
      import.meta.url,
    ),
  ),
  "utf8",
);

type RoleAssignment = {
  role: {
    code: string;
    permissions: Array<{ permission: { code: string } }>;
  };
};

function createGuard(
  assignments: RoleAssignment[],
  userId: string | null = USER_ID,
) {
  const reflector = {
    getAllAndOverride: () => "CATALOGUE_MANAGE",
  } as unknown as Reflector;
  const prisma = {
    userRole: {
      findMany: async () => assignments,
    },
  } as unknown as PrismaService;
  const guard = new PermissionGuard(reflector, prisma);
  const context = {
    getHandler: () => AdminCatalogueController.prototype.createCategory,
    getClass: () => AdminCatalogueController,
    switchToHttp: () => ({
      getRequest: () => ({ user: userId ? { id: userId } : undefined }),
    }),
  };

  return { guard, context };
}

describe("Catalogue permission provisioning", () => {
  it("registers CATALOGUE_MANAGE as a system permission", () => {
    expect(PERMISSION_MIGRATION).toMatch(
      /'10000000-0000-4000-8000-000000000006',\s*'CATALOGUE_MANAGE',[\s\S]*?true,/,
    );
    expect(PERMISSION_MIGRATION).toContain('ON CONFLICT ("code") DO UPDATE');
  });

  it("grants the permission only to ADMIN in the provisioning migration", () => {
    expect(PERMISSION_MIGRATION).toMatch(
      /WHERE r\."code" = 'ADMIN'\s+AND p\."code" = 'CATALOGUE_MANAGE'/,
    );
    expect(PERMISSION_MIGRATION).toContain(
      'ON CONFLICT ("role_id", "permission_id") DO NOTHING',
    );
    expect(PERMISSION_MIGRATION).not.toMatch(
      /WHERE r\."code" IN \([^)]*'SUPER_ADMIN'[^)]*\)[\s\S]*?'CATALOGUE_MANAGE'/,
    );
  });

  it("keeps catalogue routes protected by server authentication and permission guards", () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AdminCatalogueController)).toEqual([
      AccessAuthGuard,
      AuthenticatedPrincipalGuard,
      PermissionGuard,
    ]);
    const handlers = Object.getOwnPropertyNames(
      AdminCatalogueController.prototype,
    ).filter((name) => name !== "constructor");
    expect(handlers.length).toBeGreaterThan(0);
    for (const handler of handlers) {
      expect(
        Reflect.getMetadata(
          REQUIRED_PERMISSION,
          AdminCatalogueController.prototype[handler as keyof AdminCatalogueController],
        ),
      ).toBe("CATALOGUE_MANAGE");
    }
  });

  it("allows ADMIN when its active role assignment grants catalogue management", async () => {
    const { guard, context } = createGuard([
      {
        role: {
          code: "ADMIN",
          permissions: [{ permission: { code: "CATALOGUE_MANAGE" } }],
        },
      },
    ]);

    await expect(
      guard.canActivate(context as unknown as ExecutionContext),
    ).resolves.toBe(true);
  });

  it("preserves the SUPER_ADMIN bypass without a permission row", async () => {
    const { guard, context } = createGuard([
      { role: { code: "SUPER_ADMIN", permissions: [] } },
    ]);

    await expect(
      guard.canActivate(context as unknown as ExecutionContext),
    ).resolves.toBe(true);
  });

  it.each(["OPERATIONS", "CUSTOMER_SUPPORT"])(
    "denies %s without an explicit catalogue permission grant",
    async (roleCode) => {
      const { guard, context } = createGuard([
        { role: { code: roleCode, permissions: [] } },
      ]);

      await expect(
        guard.canActivate(context as unknown as ExecutionContext),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

  it("requires an authenticated principal before loading role assignments", async () => {
    const { guard, context } = createGuard([], null);

    await expect(
      guard.canActivate(context as unknown as ExecutionContext),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

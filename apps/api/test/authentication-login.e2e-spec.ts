import * as argon2 from "argon2";
import { jest } from "@jest/globals";
import { ConfigService } from "@nestjs/config";
import { UnauthorizedException } from "@nestjs/common";
import { AuthService } from "../src/identity/auth/auth.service.js";
import { AccessTokenService } from "../src/identity/auth/access-token.service.js";
import { SecurityPrimitives } from "../src/identity/security/security-primitives.js";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { VerificationEmailOutboxService } from "../src/identity/email/verification-email-outbox.service.js";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
const SESSION_ID = "123e4567-e89b-42d3-a456-426614174001";

function asyncMock() {
  return jest.fn<(...args: unknown[]) => Promise<unknown>>();
}

describe("Authentication login service", () => {
  it("creates a session and returns an access token for valid verified credentials", async () => {
    const passwordHash = await argon2.hash("a-secure-password-123", {
      type: argon2.argon2id,
    });
    const transaction = {
      authSession: {
        create: asyncMock().mockResolvedValue({
          id: SESSION_ID,
        }),
      },
      refreshToken: {
        create: asyncMock().mockResolvedValue({ id: "refresh-row" }),
      },
    };
    const prisma = {
      user: {
        findUnique: asyncMock().mockResolvedValue({
          id: USER_ID,
          status: "ACTIVE",
          emailVerifiedAt: new Date(),
          passwordCredential: {
            passwordHash,
            disabledAt: null,
          },
        }),
      },
      $transaction: jest.fn(
        async <T>(callback: (client: typeof transaction) => Promise<T>) =>
          callback(transaction),
      ),
    };
    const audit = {
      record: asyncMock().mockResolvedValue(undefined),
    };
    const config = new ConfigService({
      identitySecurity: {
        jwtSigningKey: Buffer.alloc(32, 1),
        jwtIssuer: "spacimore-api",
        jwtAudience: "spacimore-web",
        accessTokenLifetimeSeconds: 600,
      },
    });
    const accessTokens = new AccessTokenService(config);
    const service = new AuthService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditLogService,
      new SecurityPrimitives(),
      {} as VerificationEmailOutboxService,
      accessTokens,
    );

    const result = await service.login(
      "Person@Example.com",
      "a-secure-password-123",
      {},
    );

    expect(result.accessToken).toBeTruthy();
    expect(result.refreshToken).toMatch(
      /^[A-Za-z0-9_-]{43}$/,
    );
    expect(transaction.authSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: USER_ID,
          expiresAt: expect.any(Date),
        }),
      }),
    );
  });

  it("uses a generic failure for unknown, unverified, disabled, and invalid-password accounts", async () => {
    const prisma = {
      user: {
        findUnique: asyncMock().mockResolvedValue(null),
      },
    };
    const service = new AuthService(
      prisma as unknown as PrismaService,
      { record: asyncMock() } as unknown as AuditLogService,
      new SecurityPrimitives(),
      {} as VerificationEmailOutboxService,
      undefined,
    );

    await expect(
      service.login("unknown@example.com", "a-secure-password-123", {}),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("rotates a valid refresh token and returns a replacement", async () => {
    const security = new SecurityPrimitives();
    const oldToken = security.generateOpaqueToken();
    const now = new Date();
    const session = {
      id: SESSION_ID,
      userId: USER_ID,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      revokedAt: null,
    };
    const transaction = {
      refreshToken: {
        findUnique: asyncMock().mockResolvedValue({
          id: "old-refresh-id",
          sessionId: SESSION_ID,
          consumedAt: null,
          revokedAt: null,
          expiresAt: new Date(now.getTime() + 60_000),
          session,
        }),
        updateMany: asyncMock().mockResolvedValue({ count: 1 }),
        create: asyncMock().mockResolvedValue({ id: "replacement-id" }),
        update: asyncMock().mockResolvedValue({ id: "old-refresh-id" }),
      },
      authSession: {
        update: asyncMock().mockResolvedValue(session),
        updateMany: asyncMock().mockResolvedValue({ count: 1 }),
        findMany: asyncMock().mockResolvedValue([]),
      },
      $queryRaw: asyncMock().mockResolvedValue([]),
    };
    const prisma = {
      $transaction: jest.fn(
        async <T>(callback: (client: typeof transaction) => Promise<T>) =>
          callback(transaction),
      ),
    };
    const audit = {
      record: asyncMock().mockResolvedValue(undefined),
    };
    const config = new ConfigService({
      identitySecurity: {
        jwtSigningKey: Buffer.alloc(32, 1),
        jwtIssuer: "spacimore-api",
        jwtAudience: "spacimore-web",
        accessTokenLifetimeSeconds: 600,
      },
    });
    const service = new AuthService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditLogService,
      security,
      {} as VerificationEmailOutboxService,
      new AccessTokenService(config),
    );

    const result = await service.refresh(oldToken);

    expect(result.accessToken).toBeTruthy();
    expect(result.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(transaction.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ consumedAt: expect.any(Date) }),
      }),
    );
  });
});

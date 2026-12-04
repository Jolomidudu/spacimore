import { jest } from "@jest/globals";
import { ConfigService } from "@nestjs/config";
import { Controller, Get, INestApplication, UseGuards } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AccessTokenService } from "../src/identity/auth/access-token.service.js";
import { AccessAuthGuard } from "../src/identity/security/access-auth.guard.js";
import {
  AuthenticatedPrincipalGuard,
  type AuthenticatedPrincipal,
} from "../src/identity/security/authenticated-principal.guard.js";
import { PublicRoute } from "../src/identity/security/public-route.decorator.js";
import { RequestUser } from "../src/identity/security/request-user.decorator.js";
import { PrismaService } from "../src/database/prisma.service.js";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
const SESSION_ID = "123e4567-e89b-42d3-a456-426614174001";
const JWT_KEY = Buffer.alloc(32, 1);

@Controller("auth-test")
class AuthenticationTestController {
  @Get("public")
  @PublicRoute()
  publicRoute(): { public: boolean } {
    return { public: true };
  }

  @Get("protected")
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  protectedRoute(
    @RequestUser() principal: AuthenticatedPrincipal,
  ): { userId: string; sessionId: string } {
    return { userId: principal.id, sessionId: principal.sessionId };
  }
}

describe("Authentication HTTP integration", () => {
  let app: INestApplication;
  let accessTokens: AccessTokenService;
  let sessionLookup: jest.Mock<
    (...args: unknown[]) => Promise<unknown>
  >;

  beforeAll(async () => {
    sessionLookup =
      jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const config = new ConfigService({
      identitySecurity: {
        trustedOrigins: ["http://localhost:3000"],
        outboxEncryptionKey: Buffer.alloc(32),
        jwtSigningKey: JWT_KEY,
        jwtIssuer: "spacimore-api",
        jwtAudience: "spacimore-web",
        accessTokenLifetimeSeconds: 600,
        sessionAbsoluteLifetimeSeconds: 2592000,
        sessionIdleLifetimeSeconds: 604800,
      },
    });
    accessTokens = new AccessTokenService(config);
    const prisma = {
      authSession: {
        findUnique: jest.fn((args: unknown) => sessionLookup(args)),
        updateMany: jest
          .fn<(...args: unknown[]) => Promise<unknown>>()
          .mockResolvedValue({ count: 1 }),
      },
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthenticationTestController],
      providers: [
        AccessAuthGuard,
        AuthenticatedPrincipalGuard,
        { provide: AccessTokenService, useValue: accessTokens },
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1");
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    sessionLookup.mockResolvedValue({
      id: SESSION_ID,
      userId: USER_ID,
      createdAt: new Date(),
      lastSeenAt: new Date(),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      revokedAt: null,
      user: { status: "ACTIVE", emailVerifiedAt: new Date() },
    });
  });

  it("keeps an explicitly public route accessible", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/auth-test/public")
      .expect(200)
      .expect({ public: true });
  });

  it("rejects a protected route without a bearer token", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/auth-test/protected")
      .expect(401);
  });

  it("populates a real verified principal from a valid access JWT", async () => {
    const token = await accessTokens.sign(USER_ID, SESSION_ID);

    await request(app.getHttpServer())
      .get("/api/v1/auth-test/protected")
      .set("Authorization", `Bearer ${token}`)
      .expect(200)
      .expect({ userId: USER_ID, sessionId: SESSION_ID });
  });

  it("rejects an invalid signature", async () => {
    const otherConfig = new ConfigService({
      identitySecurity: {
        trustedOrigins: ["http://localhost:3000"],
        jwtSigningKey: Buffer.alloc(32, 2),
        jwtIssuer: "spacimore-api",
        jwtAudience: "spacimore-web",
        accessTokenLifetimeSeconds: 600,
      },
    });
    const otherTokens = new AccessTokenService(otherConfig);
    const token = await otherTokens.sign(USER_ID, SESSION_ID);

    await request(app.getHttpServer())
      .get("/api/v1/auth-test/protected")
      .set("Authorization", `Bearer ${token}`)
      .expect(401);
  });

  it("rejects revoked and expired sessions", async () => {
    const token = await accessTokens.sign(USER_ID, SESSION_ID);
    sessionLookup.mockResolvedValue({
      id: SESSION_ID,
      userId: USER_ID,
      createdAt: new Date(),
      lastSeenAt: new Date(),
      expiresAt: new Date(Date.now() - 1),
      revokedAt: new Date(),
      user: { status: "ACTIVE", emailVerifiedAt: new Date() },
    });

    await request(app.getHttpServer())
      .get("/api/v1/auth-test/protected")
      .set("Authorization", `Bearer ${token}`)
      .expect(401);
  });
});

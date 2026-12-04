import * as argon2 from "argon2";
import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  AuditActorType,
  Prisma,
  UserStatus,
  VerificationChallengePurpose,
} from "../../generated/prisma/client.js";
import { PrismaService } from "../../database/prisma.service.js";
import { AuditLogService } from "../audit/audit-log.service.js";
import { EmailDeliveryUnavailableError } from "../email/email-delivery.js";
import { VerificationEmailOutboxService } from "../email/verification-email-outbox.service.js";
import { SecurityPrimitives } from "../security/security-primitives.js";
import { AccessTokenService } from "./access-token.service.js";

const VERIFICATION_LIFETIME_MS = 30 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const RESEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_CHALLENGES_PER_HOUR = 3;
const MAX_CHALLENGE_ATTEMPTS = 5;

type ResendOutcome = "ACCEPTED" | "NOT_ELIGIBLE" | "THROTTLED";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
    private readonly securityPrimitives: SecurityPrimitives,
    private readonly emailOutbox: VerificationEmailOutboxService,
    private readonly accessTokens?: AccessTokenService,
  ) {}

  async register(email: string, password: string): Promise<void> {
    this.ensureEmailDeliveryAvailable();
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
    });
    const token = this.securityPrimitives.generateOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + VERIFICATION_LIFETIME_MS);

    try {
      await this.prisma.$transaction(async (transaction) => {
        const user = await transaction.user.create({
          data: {
            email,
            status: UserStatus.PENDING_VERIFICATION,
            passwordCredential: {
              create: {
                passwordHash,
                passwordChangedAt: now,
              },
            },
            verificationChallenges: {
              create: {
                purpose: VerificationChallengePurpose.EMAIL_VERIFICATION,
                tokenHash: this.securityPrimitives.digestOpaqueToken(token),
                expiresAt,
              },
            },
          },
          select: {
            id: true,
            verificationChallenges: {
              where: {
                purpose: VerificationChallengePurpose.EMAIL_VERIFICATION,
                tokenHash: this.securityPrimitives.digestOpaqueToken(token),
              },
              select: { id: true },
            },
          },
        });
        const challengeId = user.verificationChallenges[0]?.id;

        if (!challengeId) {
          throw new Error("Created verification challenge could not be loaded.");
        }

        await this.emailOutbox.enqueue(transaction, {
          challengeId,
          token,
        });
        await this.auditLog.record(
          {
            actorType: AuditActorType.SYSTEM,
            action: "AUTH.REGISTRATION_COMPLETED",
            targetType: "User",
            targetId: user.id,
            outcome: "SUCCESS",
          },
          transaction,
        );
        await this.auditLog.record(
          {
            actorType: AuditActorType.SYSTEM,
            action: "AUTH.VERIFICATION_EMAIL_REQUESTED",
            targetType: "VerificationChallenge",
            targetId: challengeId,
            outcome: "ACCEPTED",
            metadata: {
              challengePurpose:
                VerificationChallengePurpose.EMAIL_VERIFICATION,
            },
          },
          transaction,
        );

      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        const existingUser = await this.prisma.user.findUnique({
          where: { email },
          select: { id: true },
        });

        if (!existingUser) {
          throw error;
        }

        await this.auditLog.record({
          actorType: AuditActorType.SYSTEM,
          action: "AUTH.REGISTRATION_DUPLICATE",
          targetType: "User",
          outcome: "IGNORED",
        });
        return;
      }

      throw error;
    }
  }

  async verifyEmail(token: string): Promise<void> {
    const tokenHash = this.securityPrimitives.digestOpaqueToken(token);

    await this.prisma.$transaction(async (transaction) => {
      const challenge = await transaction.verificationChallenge.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          purpose: true,
          expiresAt: true,
          consumedAt: true,
          attemptCount: true,
        },
      });
      const now = new Date();

      if (
        !challenge ||
        challenge.purpose !==
          VerificationChallengePurpose.EMAIL_VERIFICATION ||
        challenge.expiresAt <= now ||
        challenge.consumedAt !== null ||
        challenge.attemptCount >= MAX_CHALLENGE_ATTEMPTS
      ) {
        throw new BadRequestException(
          "Verification token is invalid or expired.",
        );
      }

      const consumed = await transaction.verificationChallenge.updateMany({
        where: {
          id: challenge.id,
          purpose: VerificationChallengePurpose.EMAIL_VERIFICATION,
          consumedAt: null,
          expiresAt: { gt: now },
          attemptCount: { lt: MAX_CHALLENGE_ATTEMPTS },
        },
        data: { consumedAt: now },
      });

      if (consumed.count !== 1) {
        throw new BadRequestException(
          "Verification token is invalid or expired.",
        );
      }

      const activated = await transaction.user.updateMany({
        where: {
          id: challenge.userId,
          status: UserStatus.PENDING_VERIFICATION,
          emailVerifiedAt: null,
        },
        data: {
          status: UserStatus.ACTIVE,
          emailVerifiedAt: now,
        },
      });

      if (activated.count !== 1) {
        throw new BadRequestException(
          "Verification token is invalid or expired.",
        );
      }

      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: challenge.userId,
          action: "AUTH.EMAIL_VERIFIED",
          targetType: "User",
          targetId: challenge.userId,
          outcome: "SUCCESS",
        },
        transaction,
      );
    });
  }

  async login(
    email: string,
    password: string,
    context: { userAgent?: string; ipAddress?: string },
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const genericFailure = (): never => {
      throw new UnauthorizedException(
        "Email or password is invalid.",
      );
    };
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        status: true,
        emailVerifiedAt: true,
        passwordCredential: {
          select: { passwordHash: true, disabledAt: true },
        },
      },
    });
    if (
      !user ||
      user.status !== UserStatus.ACTIVE ||
      user.emailVerifiedAt === null ||
      !user.passwordCredential ||
      user.passwordCredential.disabledAt !== null
    ) {
      throw new UnauthorizedException("Email or password is invalid.");
    }

    const validPassword = await argon2.verify(
      user.passwordCredential.passwordHash,
      password,
    );
    if (!validPassword) {
      genericFailure();
    }

    const now = new Date();
    const absoluteExpiresAt = new Date(
      now.getTime() + 30 * 24 * 60 * 60 * 1000,
    );
    const idleExpiresAt = new Date(
      now.getTime() + 7 * 24 * 60 * 60 * 1000,
    );
    const refreshExpiresAt =
      idleExpiresAt < absoluteExpiresAt ? idleExpiresAt : absoluteExpiresAt;
    const refreshToken = this.securityPrimitives.generateOpaqueToken();

    return this.prisma.$transaction(async (transaction) => {
      const session = await transaction.authSession.create({
        data: {
          userId: user.id,
          createdAt: now,
          lastSeenAt: now,
          expiresAt: absoluteExpiresAt,
          userAgent: context.userAgent?.slice(0, 512),
          ipAddress: context.ipAddress,
        },
      });
      await transaction.refreshToken.create({
        data: {
          sessionId: session.id,
          tokenHash: this.securityPrimitives.digestOpaqueToken(refreshToken),
          issuedAt: now,
          expiresAt: refreshExpiresAt,
        },
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: user.id,
          action: "AUTH.LOGIN_SUCCEEDED",
          targetType: "AuthSession",
          targetId: session.id,
          outcome: "SUCCESS",
        },
        transaction,
      );
      if (!this.accessTokens) {
        throw new Error("Access token service is unavailable.");
      }
      const accessToken = await this.accessTokens.sign(user.id, session.id);
      return { accessToken, refreshToken };
    });
  }

  async refresh(
    refreshToken: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    if (!refreshToken) {
      throw new UnauthorizedException("Refresh authentication is required.");
    }
    const tokenHash = this.securityPrimitives.digestOpaqueToken(refreshToken);
    const now = new Date();

    return this.prisma.$transaction(async (transaction) => {
      const oldToken = await transaction.refreshToken.findUnique({
        where: { tokenHash },
        include: { session: true },
      });
      if (
        oldToken &&
        (oldToken.consumedAt !== null || oldToken.revokedAt !== null)
      ) {
        await this.revokeSessionForReuse(
          transaction,
          oldToken.sessionId,
          oldToken.session.userId,
          "REFRESH_TOKEN_REUSE",
        );
        throw new UnauthorizedException("Refresh authentication is invalid.");
      }
      if (
        !oldToken ||
        oldToken.expiresAt <= now ||
        oldToken.session.revokedAt !== null ||
        oldToken.session.expiresAt <= now ||
        now.getTime() - (oldToken.session.lastSeenAt ?? oldToken.session.createdAt).getTime() >
          7 * 24 * 60 * 60 * 1000
      ) {
        throw new UnauthorizedException("Refresh authentication is invalid.");
      }

      await transaction.$queryRaw`
        SELECT "id" FROM "auth_sessions" WHERE "id" = ${oldToken.sessionId}::uuid FOR UPDATE
      `;

      const consumed = await transaction.refreshToken.updateMany({
        where: {
          id: oldToken.id,
          sessionId: oldToken.sessionId,
          consumedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        await this.revokeSessionForReuse(
          transaction,
          oldToken.sessionId,
          oldToken.session.userId,
          "REFRESH_TOKEN_REUSE",
        );
        throw new UnauthorizedException("Refresh authentication is invalid.");
      }

      const replacementToken = this.securityPrimitives.generateOpaqueToken();
      const replacement = await transaction.refreshToken.create({
        data: {
          sessionId: oldToken.sessionId,
          tokenHash:
            this.securityPrimitives.digestOpaqueToken(replacementToken),
          issuedAt: now,
          expiresAt:
            oldToken.session.expiresAt < new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
              ? oldToken.session.expiresAt
              : new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        },
      });
      await transaction.refreshToken.update({
        where: { id: oldToken.id },
        data: { replacedByTokenId: replacement.id },
      });
      await transaction.authSession.update({
        where: { id: oldToken.sessionId },
        data: { lastSeenAt: now },
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: oldToken.session.userId,
          action: "AUTH.REFRESH_ROTATED",
          targetType: "AuthSession",
          targetId: oldToken.sessionId,
          outcome: "SUCCESS",
        },
        transaction,
      );
      if (!this.accessTokens) {
        throw new Error("Access token service is unavailable.");
      }
      const accessToken = await this.accessTokens.sign(
        oldToken.session.userId,
        oldToken.sessionId,
      );
      return { accessToken, refreshToken: replacementToken };
    });
  }

  async logout(
    principal: { id: string; sessionId: string },
  ): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      await transaction.authSession.updateMany({
        where: { id: principal.sessionId, userId: principal.id, revokedAt: null },
        data: { revokedAt: now, revokeReason: "LOGOUT" },
      });
      await transaction.refreshToken.updateMany({
        where: { sessionId: principal.sessionId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: principal.id,
          action: "AUTH.SESSION_LOGOUT",
          targetType: "AuthSession",
          targetId: principal.sessionId,
          outcome: "SUCCESS",
          metadata: { reasonCode: "SESSION_LOGOUT" },
        },
        transaction,
      );
    });
  }

  async logoutAll(userId: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      const sessions = await transaction.authSession.findMany({
        where: { userId, revokedAt: null },
        select: { id: true },
      });
      await transaction.authSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, revokeReason: "LOGOUT_ALL" },
      });
      await transaction.refreshToken.updateMany({
        where: {
          sessionId: { in: sessions.map((session) => session.id) },
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "AUTH.LOGOUT_ALL",
          targetType: "User",
          targetId: userId,
          outcome: "SUCCESS",
          metadata: { reasonCode: "LOGOUT_ALL" },
        },
        transaction,
      );
    });
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        roleAssignments: {
          where: { revokedAt: null },
          select: {
            role: {
              select: {
                code: true,
                permissions: {
                  select: {
                    permission: { select: { code: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!user) {
      throw new UnauthorizedException("Authentication is required.");
    }
    const roles = [...new Set(user.roleAssignments.map(
      (assignment) => assignment.role.code,
    ))];
    const isSuperAdmin = roles.includes("SUPER_ADMIN");
    const permissions = isSuperAdmin
      ? ["*"]
      : [
          ...new Set(
            user.roleAssignments.flatMap((assignment) =>
              assignment.role.permissions.map(
                (rolePermission) => rolePermission.permission.code,
              ),
            ),
          ),
        ];
    return {
      id: user.id,
      email: user.email,
      emailVerifiedAt: user.emailVerifiedAt,
      status: user.status,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      roles,
      permissions,
    };
  }

  private async revokeSessionForReuse(
    transaction: Prisma.TransactionClient,
    sessionId: string,
    userId: string,
    reasonCode: "REFRESH_TOKEN_REUSE",
  ): Promise<void> {
    const now = new Date();
    await transaction.authSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: now, revokeReason: reasonCode },
    });
    await transaction.refreshToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: { revokedAt: now },
    });
    await this.auditLog.record(
      {
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: "AUTH.REFRESH_TOKEN_REUSE",
        targetType: "AuthSession",
        targetId: sessionId,
        outcome: "REJECTED",
        metadata: { reasonCode },
      },
      transaction,
    );
  }

  async resendVerification(email: string): Promise<void> {
    this.ensureEmailDeliveryAvailable();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (!user) {
      await this.auditLog.record({
        actorType: AuditActorType.SYSTEM,
        action: "AUTH.VERIFICATION_RESEND_REQUESTED",
        targetType: "User",
        outcome: "NOT_ELIGIBLE",
      });
      return;
    }

    const token = this.securityPrimitives.generateOpaqueToken();
    const now = new Date();
    const windowStart = new Date(now.getTime() - RESEND_WINDOW_MS);
    const expiresAt = new Date(now.getTime() + VERIFICATION_LIFETIME_MS);

    await this.prisma.$transaction(
      async (transaction): Promise<void> => {
        await transaction.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${user.id}::uuid FOR UPDATE`;

        const lockedUser = await transaction.user.findUnique({
          where: { id: user.id },
          select: { id: true, status: true, emailVerifiedAt: true },
        });

        if (
          !lockedUser ||
          lockedUser.status !== UserStatus.PENDING_VERIFICATION ||
          lockedUser.emailVerifiedAt !== null
        ) {
          await this.recordResendRequested(transaction, user.id, "NOT_ELIGIBLE");
          return;
        }

        const recentChallenges =
          await transaction.verificationChallenge.findMany({
            where: {
              userId: user.id,
              purpose: VerificationChallengePurpose.EMAIL_VERIFICATION,
              createdAt: { gte: windowStart },
            },
            orderBy: { createdAt: "desc" },
            select: { createdAt: true },
          });
        const latestChallenge = recentChallenges[0];
        const isCoolingDown =
          latestChallenge !== undefined &&
          now.getTime() - latestChallenge.createdAt.getTime() <
            RESEND_COOLDOWN_MS;

        if (
          isCoolingDown ||
          recentChallenges.length >= MAX_CHALLENGES_PER_HOUR
        ) {
          await this.recordResendRequested(transaction, user.id, "THROTTLED");
          return;
        }

        const challenge = await transaction.verificationChallenge.create({
          data: {
            userId: user.id,
            purpose: VerificationChallengePurpose.EMAIL_VERIFICATION,
            tokenHash: this.securityPrimitives.digestOpaqueToken(token),
            expiresAt,
          },
          select: { id: true },
        });

        await this.emailOutbox.enqueue(transaction, {
          challengeId: challenge.id,
          token,
        });
        await this.recordResendRequested(transaction, user.id, "ACCEPTED");
        await this.auditLog.record(
          {
            actorType: AuditActorType.SYSTEM,
            action: "AUTH.VERIFICATION_EMAIL_REQUESTED",
            targetType: "VerificationChallenge",
            targetId: challenge.id,
            outcome: "ACCEPTED",
            metadata: {
              challengePurpose:
                VerificationChallengePurpose.EMAIL_VERIFICATION,
            },
          },
          transaction,
        );

      },
    );
  }

  private async recordResendRequested(
    transaction: Prisma.TransactionClient,
    userId: string,
    outcome: ResendOutcome,
  ): Promise<void> {
    await this.auditLog.record(
      {
        actorType: AuditActorType.SYSTEM,
        action: "AUTH.VERIFICATION_RESEND_REQUESTED",
        targetType: "User",
        targetId: userId,
        outcome,
      },
      transaction,
    );
  }

  private ensureEmailDeliveryAvailable(): void {
    try {
      this.emailOutbox.ensureAvailable();
    } catch (error) {
      if (error instanceof EmailDeliveryUnavailableError) {
        throw new ServiceUnavailableException(
          "Email delivery is temporarily unavailable.",
        );
      }
      throw error;
    }
  }

  private isUniqueViolation(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    if (
      !(error instanceof Prisma.PrismaClientKnownRequestError) ||
      error.code !== "P2002"
    ) {
      return false;
    }

    return true;
  }
}

import { Module } from "@nestjs/common";
import { AuthController } from "./auth/auth.controller.js";
import { AuthService } from "./auth/auth.service.js";
import { AuditLogService } from "./audit/audit-log.service.js";
import { EMAIL_DELIVERY } from "./email/email-delivery.js";
import { ResendEmailDeliveryService } from "./email/resend-email-delivery.service.js";
import { VerificationEmailOutboxService } from "./email/verification-email-outbox.service.js";
import { SecurityPrimitives } from "./security/security-primitives.js";
import { AccessTokenService } from "./auth/access-token.service.js";
import { AccessAuthGuard } from "./security/access-auth.guard.js";
import { AuthenticatedPrincipalGuard } from "./security/authenticated-principal.guard.js";
import { PermissionGuard } from "./security/permission.guard.js";
import { TrustedOriginGuard } from "./security/trusted-origin.guard.js";

@Module({
  controllers: [AuthController],
  providers: [
    AuditLogService,
    AuthService,
    SecurityPrimitives,
    ResendEmailDeliveryService,
    VerificationEmailOutboxService,
    AccessTokenService,
    AccessAuthGuard,
    AuthenticatedPrincipalGuard,
    PermissionGuard,
    TrustedOriginGuard,
    { provide: EMAIL_DELIVERY, useExisting: ResendEmailDeliveryService },
  ],
  exports: [
    AuditLogService,
    SecurityPrimitives,
    AccessTokenService,
    AccessAuthGuard,
    AuthenticatedPrincipalGuard,
    PermissionGuard,
    TrustedOriginGuard,
  ],
})
export class IdentityModule {}

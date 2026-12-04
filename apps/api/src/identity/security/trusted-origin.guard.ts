import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Request } from "express";
import type { IdentitySecurityConfig } from "./identity-security.config.js";

@Injectable()
export class TrustedOriginGuard implements CanActivate {
  private readonly config: IdentitySecurityConfig;

  constructor(configService: ConfigService) {
    this.config =
      configService.getOrThrow<IdentitySecurityConfig>("identitySecurity");
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const origin =
      typeof request.headers.origin === "string"
        ? request.headers.origin
        : undefined;
    const referer =
      typeof request.headers.referer === "string"
        ? request.headers.referer
        : undefined;
    if (!origin && !referer) {
      return true;
    }
    let candidate = origin;
    if (!candidate && referer) {
      try {
        candidate = new URL(referer).origin;
      } catch {
        throw new ForbiddenException("Untrusted origin.");
      }
    }
    if (!candidate || !this.config.trustedOrigins.includes(candidate)) {
      throw new ForbiddenException("Untrusted origin.");
    }
    return true;
  }
}

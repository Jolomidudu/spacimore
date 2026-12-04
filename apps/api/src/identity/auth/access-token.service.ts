import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SignJWT, jwtVerify } from "jose";
import type { JWTPayload } from "jose";
import type { IdentitySecurityConfig } from "../security/identity-security.config.js";

export interface AccessTokenClaims extends JWTPayload {
  sub: string;
  sid: string;
  typ: "access";
}

@Injectable()
export class AccessTokenService {
  private readonly config: IdentitySecurityConfig;

  constructor(configService: ConfigService) {
    this.config =
      configService.getOrThrow<IdentitySecurityConfig>("identitySecurity");
  }

  async sign(userId: string, sessionId: string): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({ sid: sessionId, typ: "access" })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(userId)
      .setIssuer(this.config.jwtIssuer)
      .setAudience(this.config.jwtAudience)
      .setIssuedAt(now)
      .setExpirationTime(now + this.config.accessTokenLifetimeSeconds)
      .sign(this.config.jwtSigningKey);
  }

  async verify(token: string): Promise<AccessTokenClaims> {
    try {
      const verified = await jwtVerify(token, this.config.jwtSigningKey, {
        issuer: this.config.jwtIssuer,
        audience: this.config.jwtAudience,
        algorithms: ["HS256"],
        requiredClaims: ["sub", "sid", "typ", "iat", "exp"],
      });
      if (
        typeof verified.payload.sub !== "string" ||
        typeof verified.payload.sid !== "string" ||
        verified.payload.typ !== "access"
      ) {
        throw new UnauthorizedException("Invalid authentication token.");
      }
      return verified.payload as AccessTokenClaims;
    } catch {
      throw new UnauthorizedException("Invalid authentication token.");
    }
  }
}

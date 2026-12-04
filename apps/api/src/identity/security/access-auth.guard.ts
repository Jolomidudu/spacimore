import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { PrismaService } from "../../database/prisma.service.js";
import { AccessTokenService } from "../auth/access-token.service.js";
import { IS_PUBLIC_ROUTE } from "./public-route.decorator.js";

export interface AuthenticatedPrincipal {
  id: string;
  sessionId: string;
}

@Injectable()
export class AccessAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_ROUTE,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request & {
      user?: AuthenticatedPrincipal;
    }>();
    const authorization = request.headers.authorization;
    let bearer: string | undefined;
    if (typeof authorization === "string") {
      const match = /^Bearer ([^\s]+)$/.exec(authorization);
      bearer = match?.[1];
    }
    if (!bearer) {
      throw new UnauthorizedException("Authentication is required.");
    }

    const claims = await this.accessTokens.verify(bearer);
    const session = await this.prisma.authSession.findUnique({
      where: { id: claims.sid },
      select: {
        id: true,
        userId: true,
        createdAt: true,
        lastSeenAt: true,
        expiresAt: true,
        revokedAt: true,
        user: {
          select: {
            status: true,
            emailVerifiedAt: true,
          },
        },
      },
    });
    const now = new Date();
    if (
      !session ||
      session.userId !== claims.sub ||
      session.revokedAt !== null ||
      session.user.status !== "ACTIVE" ||
      session.user.emailVerifiedAt === null ||
      session.expiresAt <= now ||
      now.getTime() - session.createdAt.getTime() >
        30 * 24 * 60 * 60 * 1000
    ) {
      throw new UnauthorizedException("Authentication is required.");
    }
    const idleAnchor = session.lastSeenAt ?? session.createdAt;
    if (
      now.getTime() - idleAnchor.getTime() >
      7 * 24 * 60 * 60 * 1000
    ) {
      throw new UnauthorizedException("Authentication is required.");
    }

    await this.prisma.authSession.updateMany({
      where: {
        id: session.id,
        userId: claims.sub,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { lastSeenAt: now },
    });

    request.user = {
      id: claims.sub,
      sessionId: claims.sid,
    };
    return true;
  }
}

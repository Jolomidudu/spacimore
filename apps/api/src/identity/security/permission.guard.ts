import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaService } from "../../database/prisma.service.js";
import { REQUIRED_PERMISSION } from "./permission.decorator.js";

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const permission = this.reflector.getAllAndOverride<string>(
      REQUIRED_PERMISSION,
      [context.getHandler(), context.getClass()],
    );
    if (!permission) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{
      user?: { id: string };
    }>();
    if (!request.user?.id) {
      throw new UnauthorizedException("Authentication is required.");
    }

    const assignments = await this.prisma.userRole.findMany({
      where: {
        userId: request.user.id,
        revokedAt: null,
      },
      select: {
        role: {
          select: {
            code: true,
            permissions: {
              select: {
                permission: {
                  select: { code: true },
                },
              },
            },
          },
        },
      },
    });

    const allowed =
      assignments.some((assignment) => assignment.role.code === "SUPER_ADMIN") ||
      assignments.some((assignment) =>
        assignment.role.permissions.some(
          (rolePermission) => rolePermission.permission.code === permission,
        ),
      );

    if (!allowed) {
      throw new ForbiddenException("The required permission is not granted.");
    }

    return true;
  }
}

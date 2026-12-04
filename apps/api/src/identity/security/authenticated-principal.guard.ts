import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";

export interface AuthenticatedPrincipal {
  id: string;
  sessionId: string;
}

@Injectable()
export class AuthenticatedPrincipalGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      user?: AuthenticatedPrincipal;
    }>();

    if (!request.user?.id) {
      throw new UnauthorizedException("Authentication is required.");
    }

    return true;
  }
}

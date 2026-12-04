import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import { AuthenticatedPrincipal } from "./authenticated-principal.guard.js";

export const RequestUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedPrincipal => {
    const request = context
      .switchToHttp()
      .getRequest<{ user: AuthenticatedPrincipal }>();
    return request.user;
  },
);

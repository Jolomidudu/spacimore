import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC_ROUTE = "is_public_route";

export function PublicRoute(): MethodDecorator & ClassDecorator {
  return SetMetadata(IS_PUBLIC_ROUTE, true);
}

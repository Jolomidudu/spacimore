import { SetMetadata } from "@nestjs/common";

export const REQUIRED_PERMISSION = "required_permission";

export function RequirePermission(permission: string): MethodDecorator {
  return SetMetadata(REQUIRED_PERMISSION, permission);
}

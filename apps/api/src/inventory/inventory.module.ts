import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { AuthenticatedPrincipalGuard } from "../identity/security/authenticated-principal.guard.js";
import { PermissionGuard } from "../identity/security/permission.guard.js";
import {
  AdminInventoryController,
  VendorInventoryController,
} from "./inventory.controller.js";
import { InventoryService } from "./inventory.service.js";

@Module({
  imports: [IdentityModule],
  controllers: [VendorInventoryController, AdminInventoryController],
  providers: [
    AuthenticatedPrincipalGuard,
    PermissionGuard,
    InventoryService,
  ],
  exports: [InventoryService],
})
export class InventoryModule {}

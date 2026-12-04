import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { AuthenticatedPrincipalGuard } from "../identity/security/authenticated-principal.guard.js";
import { PermissionGuard } from "../identity/security/permission.guard.js";
import { VendorController } from "./vendor.controller.js";
import { AdminVendorController } from "./admin.controller.js";
import { VendorApplicationsService } from "./vendor-applications.service.js";
import { StoresService } from "./stores.service.js";
import { AdminVendorsService } from "./admin-vendors.service.js";
import { ListingsService } from "./listings.service.js";
import { StorageModule } from "../storage/storage.module.js";
import { CatalogueMediaService } from "../catalogue/media.service.js";
import { VendorOrdersService } from "./vendor-orders.service.js";

@Module({
  imports: [IdentityModule, StorageModule],
  controllers: [VendorController, AdminVendorController],
  providers: [
    AuthenticatedPrincipalGuard,
    PermissionGuard,
    VendorApplicationsService,
    StoresService,
    AdminVendorsService,
    ListingsService,
    CatalogueMediaService,
    VendorOrdersService,
  ],
  exports: [
    VendorApplicationsService,
    StoresService,
    AdminVendorsService,
    ListingsService,
    CatalogueMediaService,
    VendorOrdersService,
  ],
})
export class VendorModule {}

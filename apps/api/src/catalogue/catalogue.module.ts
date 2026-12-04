import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { PrismaModule } from "../database/prisma.module.js";
import { CatalogueService } from "./catalogue.service.js";
import {
  AdminCatalogueController,
  PublicCatalogueController,
  PublicMarketplaceController,
} from "./catalogue.controller.js";
import { StorageModule } from "../storage/storage.module.js";
import { CatalogueMediaService } from "./media.service.js";
import { PublicCatalogueService } from "./public-catalogue.service.js";

@Module({
  imports: [PrismaModule, IdentityModule, StorageModule],
  controllers: [
    PublicCatalogueController,
    PublicMarketplaceController,
    AdminCatalogueController,
  ],
  providers: [CatalogueService, CatalogueMediaService, PublicCatalogueService],
  exports: [CatalogueService, CatalogueMediaService, PublicCatalogueService],
})
export class CatalogueModule {}

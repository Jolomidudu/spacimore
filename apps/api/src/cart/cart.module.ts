import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { PrismaModule } from "../database/prisma.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { CartController } from "./cart.controller.js";
import { CartService } from "./cart.service.js";

@Module({
  imports: [PrismaModule, IdentityModule, StorageModule],
  controllers: [CartController],
  providers: [CartService],
  exports: [CartService],
})
export class CartModule {}

import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { PrismaModule } from "../database/prisma.module.js";
import { StorageModule } from "../storage/storage.module.js";
import { CartModule } from "../cart/cart.module.js";
import { CheckoutController } from "./checkout.controller.js";
import { CheckoutService } from "./checkout.service.js";
import { OrdersController } from "../orders/orders.controller.js";
import { OrdersService } from "../orders/orders.service.js";
import { AdminOrdersController } from "../orders/admin-orders.controller.js";
import { AdminOrdersService } from "../orders/admin-orders.service.js";

@Module({
  imports: [PrismaModule, IdentityModule, StorageModule, CartModule],
  controllers: [CheckoutController, OrdersController, AdminOrdersController],
  providers: [CheckoutService, OrdersService, AdminOrdersService],
  exports: [CheckoutService, OrdersService, AdminOrdersService],
})
export class CheckoutModule {}

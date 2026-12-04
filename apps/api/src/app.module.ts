import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "./database/prisma.module.js";
import { HealthModule } from "./health/health.module.js";
import { IdentityModule } from "./identity/identity.module.js";
import { identitySecurityConfig } from "./identity/security/identity-security.config.js";
import { VendorModule } from "./vendor/vendor.module.js";
import { CatalogueModule } from "./catalogue/catalogue.module.js";
import { storageConfig } from "./storage/storage.config.js";
import { InventoryModule } from "./inventory/inventory.module.js";
import { CartModule } from "./cart/cart.module.js";
import { AddressesModule } from "./addresses/addresses.module.js";
import { CheckoutModule } from "./checkout/checkout.module.js";
import { paymentConfig } from "./payments/payment.config.js";
import { PaymentsModule } from "./payments/payments.module.js";
import { LogisticsModule } from "./logistics/logistics.module.js";
import { FinanceModule } from "./finance/finance.module.js";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [identitySecurityConfig, storageConfig, paymentConfig],
    }),
    PrismaModule,
    HealthModule,
    IdentityModule,
    VendorModule,
    CatalogueModule,
    InventoryModule,
    CartModule,
    AddressesModule,
    CheckoutModule,
    PaymentsModule,
    LogisticsModule,
    FinanceModule,
  ],
})
export class AppModule {}

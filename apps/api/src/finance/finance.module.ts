import { Module } from "@nestjs/common";
import { PrismaModule } from "../database/prisma.module.js";
import { IdentityModule } from "../identity/identity.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { FinanceController } from "./finance.controller.js";
import { FinanceService } from "./finance.service.js";
import { VendorSettlementService } from "./vendor-settlement.service.js";
import { VendorFinanceController } from "./vendor-finance.controller.js";
import {
  MockPayoutProvider,
  PAYOUT_PROVIDER,
} from "./mock-payout.provider.js";

@Module({
  imports: [PrismaModule, IdentityModule, PaymentsModule],
  controllers: [FinanceController, VendorFinanceController],
  providers: [
    FinanceService,
    VendorSettlementService,
    MockPayoutProvider,
    { provide: PAYOUT_PROVIDER, useExisting: MockPayoutProvider },
  ],
  exports: [FinanceService],
})
export class FinanceModule {}

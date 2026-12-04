import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/identity.module.js";
import { PrismaModule } from "../database/prisma.module.js";
import { PaymentsController } from "./payments.controller.js";
import { PaymentsService } from "./payments.service.js";
import { PaystackPaymentProvider } from "./paystack-payment.provider.js";
import { PaymentExpiryWorker } from "./payment-expiry.worker.js";

@Module({
  imports: [PrismaModule, IdentityModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, PaystackPaymentProvider, PaymentExpiryWorker],
  exports: [PaymentsService, PaystackPaymentProvider],
})
export class PaymentsModule {}

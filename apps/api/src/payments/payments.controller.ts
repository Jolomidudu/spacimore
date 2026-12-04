import { createHmac, timingSafeEqual } from "node:crypto";
import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AccessAuthGuard } from "../identity/security/access-auth.guard.js";
import { AuthenticatedPrincipalGuard, type AuthenticatedPrincipal } from "../identity/security/authenticated-principal.guard.js";
import { PublicRoute } from "../identity/security/public-route.decorator.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import type { PaymentConfig } from "./payment.config.js";
import { PaymentsService } from "./payments.service.js";

@ApiTags("payments")
@Controller("payments")
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly config: ConfigService,
  ) {}

  @ApiBearerAuth()
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  @Post("orders/:orderId/initialize")
  initialize(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("orderId") orderId: string,
  ) {
    return this.payments.initialize(user.id, orderId);
  }

  @ApiBearerAuth()
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  @Get("verify/:reference")
  verify(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("reference") reference: string,
  ) {
    return this.payments.verify(user.id, reference);
  }

  @ApiBearerAuth()
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  @Get("orders/:orderId")
  history(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("orderId") orderId: string,
  ) {
    return this.payments.history(user.id, orderId);
  }

  @PublicRoute()
  @Post("paystack/webhook")
  async webhook(
    @Req() request: Request & { rawBody?: Buffer },
    @Headers("x-paystack-signature") signature: string | undefined,
  ) {
    const rawBody = request.rawBody;
    if (!rawBody) throw new BadRequestException("A raw request body is required.");
    if (!signature) throw new BadRequestException("Missing webhook signature.");

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody.toString("utf8")) as unknown;
      if (!payload || typeof payload !== "object") throw new Error();
    } catch {
      throw new BadRequestException("Malformed webhook payload.");
    }

    const settings = this.config.getOrThrow<PaymentConfig>("payment");
    const expected = createHmac("sha512", settings.secretKey).update(rawBody).digest("hex");
    const valid =
      signature.length === expected.length &&
      timingSafeEqual(Buffer.from(signature, "utf8"), Buffer.from(expected, "utf8"));
    if (!valid) {
      await this.payments.processWebhook(rawBody, false, payload);
      throw new BadRequestException("Invalid webhook signature.");
    }
    await this.payments.processWebhook(rawBody, true, payload);
    return { received: true };
  }
}

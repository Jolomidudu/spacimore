import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AccessAuthGuard } from "../identity/security/access-auth.guard.js";
import {
  AuthenticatedPrincipalGuard,
  type AuthenticatedPrincipal,
} from "../identity/security/authenticated-principal.guard.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import { CheckoutService } from "./checkout.service.js";
import { CreateCheckoutOrderDto } from "./dto/checkout.dto.js";

@ApiTags("checkout")
@ApiBearerAuth()
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
@Controller("checkout")
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Get()
  get(@RequestUser() user: AuthenticatedPrincipal) {
    return this.checkout.getCheckout(user.id);
  }

  @Post("validate")
  validate(@RequestUser() user: AuthenticatedPrincipal, @Body() dto: CreateCheckoutOrderDto) {
    return this.checkout.validateCheckout(user.id, dto.addressId);
  }

  @Post("orders")
  create(@RequestUser() user: AuthenticatedPrincipal, @Body() dto: CreateCheckoutOrderDto) {
    return this.checkout.createOrder(user.id, dto);
  }
}

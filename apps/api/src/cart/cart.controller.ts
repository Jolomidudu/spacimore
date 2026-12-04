import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AccessAuthGuard } from "../identity/security/access-auth.guard.js";
import { AuthenticatedPrincipalGuard, type AuthenticatedPrincipal } from "../identity/security/authenticated-principal.guard.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import { CartService } from "./cart.service.js";
import {
  AddCartItemDto,
  SyncCartDto,
  UpdateCartItemDto,
  ValidateGuestCartDto,
} from "./dto/cart.dto.js";

@ApiTags("cart")
@Controller("cart")
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Post("guest/validate")
  validateGuestCart(@Body() dto: ValidateGuestCartDto) {
    return this.cart.validateGuestCart(dto);
  }

  @ApiBearerAuth()
  @Get()
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  getCart(@RequestUser() user: AuthenticatedPrincipal) {
    return this.cart.getCart(user.id);
  }

  @ApiBearerAuth()
  @Post("items")
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  addItem(
    @RequestUser() user: AuthenticatedPrincipal,
    @Body() dto: AddCartItemDto,
  ) {
    return this.cart.addItem(user.id, dto);
  }

  @ApiBearerAuth()
  @Patch("items/:itemId")
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  updateItem(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("itemId") itemId: string,
    @Body() dto: UpdateCartItemDto,
  ) {
    return this.cart.updateItem(user.id, itemId, dto);
  }

  @ApiBearerAuth()
  @Delete("items/:itemId")
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  removeItem(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("itemId") itemId: string,
  ) {
    return this.cart.removeItem(user.id, itemId);
  }

  @ApiBearerAuth()
  @Delete()
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  clearCart(@RequestUser() user: AuthenticatedPrincipal) {
    return this.cart.clearCart(user.id);
  }

  @ApiBearerAuth()
  @Post("sync")
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  syncGuestCart(
    @RequestUser() user: AuthenticatedPrincipal,
    @Body() dto: SyncCartDto,
  ) {
    return this.cart.syncGuestCart(user.id, dto.items);
  }
}

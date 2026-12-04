import { Controller, Get, Param, ParseUUIDPipe, ParseIntPipe, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AccessAuthGuard } from "../identity/security/access-auth.guard.js";
import { AuthenticatedPrincipalGuard, type AuthenticatedPrincipal } from "../identity/security/authenticated-principal.guard.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import { OrdersService } from "./orders.service.js";

@ApiTags("orders")
@ApiBearerAuth()
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  list(
    @RequestUser() user: AuthenticatedPrincipal,
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
  ) {
    return this.orders.list(user.id, page, pageSize);
  }

  @Get(":orderId")
  detail(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("orderId", ParseUUIDPipe) orderId: string,
  ) {
    return this.orders.detail(user.id, orderId);
  }

  @Get(":orderId/tracking")
  tracking(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("orderId", ParseUUIDPipe) orderId: string,
  ) {
    return this.orders.tracking(user.id, orderId);
  }

  @Get(":orderId/suborders/:suborderId/tracking")
  suborderTracking(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("orderId", ParseUUIDPipe) orderId: string,
    @Param("suborderId", ParseUUIDPipe) suborderId: string,
  ) {
    return this.orders.suborderTracking(user.id, orderId, suborderId);
  }

  @Get(":orderId/shipments/:shipmentId/tracking")
  shipmentTracking(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("orderId", ParseUUIDPipe) orderId: string,
    @Param("shipmentId", ParseUUIDPipe) shipmentId: string,
  ) {
    return this.orders.shipmentTracking(user.id, orderId, shipmentId);
  }
}

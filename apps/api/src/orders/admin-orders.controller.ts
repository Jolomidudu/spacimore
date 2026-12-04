import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AccessAuthGuard } from "../identity/security/access-auth.guard.js";
import {
  AuthenticatedPrincipalGuard,
  type AuthenticatedPrincipal,
} from "../identity/security/authenticated-principal.guard.js";
import { PermissionGuard } from "../identity/security/permission.guard.js";
import { RequirePermission } from "../identity/security/permission.decorator.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import { AdminOrdersService } from "./admin-orders.service.js";
import { AdminOrderListQueryDto } from "./dto/admin-order-list.dto.js";

@ApiTags("administration")
@ApiBearerAuth()
@Controller("admin/orders")
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard, PermissionGuard)
export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  @Get()
  @RequirePermission("LOGISTICS_VIEW")
  list(@Query() query: AdminOrderListQueryDto) {
    return this.orders.list(query);
  }

  @Get(":orderId")
  @RequirePermission("LOGISTICS_VIEW")
  detail(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("orderId", ParseUUIDPipe) orderId: string,
  ) {
    return this.orders.detail(user.id, orderId);
  }
}

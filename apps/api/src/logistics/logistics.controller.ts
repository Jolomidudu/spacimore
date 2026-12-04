import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AccessAuthGuard } from "../identity/security/access-auth.guard.js";
import { AuthenticatedPrincipalGuard, type AuthenticatedPrincipal } from "../identity/security/authenticated-principal.guard.js";
import { PermissionGuard } from "../identity/security/permission.guard.js";
import { RequirePermission } from "../identity/security/permission.decorator.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import { LogisticsService } from "./logistics.service.js";
import {
  AssignmentDto,
  CompleteDeliveryDto,
  DeliveryStatusDto,
  ExceptionDto,
  FailDeliveryDto,
  PickupResultDto,
  SchedulePickupDto,
} from "./dto/logistics.dto.js";

@ApiTags("logistics")
@ApiBearerAuth()
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard, PermissionGuard)
@Controller("admin/logistics")
export class LogisticsController {
  constructor(private readonly logistics: LogisticsService) {}

  @Get("shipments")
  @RequirePermission("LOGISTICS_VIEW")
  list(
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
    @Query("status") status?: string,
    @Query("pickupStatus") pickupStatus?: string,
    @Query("deliveryStatus") deliveryStatus?: string,
    @Query("storeId") storeId?: string,
    @Query("vendorId") vendorId?: string,
    @Query("assignedToUserId") assignedToUserId?: string,
    @Query("provider") provider?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("search") search?: string,
    @Query("exceptionOnly") exceptionOnly?: string,
    @Query("pickupDue") pickupDue?: string,
  ) {
    return this.logistics.list({ page, pageSize, status, pickupStatus, deliveryStatus, storeId, vendorId, assignedToUserId, provider, from, to, search, exceptionOnly, pickupDue });
  }

  @Get("shipments/:shipmentId")
  @RequirePermission("LOGISTICS_VIEW")
  detail(@Param("shipmentId") shipmentId: string) {
    return this.logistics.detail(shipmentId);
  }

  @Get("shipments/:shipmentId/events")
  @RequirePermission("LOGISTICS_VIEW")
  events(@Param("shipmentId") shipmentId: string) {
    return this.logistics.events(shipmentId);
  }

  @Post("shipments/:shipmentId/schedule-pickup")
  @RequirePermission("LOGISTICS_MANAGE")
  schedulePickup(@Param("shipmentId") shipmentId: string, @RequestUser() user: AuthenticatedPrincipal, @Body() dto: SchedulePickupDto) {
    return this.logistics.schedulePickup(shipmentId, user.id, dto);
  }

  @Post("shipments/:shipmentId/confirm-pickup")
  @RequirePermission("LOGISTICS_MANAGE")
  confirmPickup(@Param("shipmentId") shipmentId: string, @RequestUser() user: AuthenticatedPrincipal, @Body() dto: PickupResultDto) {
    return this.logistics.confirmPickup(shipmentId, user.id, dto);
  }

  @Post("shipments/:shipmentId/fail-pickup")
  @RequirePermission("LOGISTICS_MANAGE")
  failPickup(@Param("shipmentId") shipmentId: string, @RequestUser() user: AuthenticatedPrincipal, @Body() dto: PickupResultDto) {
    return this.logistics.failPickup(shipmentId, user.id, dto);
  }

  @Post("shipments/:shipmentId/assign")
  @RequirePermission("LOGISTICS_MANAGE")
  assign(@Param("shipmentId") shipmentId: string, @RequestUser() user: AuthenticatedPrincipal, @Body() dto: AssignmentDto) {
    return this.logistics.assign(shipmentId, user.id, dto);
  }

  @Post("shipments/:shipmentId/reassign")
  @RequirePermission("LOGISTICS_MANAGE")
  reassign(@Param("shipmentId") shipmentId: string, @RequestUser() user: AuthenticatedPrincipal, @Body() dto: AssignmentDto) {
    return this.logistics.assign(shipmentId, user.id, dto, true);
  }

  @Post("shipments/:shipmentId/dispatch")
  @RequirePermission("LOGISTICS_MANAGE")
  dispatch(@Param("shipmentId") shipmentId: string, @RequestUser() user: AuthenticatedPrincipal, @Body() dto: DeliveryStatusDto) {
    return this.logistics.dispatch(shipmentId, user.id, dto);
  }

  @Post("shipments/:shipmentId/out-for-delivery")
  @RequirePermission("LOGISTICS_MANAGE")
  outForDelivery(@Param("shipmentId") shipmentId: string, @RequestUser() user: AuthenticatedPrincipal, @Body() dto: DeliveryStatusDto) {
    return this.logistics.outForDelivery(shipmentId, user.id, dto);
  }

  @Post("shipments/:shipmentId/complete-delivery")
  @RequirePermission("LOGISTICS_MANAGE")
  completeDelivery(@Param("shipmentId") shipmentId: string, @RequestUser() user: AuthenticatedPrincipal, @Body() dto: CompleteDeliveryDto) {
    return this.logistics.completeDelivery(shipmentId, user.id, dto);
  }

  @Post("shipments/:shipmentId/fail-delivery")
  @RequirePermission("LOGISTICS_MANAGE")
  failDelivery(@Param("shipmentId") shipmentId: string, @RequestUser() user: AuthenticatedPrincipal, @Body() dto: FailDeliveryDto) {
    return this.logistics.failDelivery(shipmentId, user.id, dto);
  }

  @Post("shipments/:shipmentId/exception")
  @RequirePermission("LOGISTICS_MANAGE")
  exception(@Param("shipmentId") shipmentId: string, @RequestUser() user: AuthenticatedPrincipal, @Body() dto: ExceptionDto) {
    return this.logistics.reportException(shipmentId, user.id, dto);
  }
}

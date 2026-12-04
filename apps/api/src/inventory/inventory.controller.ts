import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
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
import {
  type AdjustStockDto,
  AdminInventoryListQueryDto,
  type CreateInventoryLocationDto,
  type InitializeStockDto,
  InventoryListQueryDto,
  InventoryMovementQueryDto,
  type UpdateInventoryLocationDto,
  type UpdateLowStockThresholdDto,
} from "./dto/inventory.dto.js";
import { InventoryService } from "./inventory.service.js";

@ApiTags("vendor inventory")
@ApiBearerAuth()
@Controller("vendors/stores")
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard, PermissionGuard)
export class VendorInventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get(":storeId/inventory")
  listInventory(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Query() query: InventoryListQueryDto,
  ) {
    return this.inventory.listInventory(user.id, storeId, query);
  }

  @Get(":storeId/listings/:listingId/inventory")
  listListingInventory(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
    @Query() query: InventoryListQueryDto,
  ) {
    return this.inventory.listInventory(user.id, storeId, query, listingId);
  }

  @Get(":storeId/inventory/locations")
  listLocations(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
  ) {
    return this.inventory.listLocations(user.id, storeId);
  }

  @Post(":storeId/inventory/locations")
  createLocation(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Body() body: CreateInventoryLocationDto,
  ) {
    return this.inventory.createLocation(user.id, storeId, body.name);
  }

  @Patch(":storeId/inventory/locations/:locationId")
  updateLocation(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("locationId") locationId: string,
    @Body() body: UpdateInventoryLocationDto,
  ) {
    return this.inventory.updateLocation(
      user.id,
      storeId,
      locationId,
      body.name,
    );
  }

  @Post(":storeId/inventory/locations/:locationId/deactivate")
  deactivateLocation(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("locationId") locationId: string,
  ) {
    return this.inventory.deactivateLocation(user.id, storeId, locationId);
  }

  @Post(
    ":storeId/inventory/variants/:listingVariantId/locations/:locationId/initialize",
  )
  initializeStock(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingVariantId") listingVariantId: string,
    @Param("locationId") locationId: string,
    @Body() body: InitializeStockDto,
  ) {
    return this.inventory.initializeStock(
      user.id,
      storeId,
      listingVariantId,
      locationId,
      body,
    );
  }

  @Post(
    ":storeId/inventory/variants/:listingVariantId/locations/:locationId/adjustments",
  )
  adjustStock(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingVariantId") listingVariantId: string,
    @Param("locationId") locationId: string,
    @Body() body: AdjustStockDto,
  ) {
    return this.inventory.adjustStock(
      user.id,
      storeId,
      listingVariantId,
      locationId,
      body,
    );
  }

  @Patch(":storeId/inventory/balances/:balanceId/low-stock-threshold")
  updateThreshold(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("balanceId") balanceId: string,
    @Body() body: UpdateLowStockThresholdDto,
  ) {
    return this.inventory.updateThreshold(
      user.id,
      storeId,
      balanceId,
      body.lowStockThreshold,
    );
  }

  @Get(":storeId/inventory/movements")
  listMovements(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Query() query: InventoryMovementQueryDto,
  ) {
    return this.inventory.listMovements(user.id, storeId, query);
  }
}

@ApiTags("administration")
@ApiBearerAuth()
@Controller("admin/inventory")
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard, PermissionGuard)
export class AdminInventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  @RequirePermission("CATALOGUE_MANAGE")
  listInventory(
    @RequestUser() user: AuthenticatedPrincipal,
    @Query() query: AdminInventoryListQueryDto,
  ) {
    return this.inventory.listAdminInventory(query, user.id);
  }

  @Get("movements")
  @RequirePermission("CATALOGUE_MANAGE")
  listMovements(
    @RequestUser() user: AuthenticatedPrincipal,
    @Query() query: InventoryMovementQueryDto,
  ) {
    return this.inventory.listAdminMovements(query, user.id);
  }

  @Get("movements/:movementId")
  @RequirePermission("CATALOGUE_MANAGE")
  getMovement(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("movementId") movementId: string,
  ) {
    return this.inventory.getAdminMovement(movementId, user.id);
  }
}

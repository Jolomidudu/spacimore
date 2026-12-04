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
import type {
  VendorApplicationStatus,
  VendorStatus,
} from "../generated/prisma/client.js";
import { AuthenticatedPrincipalGuard } from "../identity/security/authenticated-principal.guard.js";
import { AccessAuthGuard } from "../identity/security/access-auth.guard.js";
import type { AuthenticatedPrincipal } from "../identity/security/authenticated-principal.guard.js";
import { PermissionGuard } from "../identity/security/permission.guard.js";
import { RequirePermission } from "../identity/security/permission.decorator.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import { VendorApplicationsService } from "./vendor-applications.service.js";
import { AdminVendorsService } from "./admin-vendors.service.js";
import { StoresService } from "./stores.service.js";
import type { PaginationDto } from "./dto/pagination.dto.js";
import type { ReviewVendorApplicationDto } from "./dto/review-vendor-application.dto.js";
import type { UpdateVendorStatusDto } from "./dto/update-vendor-status.dto.js";
import type { UpdateStoreStatusDto } from "./dto/update-store-status.dto.js";
import { ListingsService } from "./listings.service.js";
import type { AdminListingStatusDto, ListingModerationActionDto, ListingPaginationDto } from "./dto/listing.dto.js";

@ApiTags("administration")
@ApiBearerAuth()
@Controller("admin")
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard, PermissionGuard)
export class AdminVendorController {
  constructor(
    private readonly applications: VendorApplicationsService,
    private readonly vendors: AdminVendorsService,
    private readonly stores: StoresService,
    private readonly listings: ListingsService,
  ) {}

  @Get("vendor-applications")
  @RequirePermission("VENDOR_APPLICATION_REVIEW")
  listApplications(
    @Query("status") status: VendorApplicationStatus | undefined,
    @Query() pagination: PaginationDto,
  ) {
    return this.applications.listAdmin(
      status,
      pagination.page,
      pagination.limit,
    );
  }

  @Get("vendor-applications/:applicationId")
  @RequirePermission("VENDOR_APPLICATION_REVIEW")
  getApplication(@Param("applicationId") applicationId: string) {
    return this.applications.getAdmin(applicationId);
  }

  @Post("vendor-applications/:applicationId/start-review")
  @RequirePermission("VENDOR_APPLICATION_REVIEW")
  startReview(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("applicationId") applicationId: string,
  ) {
    return this.applications.markUnderReview(applicationId, user.id);
  }

  @Post("vendor-applications/:applicationId/approve")
  @RequirePermission("VENDOR_APPROVE")
  approve(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("applicationId") applicationId: string,
    @Body() body: ReviewVendorApplicationDto,
  ) {
    return this.applications.approve(applicationId, user.id, body);
  }

  @Post("vendor-applications/:applicationId/reject")
  @RequirePermission("VENDOR_REJECT")
  reject(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("applicationId") applicationId: string,
    @Body() body: ReviewVendorApplicationDto,
  ) {
    return this.applications.reject(applicationId, user.id, body);
  }

  @Post("vendor-applications/:applicationId/request-information")
  @RequirePermission("VENDOR_APPLICATION_REVIEW")
  requestInformation(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("applicationId") applicationId: string,
    @Body() body: ReviewVendorApplicationDto,
  ) {
    return this.applications.requestInformation(applicationId, user.id, body);
  }

  @Get("vendors")
  @RequirePermission("VENDOR_ADMIN_MANAGE")
  listVendors(
    @Query("status") status: VendorStatus | undefined,
    @Query() pagination: PaginationDto,
  ) {
    return this.vendors.list(status, pagination.page, pagination.limit);
  }

  @Get("vendors/:vendorId")
  @RequirePermission("VENDOR_ADMIN_MANAGE")
  getVendor(@Param("vendorId") vendorId: string) {
    return this.vendors.get(vendorId);
  }

  @Patch("vendors/:vendorId/status")
  @RequirePermission("VENDOR_SUSPEND")
  updateVendorStatus(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("vendorId") vendorId: string,
    @Body() body: UpdateVendorStatusDto,
  ) {
    return this.vendors.updateStatus(vendorId, user.id, body);
  }

  @Get("stores")
  @RequirePermission("VENDOR_ADMIN_MANAGE")
  listStores(@Query() pagination: PaginationDto) {
    return this.stores.listAdmin(pagination.page, pagination.limit);
  }

  @Patch("stores/:storeId/status")
  @RequirePermission("VENDOR_ADMIN_MANAGE")
  updateStoreStatus(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Body() body: UpdateStoreStatusDto,
  ) {
    return this.stores.setAdminStatus(storeId, user.id, body.status);
  }

  @Get("listings")
  @RequirePermission("CATALOGUE_MANAGE")
  listListings(
    @Query() pagination: ListingPaginationDto,
    @Query("storeId") storeId?: string,
    @Query("vendorId") vendorId?: string,
    @Query("catalogProductId") catalogProductId?: string,
    @Query("status") status?: string,
    @Query("search") search?: string,
  ) {
    return this.listings.adminList(pagination.page, pagination.limit, {
      storeId, vendorId, catalogProductId, status, search,
    });
  }

  @Get("moderation/listings")
  @RequirePermission("CATALOGUE_MANAGE")
  moderationListings(
    @Query() pagination: ListingPaginationDto,
    @Query("storeId") storeId?: string,
    @Query("vendorId") vendorId?: string,
    @Query("catalogProductId") catalogProductId?: string,
    @Query("moderationStatus") moderationStatus?: string,
    @Query("search") search?: string,
  ) {
    return this.listings.moderationQueue(pagination.page, pagination.limit, {
      storeId,
      vendorId,
      catalogProductId,
      moderationStatus,
      search,
    });
  }

  @Get("listings/:listingId")
  @RequirePermission("CATALOGUE_MANAGE")
  getListing(@Param("listingId") listingId: string) {
    return this.listings.adminGet(listingId);
  }

  @Post("listings/:listingId/moderation/approve")
  @RequirePermission("CATALOGUE_MANAGE")
  approveListing(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("listingId") listingId: string,
    @Body() body: ListingModerationActionDto,
  ) {
    return this.listings.moderateListing(user.id, listingId, "APPROVE", body.reason);
  }

  @Post("listings/:listingId/moderation/reject")
  @RequirePermission("CATALOGUE_MANAGE")
  rejectListing(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("listingId") listingId: string,
    @Body() body: ListingModerationActionDto,
  ) {
    return this.listings.moderateListing(user.id, listingId, "REJECT", body.reason);
  }

  @Post("listings/:listingId/moderation/request-correction")
  @RequirePermission("CATALOGUE_MANAGE")
  returnListingForCorrection(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("listingId") listingId: string,
    @Body() body: ListingModerationActionDto,
  ) {
    return this.listings.moderateListing(user.id, listingId, "REQUEST_CORRECTION", body.reason);
  }

  @Post("listings/:listingId/moderation/suspend")
  @RequirePermission("CATALOGUE_MANAGE")
  suspendListing(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("listingId") listingId: string,
    @Body() body: ListingModerationActionDto,
  ) {
    return this.listings.moderateListing(user.id, listingId, "SUSPEND", body.reason);
  }

  @Post("listings/:listingId/moderation/reinstate")
  @RequirePermission("CATALOGUE_MANAGE")
  reinstateListing(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("listingId") listingId: string,
    @Body() body: ListingModerationActionDto,
  ) {
    return this.listings.moderateListing(user.id, listingId, "REINSTATE", body.reason);
  }

  @Patch("listings/:listingId/status")
  @RequirePermission("CATALOGUE_MANAGE")
  updateListingStatus(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("listingId") listingId: string,
    @Body() body: AdminListingStatusDto,
  ) {
    return this.listings.adminStatus(user.id, listingId, body.status);
  }
}

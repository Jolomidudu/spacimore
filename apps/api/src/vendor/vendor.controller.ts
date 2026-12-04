import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Delete,
  Query,
  Put,
  UseGuards,
  ParseIntPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AuthenticatedPrincipalGuard } from "../identity/security/authenticated-principal.guard.js";
import { AccessAuthGuard } from "../identity/security/access-auth.guard.js";
import { PermissionGuard } from "../identity/security/permission.guard.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import type { AuthenticatedPrincipal } from "../identity/security/authenticated-principal.guard.js";
import { VendorApplicationsService } from "./vendor-applications.service.js";
import { StoresService } from "./stores.service.js";
import type { SubmitVendorApplicationDto } from "./dto/submit-vendor-application.dto.js";
import type { UpdateVendorApplicationDto } from "./dto/update-vendor-application.dto.js";
import type { CreateStoreDto } from "./dto/create-store.dto.js";
import type { UpdateStoreDto } from "./dto/update-store.dto.js";
import type { AddStoreMembershipDto } from "./dto/store-membership.dto.js";
import type { VendorUpdateStoreStatusDto } from "./dto/update-store-status.dto.js";
import { ListingsService } from "./listings.service.js";
import type {
  CreateListingDto,
  CreateListingVariantDto,
  ListingPaginationDto,
  UpdateListingDto,
  UpdateListingVariantDto,
} from "./dto/listing.dto.js";
import type { FinalizeMediaUploadDto, InitializeMediaUploadDto, ReorderMediaDto } from "../catalogue/dto/media.dto.js";
import { CatalogueMediaService } from "../catalogue/media.service.js";
import { VendorOrdersService } from "./vendor-orders.service.js";

@ApiTags("vendors")
@ApiBearerAuth()
@Controller("vendors")
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard, PermissionGuard)
export class VendorController {
  constructor(
    private readonly applications: VendorApplicationsService,
    private readonly stores: StoresService,
    private readonly listings: ListingsService,
    private readonly media: CatalogueMediaService,
    private readonly orders: VendorOrdersService,
  ) {}

  @Post("applications")
  submitApplication(
    @RequestUser() user: AuthenticatedPrincipal,
    @Body() body: SubmitVendorApplicationDto,
  ) {
    return this.applications.submit(user.id, body);
  }

  @Get("me")
  getMe(@RequestUser() user: AuthenticatedPrincipal) {
    return this.applications.getOwnProfile(user.id);
  }

  @Get("applications/me")
  getOwnApplication(@RequestUser() user: AuthenticatedPrincipal) {
    return this.applications.getOwn(user.id);
  }

  @Patch("applications/me")
  updateOwnApplication(
    @RequestUser() user: AuthenticatedPrincipal,
    @Body() body: UpdateVendorApplicationDto,
  ) {
    return this.applications.updateOwnLatest(user.id, body);
  }

  @Post("applications/me/resubmit")
  resubmit(
    @RequestUser() user: AuthenticatedPrincipal,
  ) {
    return this.applications.resubmitLatest(user.id);
  }

  @Post("stores")
  createStore(
    @RequestUser() user: AuthenticatedPrincipal,
    @Body() body: CreateStoreDto,
  ) {
    return this.stores.create(user.id, body);
  }

  @Get("stores")
  listStores(@RequestUser() user: AuthenticatedPrincipal) {
    return this.stores.listOwned(user.id);
  }

  @Get("stores/:storeId")
  getStore(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
  ) {
    return this.stores.getOwned(user.id, storeId);
  }

  @Patch("stores/:storeId")
  updateStore(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Body() body: UpdateStoreDto,
  ) {
    return this.stores.update(user.id, storeId, body);
  }

  @Patch("stores/:storeId/status")
  changeStoreStatus(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Body() body: VendorUpdateStoreStatusDto,
  ) {
    return this.stores.changeVendorStatus(user.id, storeId, body.status);
  }

  @Get("stores/:storeId/members")
  listMembers(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
  ) {
    return this.stores.listMemberships(user.id, storeId);
  }

  @Post("stores/:storeId/members")
  addMember(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Body() body: AddStoreMembershipDto,
  ) {
    return this.stores.addMembership(user.id, storeId, body);
  }

  @Delete("stores/:storeId/members/:memberId")
  revokeMember(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("memberId") memberId: string,
  ) {
    return this.stores.revokeMembership(user.id, storeId, memberId);
  }

  @Post("stores/:storeId/listings")
  createListing(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Body() body: CreateListingDto,
  ) {
    return this.listings.create(user.id, storeId, body);
  }

  @Get("stores/:storeId/listings")
  listListings(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Query() pagination: ListingPaginationDto,
    @Query("status") status?: string,
    @Query("catalogProductId") catalogProductId?: string,
    @Query("search") search?: string,
  ) {
    return this.listings.list(user.id, storeId, pagination.page, pagination.limit, status, catalogProductId, search);
  }

  @Get("stores/:storeId/listings/:listingId")
  getListing(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
  ) {
    return this.listings.get(user.id, storeId, listingId);
  }

  @Get("stores/:storeId/listings/:listingId/moderation")
  getListingModeration(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
  ) {
    return this.listings.moderationStatusForVendor(user.id, storeId, listingId);
  }

  @Post("stores/:storeId/listings/:listingId/submit")
  submitListing(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
  ) {
    return this.listings.submitModeration(user.id, storeId, listingId);
  }

  @Post("stores/:storeId/listings/:listingId/media/uploads")
  initializeListingMedia(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
    @Body() body: InitializeMediaUploadDto,
  ) {
    return this.media.initializeListingUpload(user.id, storeId, listingId, body);
  }

  @Post("stores/:storeId/listings/:listingId/media/finalize")
  finalizeListingMedia(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
    @Body() body: FinalizeMediaUploadDto,
  ) {
    return this.media.finalizeListingUpload(user.id, storeId, listingId, body);
  }

  @Get("stores/:storeId/listings/:listingId/media")
  listListingMedia(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
  ) {
    return this.media.listListingMedia(user.id, storeId, listingId);
  }

  @Delete("stores/:storeId/listings/:listingId/media/:mediaId")
  removeListingMedia(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
    @Param("mediaId") mediaId: string,
  ) {
    return this.media.removeListingMedia(user.id, storeId, listingId, mediaId);
  }

  @Put("stores/:storeId/listings/:listingId/media/order")
  reorderListingMedia(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
    @Body() body: ReorderMediaDto,
  ) {
    return this.media.reorderListingMedia(user.id, storeId, listingId, body);
  }

  @Put("stores/:storeId/listings/:listingId/media/:mediaId/primary")
  setListingPrimary(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
    @Param("mediaId") mediaId: string,
  ) {
    return this.media.setListingPrimary(user.id, storeId, listingId, mediaId);
  }

  @Patch("stores/:storeId/listings/:listingId")
  updateListing(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
    @Body() body: UpdateListingDto,
  ) {
    return this.listings.update(user.id, storeId, listingId, body);
  }

  @Post("stores/:storeId/listings/:listingId/variants")
  createListingVariant(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
    @Body() body: CreateListingVariantDto,
  ) {
    return this.listings.createVariant(user.id, storeId, listingId, body);
  }

  @Get("stores/:storeId/listings/:listingId/variants")
  listListingVariants(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
  ) {
    return this.listings.listVariants(user.id, storeId, listingId);
  }

  @Patch("stores/:storeId/listings/:listingId/variants/:variantId")
  updateListingVariant(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("listingId") listingId: string,
    @Param("variantId") variantId: string,
    @Body() body: UpdateListingVariantDto,
  ) {
    return this.listings.updateVariant(user.id, storeId, listingId, variantId, body);
  }

  @Get("stores/:storeId/orders")
  listOrders(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
    @Query("status") status?: string,
    @Query("search") search?: string,
  ) {
    return this.orders.list(user.id, storeId, { page, pageSize, status, search });
  }

  @Get("orders/:vendorOrderId")
  getOrderById(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("vendorOrderId") vendorOrderId: string,
  ) {
    return this.orders.detailForUser(user.id, vendorOrderId);
  }

  @Get("stores/:storeId/orders/:vendorOrderId")
  getOrder(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("vendorOrderId") vendorOrderId: string,
  ) {
    return this.orders.detail(user.id, storeId, vendorOrderId);
  }

  @Post("stores/:storeId/orders/:vendorOrderId/process")
  processOrder(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("vendorOrderId") vendorOrderId: string,
  ) {
    return this.orders.beginProcessing(user.id, storeId, vendorOrderId);
  }

  @Post("stores/:storeId/orders/:vendorOrderId/ready-for-dispatch")
  readyOrder(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("vendorOrderId") vendorOrderId: string,
  ) {
    return this.orders.readyForDispatch(user.id, storeId, vendorOrderId);
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiQuery, ApiTags } from "@nestjs/swagger";
import { CatalogueService } from "./catalogue.service.js";
import { PublicCatalogueService } from "./public-catalogue.service.js";
import {
  ProductDiscoveryQueryDto,
  PublicBrandQueryDto,
} from "./dto/discovery.dto.js";
import { AccessAuthGuard } from "../identity/security/access-auth.guard.js";
import { AuthenticatedPrincipalGuard, type AuthenticatedPrincipal } from "../identity/security/authenticated-principal.guard.js";
import { PermissionGuard } from "../identity/security/permission.guard.js";
import { RequirePermission } from "../identity/security/permission.decorator.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import type {
  CataloguePaginationDto,
  ConfigureCategoryAttributeDto,
  ConfigureCategoryVariationDto,
  CreateAttributeDto,
  CreateAttributeOptionDto,
  CreateBrandDto,
  CreateCatalogProductDto,
  CreateCatalogProductVariantDto,
  CreateCategoryDto,
  CreateVariationDto,
  CreateVariationOptionDto,
  UpdateAttributeDto,
  UpdateAttributeOptionDto,
  UpdateBrandDto,
  UpdateCatalogProductDto,
  UpdateCatalogProductVariantDto,
  UpdateCategoryDto,
  UpdateVariationDto,
  UpdateVariationOptionDto,
  ModerationActionDto,
} from "./dto/catalogue.dto.js";
import type { FinalizeMediaUploadDto, InitializeMediaUploadDto, ReorderMediaDto } from "./dto/media.dto.js";
import { CatalogueMediaService } from "./media.service.js";

@ApiTags("catalogue")
@Controller("catalogue")
export class PublicCatalogueController {
  constructor(
    private readonly catalogue: CatalogueService,
    private readonly publicCatalogue: PublicCatalogueService,
  ) {}

  @Get("categories")
  categories() {
    return this.catalogue.publicCategoryTree();
  }

  @Get("categories/:slug")
  category(@Param("slug") slug: string) {
    return this.catalogue.publicCategoryBySlug(slug);
  }

  @Get("categories/:slug/products")
  categoryProducts(
    @Param("slug") slug: string,
    @Query() query: ProductDiscoveryQueryDto,
  ) {
    return this.publicCatalogue.listProducts(query, { category: slug });
  }

  @Get("categories/:slug/attributes")
  categoryAttributes(@Param("slug") slug: string) {
    return this.catalogue.publicCategoryAttributes(slug);
  }

  @Get("brands")
  brands(@Query() query: PublicBrandQueryDto) {
    return this.catalogue.publicBrands(query.page, query.limit, query.search);
  }

  @Get("brands/:slug/products")
  brandProducts(
    @Param("slug") slug: string,
    @Query() query: ProductDiscoveryQueryDto,
  ) {
    return this.publicCatalogue.listProducts(query, { brand: slug });
  }

  @Get("brands/:slug")
  brand(@Param("slug") slug: string) {
    return this.catalogue.publicBrandBySlug(slug);
  }

  @Get("products")
  products(@Query() query: ProductDiscoveryQueryDto) {
    return this.publicCatalogue.listProducts(query);
  }

  @ApiQuery({ name: "q", required: true, type: String, maxLength: 100 })
  @Get("search")
  search(@Query() query: ProductDiscoveryQueryDto) {
    return this.publicCatalogue.searchProducts(query);
  }

  @Get("products/:slug")
  product(@Param("slug") slug: string) {
    return this.publicCatalogue.getProductBySlug(slug);
  }

  @Get("categories/:slug/variations")
  categoryVariations(@Param("slug") slug: string) {
    return this.catalogue.publicCategoryBySlug(slug).then((category) =>
      this.catalogue.listCategoryVariations(category.id, true),
    );
  }
}

@ApiTags("marketplace")
@Controller("marketplace")
export class PublicMarketplaceController {
  constructor(
    private readonly catalogue: CatalogueService,
    private readonly publicCatalogue: PublicCatalogueService,
  ) {}

  @Get("home")
  async home(@Query() query: ProductDiscoveryQueryDto) {
    const [categories, products] = await Promise.all([
      this.catalogue.publicCategoryTree(),
      this.publicCatalogue.listProducts(query),
    ]);
    return { categories, products };
  }
}

@ApiTags("administration")
@ApiBearerAuth()
@Controller("admin/catalogue")
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard, PermissionGuard)
export class AdminCatalogueController {
  constructor(
    private readonly catalogue: CatalogueService,
    private readonly media: CatalogueMediaService,
  ) {}

  @Post("categories")
  @RequirePermission("CATALOGUE_MANAGE")
  createCategory(@RequestUser() user: AuthenticatedPrincipal, @Body() body: CreateCategoryDto) {
    return this.catalogue.createCategory(user.id, body);
  }

  @Get("categories")
  @RequirePermission("CATALOGUE_MANAGE")
  listCategories(
    @Query() pagination: CataloguePaginationDto,
    @Query("status") status?: string,
    @Query("parentId") parentId?: string,
    @Query("search") search?: string,
  ) {
    return this.catalogue.listCategories(pagination.page, pagination.limit, status, parentId, search);
  }

  @Get("categories/:id")
  @RequirePermission("CATALOGUE_MANAGE")
  getCategory(@Param("id") id: string) {
    return this.catalogue.getCategory(id);
  }

  @Patch("categories/:id")
  @RequirePermission("CATALOGUE_MANAGE")
  updateCategory(@RequestUser() user: AuthenticatedPrincipal, @Param("id") id: string, @Body() body: UpdateCategoryDto) {
    return this.catalogue.updateCategory(user.id, id, body);
  }

  @Delete("categories/:id")
  @RequirePermission("CATALOGUE_MANAGE")
  deleteCategory(@RequestUser() user: AuthenticatedPrincipal, @Param("id") id: string) {
    return this.catalogue.deleteCategory(user.id, id);
  }

  @Put("categories/:categoryId/attributes")
  @RequirePermission("CATALOGUE_MANAGE")
  configureCategoryAttribute(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("categoryId") categoryId: string,
    @Body() body: ConfigureCategoryAttributeDto,
  ) {
    return this.catalogue.configureCategoryAttribute(user.id, categoryId, body);
  }

  @Get("categories/:categoryId/attributes")
  @RequirePermission("CATALOGUE_MANAGE")
  listCategoryAttributes(@Param("categoryId") categoryId: string) {
    return this.catalogue.listCategoryAttributes(categoryId);
  }

  @Delete("categories/:categoryId/attributes/:attributeId")
  @RequirePermission("CATALOGUE_MANAGE")
  removeCategoryAttribute(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("categoryId") categoryId: string,
    @Param("attributeId") attributeId: string,
  ) {
    return this.catalogue.removeCategoryAttribute(user.id, categoryId, attributeId);
  }

  @Put("categories/:categoryId/variations")
  @RequirePermission("CATALOGUE_MANAGE")
  configureCategoryVariation(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("categoryId") categoryId: string,
    @Body() body: ConfigureCategoryVariationDto,
  ) {
    return this.catalogue.configureCategoryVariation(user.id, categoryId, body);
  }

  @Get("categories/:categoryId/variations")
  @RequirePermission("CATALOGUE_MANAGE")
  listCategoryVariations(@Param("categoryId") categoryId: string) {
    return this.catalogue.listCategoryVariations(categoryId);
  }

  @Delete("categories/:categoryId/variations/:variationId")
  @RequirePermission("CATALOGUE_MANAGE")
  removeCategoryVariation(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("categoryId") categoryId: string,
    @Param("variationId") variationId: string,
  ) {
    return this.catalogue.removeCategoryVariation(user.id, categoryId, variationId);
  }

  @Post("brands")
  @RequirePermission("CATALOGUE_MANAGE")
  createBrand(@RequestUser() user: AuthenticatedPrincipal, @Body() body: CreateBrandDto) {
    return this.catalogue.createBrand(user.id, body);
  }

  @Get("brands")
  @RequirePermission("CATALOGUE_MANAGE")
  listBrands(@Query() pagination: CataloguePaginationDto, @Query("status") status?: string, @Query("search") search?: string) {
    return this.catalogue.listBrands(pagination.page, pagination.limit, status, search);
  }

  @Get("brands/:id")
  @RequirePermission("CATALOGUE_MANAGE")
  getBrand(@Param("id") id: string) {
    return this.catalogue.getBrand(id);
  }

  @Patch("brands/:id")
  @RequirePermission("CATALOGUE_MANAGE")
  updateBrand(@RequestUser() user: AuthenticatedPrincipal, @Param("id") id: string, @Body() body: UpdateBrandDto) {
    return this.catalogue.updateBrand(user.id, id, body);
  }

  @Post("attributes")
  @RequirePermission("CATALOGUE_MANAGE")
  createAttribute(@RequestUser() user: AuthenticatedPrincipal, @Body() body: CreateAttributeDto) {
    return this.catalogue.createAttribute(user.id, body);
  }

  @Get("attributes")
  @RequirePermission("CATALOGUE_MANAGE")
  listAttributes(@Query() pagination: CataloguePaginationDto, @Query("status") status?: string, @Query("search") search?: string) {
    return this.catalogue.listAttributes(pagination.page, pagination.limit, status, search);
  }

  @Get("attributes/:id")
  @RequirePermission("CATALOGUE_MANAGE")
  getAttribute(@Param("id") id: string) {
    return this.catalogue.getAttribute(id);
  }

  @Patch("attributes/:id")
  @RequirePermission("CATALOGUE_MANAGE")
  updateAttribute(@RequestUser() user: AuthenticatedPrincipal, @Param("id") id: string, @Body() body: UpdateAttributeDto) {
    return this.catalogue.updateAttribute(user.id, id, body);
  }

  @Get("attributes/:attributeId/options")
  @RequirePermission("CATALOGUE_MANAGE")
  listAttributeOptions(@Param("attributeId") attributeId: string) {
    return this.catalogue.listAttributeOptions(attributeId);
  }

  @Post("attributes/:attributeId/options")
  @RequirePermission("CATALOGUE_MANAGE")
  createAttributeOption(@RequestUser() user: AuthenticatedPrincipal, @Param("attributeId") attributeId: string, @Body() body: CreateAttributeOptionDto) {
    return this.catalogue.createAttributeOption(user.id, attributeId, body);
  }

  @Patch("attributes/:attributeId/options/:optionId")
  @RequirePermission("CATALOGUE_MANAGE")
  updateAttributeOption(@RequestUser() user: AuthenticatedPrincipal, @Param("attributeId") attributeId: string, @Param("optionId") optionId: string, @Body() body: UpdateAttributeOptionDto) {
    return this.catalogue.updateAttributeOption(user.id, attributeId, optionId, body);
  }

  @Delete("attributes/:attributeId/options/:optionId")
  @RequirePermission("CATALOGUE_MANAGE")
  deleteAttributeOption(@RequestUser() user: AuthenticatedPrincipal, @Param("attributeId") attributeId: string, @Param("optionId") optionId: string) {
    return this.catalogue.deleteAttributeOption(user.id, attributeId, optionId);
  }

  @Post("variations")
  @RequirePermission("CATALOGUE_MANAGE")
  createVariation(@RequestUser() user: AuthenticatedPrincipal, @Body() body: CreateVariationDto) {
    return this.catalogue.createVariation(user.id, body);
  }

  @Get("variations")
  @RequirePermission("CATALOGUE_MANAGE")
  listVariations(@Query() pagination: CataloguePaginationDto, @Query("status") status?: string, @Query("search") search?: string) {
    return this.catalogue.listVariations(pagination.page, pagination.limit, status, search);
  }

  @Get("variations/:id")
  @RequirePermission("CATALOGUE_MANAGE")
  getVariation(@Param("id") id: string) {
    return this.catalogue.getVariation(id);
  }

  @Patch("variations/:id")
  @RequirePermission("CATALOGUE_MANAGE")
  updateVariation(@RequestUser() user: AuthenticatedPrincipal, @Param("id") id: string, @Body() body: UpdateVariationDto) {
    return this.catalogue.updateVariation(user.id, id, body);
  }

  @Get("variations/:variationId/options")
  @RequirePermission("CATALOGUE_MANAGE")
  listVariationOptions(@Param("variationId") variationId: string) {
    return this.catalogue.listVariationOptions(variationId);
  }

  @Post("variations/:variationId/options")
  @RequirePermission("CATALOGUE_MANAGE")
  createVariationOption(@RequestUser() user: AuthenticatedPrincipal, @Param("variationId") variationId: string, @Body() body: CreateVariationOptionDto) {
    return this.catalogue.createVariationOption(user.id, variationId, body);
  }

  @Patch("variations/:variationId/options/:optionId")
  @RequirePermission("CATALOGUE_MANAGE")
  updateVariationOption(@RequestUser() user: AuthenticatedPrincipal, @Param("variationId") variationId: string, @Param("optionId") optionId: string, @Body() body: UpdateVariationOptionDto) {
    return this.catalogue.updateVariationOption(user.id, variationId, optionId, body);
  }

  @Delete("variations/:variationId/options/:optionId")
  @RequirePermission("CATALOGUE_MANAGE")
  deleteVariationOption(@RequestUser() user: AuthenticatedPrincipal, @Param("variationId") variationId: string, @Param("optionId") optionId: string) {
    return this.catalogue.deleteVariationOption(user.id, variationId, optionId);
  }

  @Post("products")
  @RequirePermission("CATALOGUE_MANAGE")
  createCatalogProduct(@RequestUser() user: AuthenticatedPrincipal, @Body() body: CreateCatalogProductDto) {
    return this.catalogue.createCatalogProduct(user.id, body);
  }

  @Get("products")
  @RequirePermission("CATALOGUE_MANAGE")
  listCatalogProducts(
    @Query() pagination: CataloguePaginationDto,
    @Query("search") search?: string,
    @Query("categoryId") categoryId?: string,
    @Query("brandId") brandId?: string,
    @Query("moderationStatus") moderationStatus?: string,
    @Query("publicationStatus") publicationStatus?: string,
    @Query("sort") sort?: string,
  ) {
    return this.catalogue.listCatalogProducts(pagination.page, pagination.limit, {
      search,
      categoryId,
      brandId,
      moderationStatus,
      publicationStatus,
      sort,
    });
  }

  @Get("moderation/products")
  @RequirePermission("CATALOGUE_MANAGE")
  moderationProductQueue(
    @Query() pagination: CataloguePaginationDto,
    @Query("search") search?: string,
    @Query("categoryId") categoryId?: string,
    @Query("moderationStatus") moderationStatus?: string,
  ) {
    return this.catalogue.moderationQueue(pagination.page, pagination.limit, search, categoryId, moderationStatus);
  }

  @Get("moderation/products/:productId")
  @RequirePermission("CATALOGUE_MANAGE")
  moderationProductDetail(@Param("productId") productId: string) {
    return this.catalogue.moderationDetail(productId);
  }

  @Post("products/:productId/submit")
  @RequirePermission("CATALOGUE_MANAGE")
  submitCatalogProduct(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
  ) {
    return this.catalogue.submitCatalogProduct(user.id, productId);
  }

  @Post("products/:productId/moderation/approve")
  @RequirePermission("CATALOGUE_MANAGE")
  approveCatalogProduct(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Body() body: ModerationActionDto,
  ) {
    return this.catalogue.moderateCatalogProduct(user.id, productId, "APPROVE", body.reason);
  }

  @Post("products/:productId/moderation/reject")
  @RequirePermission("CATALOGUE_MANAGE")
  rejectCatalogProduct(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Body() body: ModerationActionDto,
  ) {
    return this.catalogue.moderateCatalogProduct(user.id, productId, "REJECT", body.reason);
  }

  @Post("products/:productId/moderation/request-correction")
  @RequirePermission("CATALOGUE_MANAGE")
  returnCatalogProductForCorrection(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Body() body: ModerationActionDto,
  ) {
    return this.catalogue.moderateCatalogProduct(user.id, productId, "REQUEST_CORRECTION", body.reason);
  }

  @Post("products/:productId/moderation/suspend")
  @RequirePermission("CATALOGUE_MANAGE")
  suspendCatalogProduct(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Body() body: ModerationActionDto,
  ) {
    return this.catalogue.moderateCatalogProduct(user.id, productId, "SUSPEND", body.reason);
  }

  @Post("products/:productId/moderation/reinstate")
  @RequirePermission("CATALOGUE_MANAGE")
  reinstateCatalogProduct(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Body() body: ModerationActionDto,
  ) {
    return this.catalogue.moderateCatalogProduct(user.id, productId, "REINSTATE", body.reason);
  }

  @Get("products/:productId")
  @RequirePermission("CATALOGUE_MANAGE")
  getCatalogProduct(@Param("productId") productId: string) {
    return this.catalogue.getCatalogProduct(productId);
  }

  @Patch("products/:productId")
  @RequirePermission("CATALOGUE_MANAGE")
  updateCatalogProduct(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Body() body: UpdateCatalogProductDto,
  ) {
    return this.catalogue.updateCatalogProduct(user.id, productId, body);
  }

  @Post("products/:productId/media/uploads")
  @RequirePermission("CATALOGUE_MANAGE")
  initializeProductMedia(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Body() body: InitializeMediaUploadDto,
  ) {
    return this.media.initializeProductUpload(user.id, productId, body);
  }

  @Post("products/:productId/media/finalize")
  @RequirePermission("CATALOGUE_MANAGE")
  finalizeProductMedia(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Body() body: FinalizeMediaUploadDto,
  ) {
    return this.media.finalizeProductUpload(user.id, productId, body);
  }

  @Get("products/:productId/media")
  @RequirePermission("CATALOGUE_MANAGE")
  listProductMedia(@Param("productId") productId: string) {
    return this.media.listProductMedia(productId);
  }

  @Delete("products/:productId/media/:mediaId")
  @RequirePermission("CATALOGUE_MANAGE")
  removeProductMedia(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Param("mediaId") mediaId: string,
  ) {
    return this.media.removeProductMedia(user.id, productId, mediaId);
  }

  @Put("products/:productId/media/order")
  @RequirePermission("CATALOGUE_MANAGE")
  reorderProductMedia(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Body() body: ReorderMediaDto,
  ) {
    return this.media.reorderProductMedia(user.id, productId, body);
  }

  @Put("products/:productId/media/:mediaId/primary")
  @RequirePermission("CATALOGUE_MANAGE")
  setProductPrimary(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Param("mediaId") mediaId: string,
  ) {
    return this.media.setProductPrimary(user.id, productId, mediaId);
  }

  @Post("products/:productId/variants")
  @RequirePermission("CATALOGUE_MANAGE")
  createCatalogVariant(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Body() body: CreateCatalogProductVariantDto,
  ) {
    return this.catalogue.createCatalogVariant(user.id, productId, body);
  }

  @Get("products/:productId/variants")
  @RequirePermission("CATALOGUE_MANAGE")
  listCatalogVariants(@Param("productId") productId: string) {
    return this.catalogue.listCatalogVariants(productId);
  }

  @Get("products/:productId/variants/:variantId")
  @RequirePermission("CATALOGUE_MANAGE")
  getCatalogVariant(@Param("productId") productId: string, @Param("variantId") variantId: string) {
    return this.catalogue.getCatalogVariant(productId, variantId);
  }

  @Patch("products/:productId/variants/:variantId")
  @RequirePermission("CATALOGUE_MANAGE")
  updateCatalogVariant(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Param("variantId") variantId: string,
    @Body() body: UpdateCatalogProductVariantDto,
  ) {
    return this.catalogue.updateCatalogVariant(user.id, productId, variantId, body);
  }

  @Delete("products/:productId/variants/:variantId")
  @RequirePermission("CATALOGUE_MANAGE")
  deleteCatalogVariant(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("productId") productId: string,
    @Param("variantId") variantId: string,
  ) {
    return this.catalogue.deleteCatalogVariant(user.id, productId, variantId);
  }
}

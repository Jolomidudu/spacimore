import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  CatalogModerationStatus,
  EntityStatus,
  ListingModerationStatus,
  Prisma,
  StoreMembershipRole,
  StoreMembershipStatus,
  StoreStatus,
  VendorStatus,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import type {
  CreateListingDto,
  CreateListingVariantDto,
  UpdateListingDto,
  UpdateListingVariantDto,
} from "./dto/listing.dto.js";

const MAX_BIGINT = (1n << 63n) - 1n;

@Injectable()
export class ListingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  private parseKobo(value: string, field: string): bigint {
    if (!/^[1-9][0-9]*$/.test(value)) {
      throw new BadRequestException(`${field} must be a positive integer in kobo.`);
    }
    const parsed = BigInt(value);
    if (parsed > MAX_BIGINT) {
      throw new BadRequestException(`${field} is outside the safe database range.`);
    }
    return parsed;
  }

  private serialize<T>(value: T): T {
    if (typeof value === "bigint") return value.toString() as T;
    if (Array.isArray(value)) return value.map((item) => this.serialize(item)) as T;
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, this.serialize(item)]),
      ) as T;
    }
    return value;
  }

  private async requireStoreWrite(userId: string, storeId: string) {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      include: { vendor: true },
    });
    if (!store) throw new NotFoundException("Store not found.");
    if (store.vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException("The vendor is not approved.");
    }
    if (store.ownerUserId === userId) return store;

    const membership = await this.prisma.storeMembership.findUnique({
      where: { storeId_userId: { storeId, userId } },
      select: { status: true, role: true },
    });
    if (!membership ||
        membership.status !== StoreMembershipStatus.ACTIVE ||
        membership.role !== StoreMembershipRole.MANAGER) {
      throw new ForbiddenException(
        "Only the store owner or an active manager can manage listings.",
      );
    }
    return store;
  }

  private async requireOwnedListing(userId: string, storeId: string, listingId: string) {
    const store = await this.requireStoreWrite(userId, storeId);
    const listing = await this.prisma.productListing.findFirst({
      where: { id: listingId, storeId, vendorId: store.vendorId },
      include: { catalogProduct: true, variants: { include: { catalogVariant: true } } },
    });
    if (!listing) throw new NotFoundException("Listing not found.");
    return { store, listing };
  }

  async create(userId: string, storeId: string, input: CreateListingDto) {
    const store = await this.requireStoreWrite(userId, storeId);
    if (store.status !== StoreStatus.ACTIVE) {
      throw new ForbiddenException("Listings can only be created by active stores.");
    }
    const product = await this.prisma.catalogProduct.findUnique({
      where: { id: input.catalogProductId },
    });
    if (!product) throw new NotFoundException("Catalog product not found.");
    if (product.moderationStatus !== CatalogModerationStatus.APPROVED ||
        product.publicationStatus !== EntityStatus.ACTIVE ||
        !product.isSearchable) {
      throw new ConflictException("The catalog product is not eligible for listing.");
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const listing = await tx.productListing.create({
          data: {
            catalogProductId: product.id,
            vendorId: store.vendorId,
            storeId,
            titleOverride: input.titleOverride ?? null,
            shortDescription: input.shortDescription ?? null,
            description: input.description ?? null,
            moderationStatus: ListingModerationStatus.DRAFT,
            publicationStatus: EntityStatus.INACTIVE,
            isActive: false,
          },
          include: { catalogProduct: true, variants: true },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "VENDOR.LISTING_CREATED",
          targetType: "ProductListing",
          targetId: listing.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "ProductListing", storeId, catalogProductId: product.id },
        }, tx);
        return listing;
      });
      return this.serialize(created);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("A listing already exists for this store and catalog product.");
      }
      throw error;
    }
  }

  async list(userId: string, storeId: string, page: number, limit: number, status?: string, catalogProductId?: string, search?: string) {
    await this.requireStoreWrite(userId, storeId);
    const skip = (page - 1) * limit;
    const where: Prisma.ProductListingWhereInput = {
      storeId,
      ...(status ? { publicationStatus: status as EntityStatus } : {}),
      ...(catalogProductId ? { catalogProductId } : {}),
      ...(search ? { OR: [
        { titleOverride: { contains: search, mode: "insensitive" } },
        { catalogProduct: { name: { contains: search, mode: "insensitive" } } },
      ] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.productListing.findMany({
        where, skip, take: limit,
        orderBy: { createdAt: "desc" },
        include: { catalogProduct: true, variants: true },
      }),
      this.prisma.productListing.count({ where }),
    ]);
    return { items: this.serialize(items), total, page, limit };
  }

  async get(userId: string, storeId: string, listingId: string) {
    const { listing } = await this.requireOwnedListing(userId, storeId, listingId);
    return this.serialize(listing);
  }

  async update(userId: string, storeId: string, listingId: string, input: UpdateListingDto) {
    const { store, listing } = await this.requireOwnedListing(userId, storeId, listingId);
    if (listing.moderationStatus === ListingModerationStatus.ARCHIVED) {
      throw new ConflictException("An archived listing cannot be reactivated.");
    }
    if ((listing.moderationStatus === ListingModerationStatus.APPROVED ||
         listing.moderationStatus === ListingModerationStatus.SUSPENDED) &&
        (input.titleOverride !== undefined ||
         input.shortDescription !== undefined ||
         input.description !== undefined)) {
      throw new ConflictException("Approved or suspended listing content cannot be edited directly.");
    }
    if (input.publicationStatus === EntityStatus.ACTIVE) {
      if (store.status !== StoreStatus.ACTIVE) throw new ForbiddenException("The store is not active.");
      if (listing.catalogProduct.moderationStatus !== CatalogModerationStatus.APPROVED ||
          listing.catalogProduct.publicationStatus !== EntityStatus.ACTIVE ||
          !listing.catalogProduct.isSearchable) {
        throw new ConflictException("The canonical product is not eligible for publication.");
      }
      if (listing.moderationStatus !== ListingModerationStatus.APPROVED) {
        throw new ConflictException("Only approved listings may be published.");
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.productListing.update({
        where: { id: listingId },
        data: {
          ...(input.titleOverride !== undefined ? { titleOverride: input.titleOverride } : {}),
          ...(input.shortDescription !== undefined ? { shortDescription: input.shortDescription } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.publicationStatus ? {
            publicationStatus: input.publicationStatus,
            isActive: input.publicationStatus === EntityStatus.ACTIVE,
            ...(input.publicationStatus === EntityStatus.ACTIVE ? { publishedAt: new Date() } : {}),
            ...(input.publicationStatus === EntityStatus.ARCHIVED ? { archivedAt: new Date() } : {}),
            ...(input.publicationStatus === EntityStatus.SUSPENDED ? { suspendedAt: new Date() } : {}),
          } : {}),
        },
        include: { catalogProduct: true, variants: true },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: input.publicationStatus
          ? "VENDOR.LISTING_PUBLICATION_CHANGED"
          : "VENDOR.LISTING_UPDATED",
        targetType: "ProductListing",
        targetId: listingId,
        outcome: "SUCCESS",
        metadata: {
          resourceType: "ProductListing",
          storeId,
          moderationStatus: result.moderationStatus,
          publicationStatus: result.publicationStatus,
        },
      }, tx);
      return result;
    });
    return this.serialize(updated);
  }

  private validModerationTransition(current: ListingModerationStatus, next: ListingModerationStatus) {
    if (current === next) return true;
    if (current === ListingModerationStatus.DRAFT) {
      return next === ListingModerationStatus.SUBMITTED;
    }
    if (current === ListingModerationStatus.SUBMITTED) {
      return false;
    }
    if (current === ListingModerationStatus.REJECTED) {
      return next === ListingModerationStatus.DRAFT ||
        next === ListingModerationStatus.SUBMITTED;
    }
    if (current === ListingModerationStatus.APPROVED) {
      return false;
    }
    if (current === ListingModerationStatus.SUSPENDED) {
      return next === ListingModerationStatus.APPROVED ||
        next === ListingModerationStatus.ARCHIVED;
    }
    return false;
  }

  async createVariant(userId: string, storeId: string, listingId: string, input: CreateListingVariantDto) {
    const { listing } = await this.requireOwnedListing(userId, storeId, listingId);
    const basePrice = this.parseKobo(input.basePriceKobo, "basePriceKobo");
    const salePrice = input.salePriceKobo ? this.parseKobo(input.salePriceKobo, "salePriceKobo") : null;
    if (salePrice !== null && salePrice > basePrice) {
      throw new BadRequestException("salePriceKobo cannot exceed basePriceKobo.");
    }

    if (input.catalogVariantId) {
      const catalogVariant = await this.prisma.catalogProductVariant.findUnique({
        where: { id: input.catalogVariantId },
      });
      if (!catalogVariant ||
          catalogVariant.catalogProductId !== listing.catalogProductId ||
          catalogVariant.status !== EntityStatus.ACTIVE) {
        throw new BadRequestException("The catalog variant is invalid or inactive for this listing.");
      }
    }
    const existingSku = await this.prisma.listingVariant.findUnique({
      where: { storeId_vendorSku: { storeId, vendorSku: input.vendorSku } },
    });
    if (existingSku) throw new ConflictException("Vendor SKU already exists in this store.");
    const existingMapping = await this.prisma.listingVariant.findFirst({
      where: { listingId, catalogVariantId: input.catalogVariantId ?? null },
    });
    if (existingMapping) throw new ConflictException("This canonical variant is already mapped to the listing.");

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const variant = await tx.listingVariant.create({
          data: {
            listingId,
            storeId,
            vendorId: listing.vendorId,
            catalogVariantId: input.catalogVariantId ?? null,
            vendorSku: input.vendorSku,
            currency: "NGN",
            basePriceKobo: basePrice,
            salePriceKobo: salePrice,
            status: input.status ?? EntityStatus.ACTIVE,
          },
          include: { catalogVariant: true },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "VENDOR.LISTING_VARIANT_CREATED",
          targetType: "ListingVariant",
          targetId: variant.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "ListingVariant", storeId, listingId, vendorSku: input.vendorSku },
        }, tx);
        return variant;
      });
      return this.serialize(created);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("The SKU or canonical variant mapping already exists.");
      }
      throw error;
    }
  }

  async listVariants(userId: string, storeId: string, listingId: string) {
    await this.requireOwnedListing(userId, storeId, listingId);
    const items = await this.prisma.listingVariant.findMany({
      where: { listingId, storeId },
      orderBy: { createdAt: "asc" },
      include: { catalogVariant: true },
    });
    return this.serialize(items);
  }

  async updateVariant(userId: string, storeId: string, listingId: string, variantId: string, input: UpdateListingVariantDto) {
    const { listing } = await this.requireOwnedListing(userId, storeId, listingId);
    const variant = await this.prisma.listingVariant.findFirst({
      where: { id: variantId, listingId, storeId, vendorId: listing.vendorId },
    });
    if (!variant) throw new NotFoundException("Listing variant not found.");
    const basePrice = input.basePriceKobo ? this.parseKobo(input.basePriceKobo, "basePriceKobo") : undefined;
    const salePrice =
      input.salePriceKobo === null
        ? null
        : input.salePriceKobo
          ? this.parseKobo(input.salePriceKobo, "salePriceKobo")
          : undefined;

    if (input.catalogVariantId !== undefined) {
      if (input.catalogVariantId) {
        const catalogVariant = await this.prisma.catalogProductVariant.findUnique({ where: { id: input.catalogVariantId } });
        if (!catalogVariant ||
            catalogVariant.catalogProductId !== listing.catalogProductId ||
            catalogVariant.status !== EntityStatus.ACTIVE) {
          throw new BadRequestException("The catalog variant is invalid or inactive for this listing.");
        }
      }
      const mapping = await this.prisma.listingVariant.findFirst({
        where: { listingId, catalogVariantId: input.catalogVariantId || null, id: { not: variantId } },
      });
      if (mapping) throw new ConflictException("This canonical variant is already mapped to the listing.");
    }
    if (input.vendorSku && input.vendorSku !== variant.vendorSku) {
      const existing = await this.prisma.listingVariant.findUnique({
        where: { storeId_vendorSku: { storeId, vendorSku: input.vendorSku } },
      });
      if (existing) throw new ConflictException("Vendor SKU already exists in this store.");
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.listingVariant.update({
        where: { id: variantId },
        data: {
          ...(input.catalogVariantId !== undefined ? { catalogVariantId: input.catalogVariantId || null } : {}),
          ...(input.vendorSku !== undefined ? { vendorSku: input.vendorSku } : {}),
          ...(basePrice !== undefined ? { basePriceKobo: basePrice } : {}),
          ...(salePrice !== undefined ? { salePriceKobo: salePrice } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
        },
        include: { catalogVariant: true },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: "VENDOR.LISTING_VARIANT_UPDATED",
        targetType: "ListingVariant",
        targetId: variantId,
        outcome: "SUCCESS",
        metadata: {
          resourceType: "ListingVariant",
          storeId,
          listingId,
          ...(input.vendorSku !== undefined ? { vendorSkuChanged: true } : {}),
          ...(basePrice !== undefined || salePrice !== undefined ? { priceChanged: true } : {}),
        },
      }, tx);
      return result;
    });
    return this.serialize(updated);
  }

  async adminList(page: number, limit: number, filters: { storeId?: string; vendorId?: string; catalogProductId?: string; status?: string; search?: string }) {
    const skip = (page - 1) * limit;
    const where: Prisma.ProductListingWhereInput = {
      ...(filters.storeId ? { storeId: filters.storeId } : {}),
      ...(filters.vendorId ? { vendorId: filters.vendorId } : {}),
      ...(filters.catalogProductId ? { catalogProductId: filters.catalogProductId } : {}),
      ...(filters.status ? { publicationStatus: filters.status as EntityStatus } : {}),
      ...(filters.search ? { OR: [
        { titleOverride: { contains: filters.search, mode: "insensitive" } },
        { catalogProduct: { name: { contains: filters.search, mode: "insensitive" } } },
      ] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.productListing.findMany({
        where, skip, take: limit, orderBy: { createdAt: "desc" },
        include: { catalogProduct: true, variants: true, store: true, vendor: true },
      }),
      this.prisma.productListing.count({ where }),
    ]);
    return { items: this.serialize(items), total, page, limit };
  }

  async moderationQueue(page: number, limit: number, filters: {
    storeId?: string;
    vendorId?: string;
    catalogProductId?: string;
    moderationStatus?: string;
    search?: string;
  }) {
    const skip = (page - 1) * limit;
    const statuses = filters.moderationStatus
      ? [filters.moderationStatus as ListingModerationStatus]
      : [ListingModerationStatus.SUBMITTED];
    const where: Prisma.ProductListingWhereInput = {
      moderationStatus: { in: statuses },
      ...(filters.storeId ? { storeId: filters.storeId } : {}),
      ...(filters.vendorId ? { vendorId: filters.vendorId } : {}),
      ...(filters.catalogProductId ? { catalogProductId: filters.catalogProductId } : {}),
      ...(filters.search ? { OR: [
        { titleOverride: { contains: filters.search, mode: "insensitive" } },
        { description: { contains: filters.search, mode: "insensitive" } },
        { catalogProduct: { name: { contains: filters.search, mode: "insensitive" } } },
        { store: { name: { contains: filters.search, mode: "insensitive" } } },
      ] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.productListing.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          catalogProduct: { include: { category: true, brand: true, variants: true, media: true } },
          variants: { include: { catalogVariant: true } },
          store: true,
          vendor: true,
          media: true,
        },
      }),
      this.prisma.productListing.count({ where }),
    ]);
    return { items: this.serialize(items), total, page, limit };
  }

  async adminGet(listingId: string) {
    const listing = await this.prisma.productListing.findUnique({
      where: { id: listingId },
      include: {
        catalogProduct: { include: { category: true, brand: true, attributeValues: { include: { attribute: true, singleOption: true, multiOptions: { include: { option: true } } }, }, variants: { include: { optionValues: true } }, media: true } },
        variants: { include: { catalogVariant: true } },
        store: true,
        vendor: true,
        media: true,
      },
    });
    if (!listing) throw new NotFoundException("Listing not found.");
    const history = await this.prisma.auditLog.findMany({
      where: { targetType: "ProductListing", targetId: listingId },
      orderBy: { occurredAt: "desc" },
      take: 50,
      select: { id: true, action: true, outcome: true, occurredAt: true, actorUserId: true, metadata: true },
    });
    return this.serialize({ ...listing, moderationHistory: history });
  }

  async submitModeration(userId: string, storeId: string, listingId: string) {
    const { listing } = await this.requireOwnedListing(userId, storeId, listingId);
    if (listing.moderationStatus !== ListingModerationStatus.DRAFT &&
        listing.moderationStatus !== ListingModerationStatus.REJECTED) {
      throw new ConflictException("Only draft or rejected listings can be submitted.");
    }
    const store = await this.prisma.store.findUnique({ where: { id: storeId }, include: { vendor: true } });
    if (!store || store.status !== StoreStatus.ACTIVE || store.vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException("The store or vendor is not eligible.");
    }
    const product = listing.catalogProduct;
    if (product.moderationStatus !== CatalogModerationStatus.APPROVED ||
        product.publicationStatus !== EntityStatus.ACTIVE ||
        !product.isSearchable) {
      throw new ConflictException("The canonical product is not eligible.");
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.productListing.update({
        where: { id: listingId },
        data: { moderationStatus: ListingModerationStatus.SUBMITTED },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: "VENDOR.LISTING_SUBMITTED",
        targetType: "ProductListing",
        targetId: listingId,
        outcome: "SUCCESS",
        metadata: {
          resourceType: "ProductListing",
          storeId,
          previousModerationStatus: listing.moderationStatus,
          moderationStatus: ListingModerationStatus.SUBMITTED,
        },
      }, tx);
      return result;
    });
    return this.serialize(updated);
  }

  async moderateListing(
    userId: string,
    listingId: string,
    action: "APPROVE" | "REJECT" | "REQUEST_CORRECTION" | "SUSPEND" | "REINSTATE",
    reason?: string,
  ) {
    const listing = await this.prisma.productListing.findUnique({
      where: { id: listingId },
      include: { catalogProduct: true, store: { include: { vendor: true } } },
    });
    if (!listing) throw new NotFoundException("Listing not found.");
    const current = listing.moderationStatus;
    let next: ListingModerationStatus;
    let publication: EntityStatus | undefined;
    let auditAction: string;

    if (action === "APPROVE") {
      if (current !== ListingModerationStatus.SUBMITTED &&
          current !== ListingModerationStatus.SUSPENDED) {
        throw new ConflictException("Only submitted or suspended listings can be approved.");
      }
      if (listing.store.status !== StoreStatus.ACTIVE ||
          listing.store.vendor.status !== VendorStatus.APPROVED) {
        throw new ConflictException("The store or vendor is not eligible.");
      }
      if (listing.catalogProduct.moderationStatus !== CatalogModerationStatus.APPROVED ||
          listing.catalogProduct.publicationStatus !== EntityStatus.ACTIVE ||
          !listing.catalogProduct.isSearchable) {
        throw new ConflictException("The canonical product is not eligible.");
      }
      next = ListingModerationStatus.APPROVED;
      auditAction = "VENDOR.LISTING_APPROVED";
    } else if (action === "REJECT" || action === "REQUEST_CORRECTION") {
      if (current !== ListingModerationStatus.SUBMITTED) {
        throw new ConflictException("Only submitted listings can be rejected.");
      }
      if (!reason?.trim()) throw new BadRequestException("A moderation reason is required.");
      next = ListingModerationStatus.REJECTED;
      publication = EntityStatus.INACTIVE;
      auditAction = action === "REQUEST_CORRECTION"
        ? "VENDOR.LISTING_RETURNED_FOR_CORRECTION"
        : "VENDOR.LISTING_REJECTED";
    } else if (action === "SUSPEND") {
      if (current !== ListingModerationStatus.APPROVED) {
        throw new ConflictException("Only approved listings can be suspended.");
      }
      if (!reason?.trim()) throw new BadRequestException("A moderation reason is required.");
      next = ListingModerationStatus.SUSPENDED;
      publication = EntityStatus.SUSPENDED;
      auditAction = "VENDOR.LISTING_SUSPENDED";
    } else {
      if (current !== ListingModerationStatus.SUSPENDED) {
        throw new ConflictException("Only suspended listings can be reinstated.");
      }
      if (listing.store.status !== StoreStatus.ACTIVE ||
          listing.store.vendor.status !== VendorStatus.APPROVED ||
          listing.catalogProduct.moderationStatus !== CatalogModerationStatus.APPROVED ||
          listing.catalogProduct.publicationStatus !== EntityStatus.ACTIVE ||
          !listing.catalogProduct.isSearchable) {
        throw new ConflictException("The listing cannot be reinstated under current eligibility rules.");
      }
      next = ListingModerationStatus.APPROVED;
      publication = EntityStatus.INACTIVE;
      auditAction = "VENDOR.LISTING_REINSTATED";
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.productListing.update({
        where: { id: listingId },
        data: {
          moderationStatus: next,
          ...(publication ? {
            publicationStatus: publication,
            isActive: false,
            ...(publication === EntityStatus.SUSPENDED ? { suspendedAt: new Date() } : {}),
          } : {}),
          ...(next === ListingModerationStatus.SUSPENDED ? { suspendedAt: new Date() } : {}),
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: auditAction,
        targetType: "ProductListing",
        targetId: listingId,
        outcome: "SUCCESS",
        metadata: {
          resourceType: "ProductListing",
          storeId: listing.storeId,
          previousModerationStatus: current,
          moderationStatus: next,
          moderationAction: action,
          ...(publication ? { publicationStatus: publication } : {}),
          ...(reason?.trim() ? { moderationReason: reason.trim() } : {}),
        },
      }, tx);
      return result;
    });
    return this.serialize(updated);
  }

  async moderationStatusForVendor(userId: string, storeId: string, listingId: string) {
    const { listing } = await this.requireOwnedListing(userId, storeId, listingId);
    const feedback = await this.prisma.auditLog.findFirst({
      where: {
        targetType: "ProductListing",
        targetId: listingId,
        action: {
          in: [
            "VENDOR.LISTING_APPROVED",
            "VENDOR.LISTING_REJECTED",
            "VENDOR.LISTING_RETURNED_FOR_CORRECTION",
            "VENDOR.LISTING_SUSPENDED",
            "VENDOR.LISTING_REINSTATED",
          ],
        },
      },
      orderBy: { occurredAt: "desc" },
      select: { action: true, occurredAt: true, metadata: true },
    });
    const metadata = feedback?.metadata as Record<string, unknown> | null;
    return {
      listingId: listing.id,
      moderationStatus: listing.moderationStatus,
      publicationStatus: listing.publicationStatus,
      isActive: listing.isActive,
      feedback: feedback ? {
        action: feedback.action,
        occurredAt: feedback.occurredAt,
        reason: typeof metadata?.moderationReason === "string" ? metadata.moderationReason : null,
      } : null,
    };
  }

  async adminStatus(userId: string, listingId: string, status: EntityStatus) {
    const listing = await this.prisma.productListing.findUnique({
      where: { id: listingId },
      include: { catalogProduct: true, store: true, variants: true },
    });
    if (!listing) throw new NotFoundException("Listing not found.");
    if (status === EntityStatus.ACTIVE &&
        (listing.store.status !== StoreStatus.ACTIVE ||
         listing.catalogProduct.moderationStatus !== CatalogModerationStatus.APPROVED ||
         listing.catalogProduct.publicationStatus !== EntityStatus.ACTIVE ||
         listing.moderationStatus !== ListingModerationStatus.APPROVED)) {
      throw new ConflictException("The listing cannot be activated under current policies.");
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.productListing.update({
        where: { id: listingId },
        data: {
          publicationStatus: status,
          isActive: status === EntityStatus.ACTIVE,
          ...(status === EntityStatus.SUSPENDED ? { suspendedAt: new Date() } : {}),
          ...(status === EntityStatus.ARCHIVED ? { archivedAt: new Date() } : {}),
          ...(status === EntityStatus.ACTIVE ? { publishedAt: new Date() } : {}),
        },
        include: { variants: true },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: status === EntityStatus.SUSPENDED
          ? "VENDOR.LISTING_SUSPENDED"
          : status === EntityStatus.ACTIVE
            ? "VENDOR.LISTING_ACTIVATED"
            : "VENDOR.LISTING_STATUS_CHANGED",
        targetType: "ProductListing",
        targetId: listingId,
        outcome: "SUCCESS",
        metadata: { resourceType: "ProductListing", storeId: listing.storeId, publicationStatus: status },
      }, tx);
      return result;
    });
    return this.serialize(updated);
  }
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  AuditActorType,
  ListingModerationStatus,
  MediaModerationStatus,
  StoreMembershipRole,
  StoreMembershipStatus,
  VendorStatus,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import { R2StorageService } from "../storage/r2-storage.service.js";
import type { FinalizeMediaUploadDto, InitializeMediaUploadDto, ReorderMediaDto } from "./dto/media.dto.js";
import { SUPPORTED_IMAGE_MIME_TYPES } from "./dto/media.dto.js";

@Injectable()
export class CatalogueMediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
    private readonly storage: R2StorageService,
  ) {}

  private validateImage(input: InitializeMediaUploadDto) {
    if (!SUPPORTED_IMAGE_MIME_TYPES.includes(input.contentType)) {
      throw new BadRequestException("Only JPEG, PNG and WebP images are supported.");
    }
    if (input.byteSize > this.storage.getMaxUploadBytes()) {
      throw new BadRequestException("The image exceeds the maximum upload size.");
    }
  }

  private async requireCatalogVariant(productId: string, variantId?: string) {
    if (!variantId) return null;
    const variant = await this.prisma.catalogProductVariant.findFirst({
      where: { id: variantId, catalogProductId: productId },
    });
    if (!variant) throw new BadRequestException("The catalog variant is invalid for this product.");
    return variant;
  }

  async initializeProductUpload(actorId: string, productId: string, input: InitializeMediaUploadDto) {
    this.validateImage(input);
    const product = await this.prisma.catalogProduct.findUnique({ where: { id: productId } });
    if (!product) throw new NotFoundException("Catalog product not found.");
    await this.requireCatalogVariant(productId, input.variantId);
    const objectKey = `catalog-products/${productId}/${randomUUID()}.${input.contentType === "image/jpeg" ? "jpg" : input.contentType === "image/png" ? "png" : "webp"}`;
    const signed = await this.storage.createPresignedUploadUrl(objectKey, input.contentType);
    await this.audit.record({
      actorType: AuditActorType.USER,
      actorUserId: actorId,
      action: "CATALOGUE.MEDIA_UPLOAD_INITIALIZED",
      targetType: "CatalogProduct",
      targetId: productId,
      outcome: "SUCCESS",
      metadata: { resourceType: "CatalogProductMedia" },
    });
    return { objectKey, uploadUrl: signed.uploadUrl, expiresIn: signed.expiresIn, contentType: input.contentType, byteSize: input.byteSize, altText: input.altText ?? null, variantId: input.variantId ?? null, position: input.position ?? null, isPrimary: input.isPrimary ?? false };
  }

  async finalizeProductUpload(actorId: string, productId: string, input: FinalizeMediaUploadDto) {
    const prefix = `catalog-products/${productId}/`;
    if (!input.objectKey.startsWith(prefix) || input.objectKey.length > 1024) {
      throw new BadRequestException("The object key is invalid for this catalog product.");
    }
    const existing = await this.prisma.catalogProductMedia.findFirst({ where: { catalogProductId: productId, objectKey: input.objectKey } });
    if (existing) return existing;
    await this.requireCatalogVariant(productId, input.variantId);
    const object = await this.storage.inspectObject(input.objectKey);
    if (!object) throw new NotFoundException("The uploaded object was not found.");
    if (!object.contentType || !SUPPORTED_IMAGE_MIME_TYPES.includes(object.contentType as typeof SUPPORTED_IMAGE_MIME_TYPES[number])) {
      throw new ConflictException("The uploaded object has an unsupported content type.");
    }
    if (!object.byteSize || object.byteSize > this.storage.getMaxUploadBytes()) {
      throw new BadRequestException("The uploaded object is missing or exceeds the allowed size.");
    }
    const position = input.position ?? await this.prisma.catalogProductMedia.count({ where: { catalogProductId: productId } });
    const media = await this.prisma.$transaction(async (tx) => {
      if (input.isPrimary) await tx.catalogProductMedia.updateMany({ where: { catalogProductId: productId, isPrimary: true }, data: { isPrimary: false } });
      const created = await tx.catalogProductMedia.create({
        data: {
          catalogProductId: productId,
          variantId: input.variantId ?? null,
          mediaType: "IMAGE",
          objectKey: input.objectKey,
          contentType: object.contentType,
          byteSize: object.byteSize,
          checksum: object.checksum ?? null,
          altText: input.altText ?? null,
          position,
          isPrimary: input.isPrimary ?? false,
          moderationStatus: MediaModerationStatus.PENDING,
          uploadedByUserId: actorId,
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.MEDIA_FINALIZED",
        targetType: "CatalogProductMedia",
        targetId: created.id,
        outcome: "SUCCESS",
        metadata: { resourceType: "CatalogProductMedia" },
      }, tx);
      return created;
    });
    return { ...media, publicUrl: media.moderationStatus === MediaModerationStatus.APPROVED ? this.storage.getPublicUrl(media.objectKey) : null };
  }

  async listProductMedia(productId: string) {
    const product = await this.prisma.catalogProduct.findUnique({ where: { id: productId } });
    if (!product) throw new NotFoundException("Catalog product not found.");
    const items = await this.prisma.catalogProductMedia.findMany({
      where: { catalogProductId: productId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    });
    return items.map((media) => ({
      ...media,
      publicUrl: media.moderationStatus === MediaModerationStatus.APPROVED ? this.storage.getPublicUrl(media.objectKey) : null,
    }));
  }

  async removeProductMedia(actorId: string, productId: string, mediaId: string) {
    const media = await this.prisma.catalogProductMedia.findFirst({ where: { id: mediaId, catalogProductId: productId } });
    if (!media) throw new NotFoundException("Catalog product media not found.");
    await this.storage.deleteObject(media.objectKey);
    await this.prisma.$transaction(async (tx) => {
      await tx.catalogProductMedia.delete({ where: { id: mediaId } });
      if (media.isPrimary) {
        const replacement = await tx.catalogProductMedia.findFirst({
          where: { catalogProductId: productId, id: { not: mediaId } },
          orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        });
        if (replacement) await tx.catalogProductMedia.update({ where: { id: replacement.id }, data: { isPrimary: true } });
      }
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.MEDIA_REMOVED",
        targetType: "CatalogProductMedia",
        targetId: mediaId,
        outcome: "SUCCESS",
        metadata: { resourceType: "CatalogProductMedia" },
      }, tx);
    });
  }

  async reorderProductMedia(actorId: string, productId: string, input: ReorderMediaDto) {
    const ids = [...new Set(input.mediaIds)];
    if (ids.length !== input.mediaIds.length) throw new BadRequestException("Duplicate media IDs are not allowed.");
    await this.prisma.$transaction(async (tx) => {
      const items = await tx.catalogProductMedia.findMany({ where: { catalogProductId: productId, id: { in: ids } } });
      if (items.length !== ids.length) throw new BadRequestException("Every media ID must belong to the catalog product.");
      for (let index = 0; index < ids.length; index += 1) {
        await tx.catalogProductMedia.update({ where: { id: ids[index] }, data: { position: -(index + 1) } });
      }
      for (let index = 0; index < ids.length; index += 1) {
        await tx.catalogProductMedia.update({ where: { id: ids[index] }, data: { position: index } });
      }
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.MEDIA_REORDERED",
        targetType: "CatalogProduct",
        targetId: productId,
        outcome: "SUCCESS",
        metadata: { resourceType: "CatalogProductMedia" },
      }, tx);
    });
  }

  async setProductPrimary(actorId: string, productId: string, mediaId: string) {
    const media = await this.prisma.catalogProductMedia.findFirst({ where: { id: mediaId, catalogProductId: productId } });
    if (!media) throw new NotFoundException("Catalog product media not found.");
    await this.prisma.$transaction(async (tx) => {
      await tx.catalogProductMedia.updateMany({ where: { catalogProductId: productId, isPrimary: true }, data: { isPrimary: false } });
      await tx.catalogProductMedia.update({ where: { id: mediaId }, data: { isPrimary: true } });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.MEDIA_PRIMARY_CHANGED",
        targetType: "CatalogProductMedia",
        targetId: mediaId,
        outcome: "SUCCESS",
        metadata: { resourceType: "CatalogProductMedia" },
      }, tx);
    });
  }

  private async requireOwnedListing(userId: string, storeId: string, listingId: string) {
    const store = await this.prisma.store.findUnique({ where: { id: storeId }, include: { vendor: true } });
    if (!store) throw new NotFoundException("Store not found.");
    if (store.vendor.status !== VendorStatus.APPROVED) throw new ForbiddenException("The vendor is not approved.");
    if (store.ownerUserId !== userId) {
      const membership = await this.prisma.storeMembership.findUnique({
        where: { storeId_userId: { storeId, userId } },
        select: { status: true, role: true },
      });
      if (!membership || membership.status !== StoreMembershipStatus.ACTIVE || membership.role !== StoreMembershipRole.MANAGER) {
        throw new ForbiddenException("Only the store owner or an active manager can manage listing media.");
      }
    }
    const listing = await this.prisma.productListing.findFirst({ where: { id: listingId, storeId, vendorId: store.vendorId } });
    if (!listing) throw new NotFoundException("Listing not found.");
    if (listing.moderationStatus === ListingModerationStatus.ARCHIVED) {
      throw new ConflictException("Archived listings cannot manage media.");
    }
    return listing;
  }

  async initializeListingUpload(userId: string, storeId: string, listingId: string, input: InitializeMediaUploadDto) {
    this.validateImage(input);
    await this.requireOwnedListing(userId, storeId, listingId);
    if (input.variantId) throw new BadRequestException("Listing media does not support a canonical variant association.");
    const objectKey = `listing-media/${listingId}/${randomUUID()}.${input.contentType === "image/jpeg" ? "jpg" : input.contentType === "image/png" ? "png" : "webp"}`;
    const signed = await this.storage.createPresignedUploadUrl(objectKey, input.contentType);
    await this.audit.record({
      actorType: AuditActorType.USER,
      actorUserId: userId,
      action: "VENDOR.LISTING_MEDIA_UPLOAD_INITIALIZED",
      targetType: "ProductListing",
      targetId: listingId,
      outcome: "SUCCESS",
      metadata: { resourceType: "ListingMedia" },
    });
    return { objectKey, uploadUrl: signed.uploadUrl, expiresIn: signed.expiresIn, contentType: input.contentType, byteSize: input.byteSize, altText: input.altText ?? null, position: input.position ?? null, isPrimary: input.isPrimary ?? false };
  }

  async finalizeListingUpload(userId: string, storeId: string, listingId: string, input: FinalizeMediaUploadDto) {
    await this.requireOwnedListing(userId, storeId, listingId);
    const prefix = `listing-media/${listingId}/`;
    if (!input.objectKey.startsWith(prefix)) throw new BadRequestException("The object key is invalid for this listing.");
    const existing = await this.prisma.listingMedia.findFirst({ where: { listingId, objectKey: input.objectKey } });
    if (existing) return existing;
    if (input.variantId) throw new BadRequestException("Listing media does not support a canonical variant association.");
    const object = await this.storage.inspectObject(input.objectKey);
    if (!object) throw new NotFoundException("The uploaded object was not found.");
    if (!object.contentType || !SUPPORTED_IMAGE_MIME_TYPES.includes(object.contentType as typeof SUPPORTED_IMAGE_MIME_TYPES[number])) {
      throw new ConflictException("The uploaded object has an unsupported content type.");
    }
    if (!object.byteSize || object.byteSize > this.storage.getMaxUploadBytes()) throw new BadRequestException("The uploaded object is missing or exceeds the allowed size.");
    const position = input.position ?? await this.prisma.listingMedia.count({ where: { listingId } });
    const media = await this.prisma.$transaction(async (tx) => {
      if (input.isPrimary) await tx.listingMedia.updateMany({ where: { listingId, isPrimary: true }, data: { isPrimary: false } });
      const created = await tx.listingMedia.create({
        data: {
          listingId,
          mediaType: "IMAGE",
          objectKey: input.objectKey,
          contentType: object.contentType,
          byteSize: object.byteSize,
          checksum: object.checksum ?? null,
          altText: input.altText ?? null,
          position,
          isPrimary: input.isPrimary ?? false,
          moderationStatus: MediaModerationStatus.PENDING,
          uploadedByUserId: userId,
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: "VENDOR.LISTING_MEDIA_FINALIZED",
        targetType: "ListingMedia",
        targetId: created.id,
        outcome: "SUCCESS",
        metadata: { resourceType: "ListingMedia" },
      }, tx);
      return created;
    });
    return { ...media, publicUrl: media.moderationStatus === MediaModerationStatus.APPROVED ? this.storage.getPublicUrl(media.objectKey) : null };
  }

  async listListingMedia(userId: string, storeId: string, listingId: string) {
    await this.requireOwnedListing(userId, storeId, listingId);
    const items = await this.prisma.listingMedia.findMany({ where: { listingId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
    return items.map((media) => ({ ...media, publicUrl: media.moderationStatus === MediaModerationStatus.APPROVED ? this.storage.getPublicUrl(media.objectKey) : null }));
  }

  async removeListingMedia(userId: string, storeId: string, listingId: string, mediaId: string) {
    await this.requireOwnedListing(userId, storeId, listingId);
    const media = await this.prisma.listingMedia.findFirst({ where: { id: mediaId, listingId } });
    if (!media) throw new NotFoundException("Listing media not found.");
    await this.storage.deleteObject(media.objectKey);
    await this.prisma.$transaction(async (tx) => {
      await tx.listingMedia.delete({ where: { id: mediaId } });
      if (media.isPrimary) {
        const replacement = await tx.listingMedia.findFirst({ where: { listingId, id: { not: mediaId } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
        if (replacement) await tx.listingMedia.update({ where: { id: replacement.id }, data: { isPrimary: true } });
      }
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: "VENDOR.LISTING_MEDIA_REMOVED",
        targetType: "ListingMedia",
        targetId: mediaId,
        outcome: "SUCCESS",
        metadata: { resourceType: "ListingMedia" },
      }, tx);
    });
  }

  async reorderListingMedia(userId: string, storeId: string, listingId: string, input: ReorderMediaDto) {
    await this.requireOwnedListing(userId, storeId, listingId);
    const ids = [...new Set(input.mediaIds)];
    if (ids.length !== input.mediaIds.length) throw new BadRequestException("Duplicate media IDs are not allowed.");
    await this.prisma.$transaction(async (tx) => {
      const items = await tx.listingMedia.findMany({ where: { listingId, id: { in: ids } } });
      if (items.length !== ids.length) throw new BadRequestException("Every media ID must belong to the listing.");
      for (let index = 0; index < ids.length; index += 1) await tx.listingMedia.update({ where: { id: ids[index] }, data: { position: -(index + 1) } });
      for (let index = 0; index < ids.length; index += 1) await tx.listingMedia.update({ where: { id: ids[index] }, data: { position: index } });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: "VENDOR.LISTING_MEDIA_REORDERED",
        targetType: "ListingMedia",
        targetId: listingId,
        outcome: "SUCCESS",
        metadata: { resourceType: "ListingMedia" },
      }, tx);
    });
  }

  async setListingPrimary(userId: string, storeId: string, listingId: string, mediaId: string) {
    await this.requireOwnedListing(userId, storeId, listingId);
    const media = await this.prisma.listingMedia.findFirst({ where: { id: mediaId, listingId } });
    if (!media) throw new NotFoundException("Listing media not found.");
    await this.prisma.$transaction(async (tx) => {
      await tx.listingMedia.updateMany({ where: { listingId, isPrimary: true }, data: { isPrimary: false } });
      await tx.listingMedia.update({ where: { id: mediaId }, data: { isPrimary: true } });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: userId,
        action: "VENDOR.LISTING_MEDIA_PRIMARY_CHANGED",
        targetType: "ListingMedia",
        targetId: mediaId,
        outcome: "SUCCESS",
        metadata: { resourceType: "ListingMedia" },
      }, tx);
    });
  }
}

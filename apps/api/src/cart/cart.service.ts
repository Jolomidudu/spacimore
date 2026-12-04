import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  CatalogModerationStatus,
  EntityStatus,
  ListingModerationStatus,
  MediaModerationStatus,
  Prisma,
  StoreStatus,
  VendorStatus,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { R2StorageService } from "../storage/r2-storage.service.js";
import type {
  AddCartItemDto,
  SyncCartItemDto,
  UpdateCartItemDto,
  ValidateGuestCartDto,
} from "./dto/cart.dto.js";

interface EligibleVariant {
  id: string;
  storeId: string;
  vendorId: string;
  basePriceKobo: bigint;
  salePriceKobo: bigint | null;
  status: EntityStatus;
  currency: string;
  catalogVariantId: string | null;
  listing: {
    id: string;
    titleOverride: string | null;
    moderationStatus: ListingModerationStatus;
    publicationStatus: EntityStatus;
    isActive: boolean;
    catalogProduct: {
      id: string;
      name: string;
      slug: string;
      moderationStatus: CatalogModerationStatus;
      publicationStatus: EntityStatus;
      isSearchable: boolean;
      media: Array<{ objectKey: string; altText: string | null }>;
    };
    store: {
      id: string;
      name: string;
      slug: string;
      status: StoreStatus;
      vendorId: string;
      vendor: { status: VendorStatus };
    };
    vendor: { status: VendorStatus };
    media: Array<{ objectKey: string; altText: string | null }>;
  };
  catalogVariant: {
    id: string;
    status: EntityStatus;
    optionValues: Array<{
      variation: { code: string; name: string; status: string };
      option: { code: string; label: string; isActive: boolean };
    }>;
  } | null;
}

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: R2StorageService,
  ) {}

  async getCart(userId: string) {
    const cart = await this.ensureCart(userId);
    return this.buildPersistedCart(cart.id);
  }

  async addItem(userId: string, dto: AddCartItemDto) {
    const cart = await this.ensureCart(userId);
    const variant = await this.findVariant(dto.listingVariantId);
    if (!variant) throw new ConflictException("The selected offer is unavailable.");
    const existing = await this.prisma.cartItem.findFirst({
      where: { cartId: cart.id, listingVariantId: dto.listingVariantId },
    });
    const validation = await this.validateVariant(
      variant,
      (existing?.quantity ?? 0) + dto.quantity,
    );
    if (!validation.available || validation.issues.length > 0) {
      throw new ConflictException(validation.issues[0] ?? "This offer is unavailable.");
    }

    const currentPrice = this.currentPrice(variant);
    if (existing) {
      await this.prisma.cartItem.update({
        where: { id: existing.id },
        data: {
          quantity: existing.quantity + dto.quantity,
          priceSnapshotKobo: currentPrice,
        },
      });
    } else {
      await this.prisma.cartItem.create({
        data: {
          cartId: cart.id,
          listingVariantId: dto.listingVariantId,
          quantity: dto.quantity,
          priceSnapshotKobo: currentPrice,
        },
      });
    }

    return this.buildPersistedCart(cart.id);
  }

  async updateItem(userId: string, itemId: string, dto: UpdateCartItemDto) {
    const cart = await this.ensureCart(userId);
    const item = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cartId: cart.id },
    });
    if (!item) throw new NotFoundException("Cart item not found.");

    const variant = await this.findVariant(item.listingVariantId);
    if (!variant) throw new ConflictException("The selected offer is unavailable.");
    const validation = await this.validateVariant(variant, dto.quantity);
    if (!validation.available || validation.issues.length > 0) {
      throw new ConflictException(validation.issues[0] ?? "This offer is unavailable.");
    }

    await this.prisma.cartItem.update({
      where: { id: item.id },
      data: {
        quantity: dto.quantity,
        priceSnapshotKobo: this.currentPrice(variant),
      },
    });
    return this.buildPersistedCart(cart.id);
  }

  async removeItem(userId: string, itemId: string) {
    const cart = await this.ensureCart(userId);
    const deleted = await this.prisma.cartItem.deleteMany({
      where: { id: itemId, cartId: cart.id },
    });
    if (deleted.count !== 1) throw new NotFoundException("Cart item not found.");
    return this.buildPersistedCart(cart.id);
  }

  async clearCart(userId: string) {
    const cart = await this.ensureCart(userId);
    await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    return this.buildPersistedCart(cart.id);
  }

  async syncGuestCart(userId: string, items: SyncCartItemDto[]) {
    const cart = await this.ensureCart(userId);
    await this.prisma.$transaction(async (tx) => {
      for (const incoming of items) {
        const existing = await tx.cartItem.findFirst({
          where: { cartId: cart.id, listingVariantId: incoming.listingVariantId },
        });
        const variant = await this.findVariant(incoming.listingVariantId, tx);
        if (!variant) {
          throw new ConflictException("A guest cart item is no longer available.");
        }
        const quantity = (existing?.quantity ?? 0) + incoming.quantity;
        const validation = await this.validateVariant(variant, quantity, tx);
        const mergedQuantity = validation.availableQuantity
          ? Math.min(quantity, validation.availableQuantity)
          : quantity;
        const currentPrice = variant ? this.currentPrice(variant) : 0n;
        if (existing) {
          await tx.cartItem.update({
            where: { id: existing.id },
            data: { quantity: mergedQuantity, priceSnapshotKobo: currentPrice },
          });
        } else {
          await tx.cartItem.create({
            data: {
              cartId: cart.id,
              listingVariantId: incoming.listingVariantId,
              quantity: mergedQuantity,
              priceSnapshotKobo: currentPrice,
            },
          });
        }
      }
    });
    return this.buildPersistedCart(cart.id);
  }

  async validateGuestCart(dto: ValidateGuestCartDto) {
    const items = [];
    for (const incoming of dto.items) {
      const variant = await this.findVariant(incoming.listingVariantId);
      const validation = await this.validateVariant(variant, incoming.quantity);
      items.push(
        await this.serializeGuestLine(incoming.listingVariantId, incoming.quantity, variant, validation),
      );
    }
    return this.buildResponse("GUEST", items);
  }

  private async ensureCart(userId: string) {
    return this.prisma.cart.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
  }

  private async findVariant(
    listingVariantId: string,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<EligibleVariant | null> {
    return tx.listingVariant.findUnique({
      where: { id: listingVariantId },
      select: {
        id: true,
        storeId: true,
        vendorId: true,
        basePriceKobo: true,
        salePriceKobo: true,
        status: true,
        currency: true,
        catalogVariantId: true,
        listing: {
          select: {
            id: true,
            titleOverride: true,
            moderationStatus: true,
            publicationStatus: true,
            isActive: true,
            catalogProduct: {
              select: {
                id: true,
                name: true,
                slug: true,
                moderationStatus: true,
                publicationStatus: true,
                isSearchable: true,
                media: {
                  where: {
                    mediaType: "IMAGE",
                    moderationStatus: MediaModerationStatus.APPROVED,
                  },
                  orderBy: [{ isPrimary: "desc" }, { position: "asc" }],
                  take: 1,
                  select: { objectKey: true, altText: true },
                },
              },
            },
            store: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
                vendorId: true,
                vendor: { select: { status: true } },
              },
            },
            vendor: { select: { status: true } },
            media: {
              where: {
                mediaType: "IMAGE",
                moderationStatus: MediaModerationStatus.APPROVED,
              },
              orderBy: [{ isPrimary: "desc" }, { position: "asc" }],
              take: 1,
              select: { objectKey: true, altText: true },
            },
          },
        },
        catalogVariant: {
          select: {
            id: true,
            status: true,
            optionValues: {
              select: {
                variation: { select: { code: true, name: true, status: true } },
                option: { select: { code: true, label: true, isActive: true } },
              },
            },
          },
        },
      },
    }) as Promise<EligibleVariant | null>;
  }

  private async validateVariant(
    variant: EligibleVariant | null,
    quantity: number,
    tx: Prisma.TransactionClient = this.prisma,
  ) {
    if (!variant) {
      return { available: false, availableQuantity: 0, issues: ["The selected offer no longer exists."] };
    }
    const issues: string[] = [];
    const product = variant.listing.catalogProduct;
    const store = variant.listing.store;

    if (
      variant.status !== EntityStatus.ACTIVE ||
      variant.currency !== "NGN"
    ) issues.push("The selected offer is no longer eligible.");
    if (
      variant.listing.moderationStatus !== ListingModerationStatus.APPROVED ||
      variant.listing.publicationStatus !== EntityStatus.ACTIVE ||
      !variant.listing.isActive
    ) issues.push("The listing is no longer active.");
    if (
      product.moderationStatus !== CatalogModerationStatus.APPROVED ||
      product.publicationStatus !== EntityStatus.ACTIVE ||
      !product.isSearchable
    ) issues.push("The product is no longer available.");
    if (
      store.status !== StoreStatus.ACTIVE ||
      store.vendorId !== variant.vendorId ||
      store.vendor.status !== VendorStatus.APPROVED ||
      variant.listing.vendor.status !== VendorStatus.APPROVED
    ) issues.push("The selected store or vendor is unavailable.");
    if (
      variant.catalogVariant &&
      (
        variant.catalogVariant.status !== EntityStatus.ACTIVE ||
        variant.catalogVariant.optionValues.some(
          ({ variation, option }) =>
            variation.status !== "ACTIVE" || !option.isActive,
        )
      )
    ) issues.push("The selected variant is no longer available.");

    const stockRows = await tx.$queryRaw<Array<{ availableQuantity: bigint }>>(Prisma.sql`
      SELECT COALESCE(SUM(GREATEST(ib.on_hand_quantity - ib.reserved_quantity, 0)), 0) AS "availableQuantity"
      FROM inventory_balances ib
      JOIN inventory_locations il
        ON il.id = ib.inventory_location_id
       AND il.status = 'ACTIVE'
       AND il.store_id = ${variant.storeId}::uuid
      WHERE ib.listing_variant_id = ${variant.id}::uuid
    `);
    const availableQuantity = Number(stockRows[0]?.availableQuantity ?? 0n);
    if (availableQuantity < quantity) {
      issues.push(availableQuantity > 0
        ? `Only ${availableQuantity} item(s) are available.`
        : "This item is out of stock.");
    }
    return {
      available: issues.length === 0,
      availableQuantity,
      issues,
    };
  }

  private currentPrice(variant: EligibleVariant) {
    return variant.salePriceKobo ?? variant.basePriceKobo;
  }

  private async buildPersistedCart(cartId: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { id: cartId },
      include: { items: { orderBy: { createdAt: "asc" } } },
    });
    if (!cart) throw new NotFoundException("Cart not found.");
    const items = [];
    for (const item of cart.items) {
      const variant = await this.findVariant(item.listingVariantId);
      const validation = await this.validateVariant(variant, item.quantity);
      items.push(this.serializeLine(item.id, item.quantity, item.priceSnapshotKobo, variant, validation));
    }
    return this.buildResponse(cart.id, items);
  }

  private serializeLine(
    id: string,
    quantity: number,
    snapshotPrice: bigint,
    variant: EligibleVariant | null,
    validation: { available: boolean; availableQuantity: number; issues: string[] },
  ) {
    if (!variant) {
      return {
        id,
        listingVariantId: null,
        quantity,
        currentUnitPriceKobo: "0",
        lineTotalKobo: "0",
        priceChanged: false,
        availabilityStatus: "UNAVAILABLE",
        validationIssues: validation.issues,
        product: null,
        variant: null,
        store: null,
      };
    }
    const currentPrice = this.currentPrice(variant);
    const inStock = validation.availableQuantity > 0;
    return {
      id,
      listingVariantId: variant.id,
      quantity,
      currentUnitPriceKobo: currentPrice.toString(),
      lineTotalKobo: (currentPrice * BigInt(quantity)).toString(),
      priceChanged: snapshotPrice !== currentPrice,
      availabilityStatus: validation.available
        ? "AVAILABLE"
        : inStock
          ? "QUANTITY_UNAVAILABLE"
          : "OUT_OF_STOCK",
      validationIssues: validation.issues,
      product: {
        id: variant.listing.catalogProduct.id,
        name: variant.listing.catalogProduct.name,
        slug: variant.listing.catalogProduct.slug,
        imageUrl: this.lineImageUrl(variant),
      },
      variant: variant.catalogVariant
        ? {
          id: variant.catalogVariant.id,
          options: variant.catalogVariant.optionValues.map(({ variation, option }) => ({
            variation: { code: variation.code, name: variation.name },
            option: { code: option.code, label: option.label },
          })),
        }
        : null,
      store: {
        id: variant.listing.store.id,
        name: variant.listing.store.name,
        slug: variant.listing.store.slug,
      },
      listing: {
        id: variant.listing.id,
        title: variant.listing.titleOverride,
      },
    };
  }

  private async serializeGuestLine(
    listingVariantId: string,
    quantity: number,
    variant: EligibleVariant | null,
    validation: { available: boolean; availableQuantity: number; issues: string[] },
  ) {
    return this.serializeLine(
      listingVariantId,
      quantity,
      variant ? this.currentPrice(variant) : 0n,
      variant,
      validation,
    );
  }

  private lineImageUrl(variant: EligibleVariant) {
    const media =
      variant.listing.media[0] ??
      variant.listing.catalogProduct.media[0] ??
      null;
    return media ? this.storage.getPublicUrl(media.objectKey) : null;
  }

  private buildResponse(cartId: string, items: unknown[]) {
    const typedItems = items as Array<{
      quantity: number;
      availabilityStatus: string;
      currentUnitPriceKobo: string;
      lineTotalKobo: string;
    }>;
    const subtotal = typedItems.reduce((sum, item) =>
      item.availabilityStatus === "AVAILABLE"
        ? sum + BigInt(item.lineTotalKobo)
        : sum,
    0n);
    return {
      id: cartId,
      status: "ACTIVE",
      itemCount: typedItems.reduce((count, item) => count + item.quantity, 0),
      subtotalKobo: subtotal.toString(),
      items,
    };
  }
}

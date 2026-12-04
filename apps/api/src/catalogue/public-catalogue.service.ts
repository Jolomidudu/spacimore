import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AttributeDataType,
  AttributeStatus,
  BrandStatus,
  CatalogModerationStatus,
  CategoryStatus,
  EntityStatus,
  ListingModerationStatus,
  MediaModerationStatus,
  Prisma,
  StoreStatus,
  VendorStatus,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { R2StorageService } from "../storage/r2-storage.service.js";
import type { ProductDiscoveryQueryDto } from "./dto/discovery.dto.js";

function publicOfferCtes(productIds?: string[]) {
  const productFilter = productIds?.length
    ? Prisma.sql`AND pl.catalog_product_id IN (${Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`))})`
    : Prisma.empty;
  return Prisma.sql`
  WITH public_offer_rows AS (
    SELECT
      lv.id AS listing_variant_id,
      lv.store_id,
      pl.id AS listing_id,
      pl.catalog_product_id,
      lv.base_price_kobo,
      COALESCE(stock.available_quantity, 0) > 0 AS in_stock
    FROM listing_variants lv
    JOIN product_listings pl ON pl.id = lv.listing_id
    JOIN stores s ON s.id = pl.store_id
      AND s.vendor_id = pl.vendor_id
      AND s.status = 'ACTIVE'
    JOIN vendor_profiles v ON v.id = pl.vendor_id AND v.status = 'APPROVED'
    JOIN catalog_products cp ON cp.id = pl.catalog_product_id
      AND cp.moderation_status = 'APPROVED'
      AND cp.publication_status = 'ACTIVE'
      AND cp.is_searchable = TRUE
    JOIN categories c ON c.id = cp.category_id
      AND c.status = 'ACTIVE'
      AND c.is_visible = TRUE
    LEFT JOIN brands b ON b.id = cp.brand_id
    LEFT JOIN LATERAL (
      SELECT COALESCE(
        SUM(GREATEST(ib.on_hand_quantity - ib.reserved_quantity, 0)),
        0
      ) AS available_quantity
      FROM inventory_balances ib
      JOIN inventory_locations il ON il.id = ib.inventory_location_id
        AND il.status = 'ACTIVE'
        AND il.store_id = lv.store_id
      WHERE ib.listing_variant_id = lv.id
    ) stock ON TRUE
    WHERE lv.status = 'ACTIVE'
      AND lv.currency = 'NGN'
      AND pl.moderation_status = 'APPROVED'
      AND pl.publication_status = 'ACTIVE'
      AND pl.is_active = TRUE
      AND (lv.catalog_variant_id IS NULL OR EXISTS (
        SELECT 1
        FROM catalog_product_variants cv
        WHERE cv.id = lv.catalog_variant_id
          AND cv.status = 'ACTIVE'
          AND NOT EXISTS (
            SELECT 1
            FROM catalog_product_variant_options cvo
            JOIN variation_definitions vd ON vd.id = cvo.variation_id
            JOIN variation_options vo ON vo.id = cvo.option_id
            WHERE cvo.variant_id = cv.id
              AND (vd.status <> 'ACTIVE' OR vo.is_active = FALSE)
          )
      ))
      AND (cp.brand_id IS NULL OR b.status = 'ACTIVE')
      ${productFilter}
  ),
  public_offer_summary AS (
    SELECT
      catalog_product_id,
      MIN(base_price_kobo) AS minimum_price_kobo,
      MAX(base_price_kobo) AS maximum_price_kobo,
      BOOL_OR(in_stock) AS has_stock
    FROM public_offer_rows
    GROUP BY catalog_product_id
  )
`;
}

const SORT_SQL: Record<string, Prisma.Sql> = {
  newest: Prisma.sql`cp.published_at DESC NULLS LAST, cp.id DESC`,
  oldest: Prisma.sql`cp.published_at ASC NULLS LAST, cp.id ASC`,
  name_asc: Prisma.sql`cp.name ASC, cp.id ASC`,
  name_desc: Prisma.sql`cp.name DESC, cp.id DESC`,
  price_asc: Prisma.sql`os.minimum_price_kobo ASC NULLS LAST, cp.name ASC, cp.id ASC`,
  price_desc: Prisma.sql`os.minimum_price_kobo DESC NULLS LAST, cp.name ASC, cp.id ASC`,
};

interface ProductQueryRow {
  id: string;
  minimumPriceKobo: bigint | null;
  maximumPriceKobo: bigint | null;
  hasStock: boolean | null;
  variantCount: number;
  thumbnailObjectKey: string | null;
}

interface ProductSummaryRow {
  minimumPriceKobo: bigint | null;
  maximumPriceKobo: bigint | null;
  hasStock: boolean | null;
}

interface AttributeFilter {
  code: string;
  value: string;
  dataType: AttributeDataType;
}

@Injectable()
export class PublicCatalogueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: R2StorageService,
  ) {}

  async listProducts(
    query: ProductDiscoveryQueryDto,
    overrides: { category?: string; brand?: string } = {},
  ) {
    const search = (query.search ?? query.q)?.trim();
    const categorySlug = overrides.category ?? query.category;
    const brandSlug = overrides.brand ?? query.brand;
    const categoryIds = categorySlug
      ? await this.resolveCategoryIds(categorySlug, query.includeDescendants)
      : undefined;
    const brandId = brandSlug ? await this.resolveBrandId(brandSlug) : undefined;
    const priceRange = this.parsePriceRange(query.minPriceKobo, query.maxPriceKobo);
    const attributeFilters = await this.parseAttributeFilters(query.attribute ?? []);
    const clauses: Prisma.Sql[] = [];

    if (categoryIds) {
      clauses.push(Prisma.sql`cp.category_id IN (${Prisma.join(categoryIds.map((id) => Prisma.sql`${id}::uuid`))})`);
    }
    if (brandId) clauses.push(Prisma.sql`cp.brand_id = ${brandId}::uuid`);
    if (search) {
      clauses.push(Prisma.sql`
        POSITION(
          LOWER(${search})
          IN LOWER(CONCAT_WS(' ', cp.name, cp.short_description, cp.description))
        ) > 0
      `);
    }
    if (query.availability === "IN_STOCK") {
      clauses.push(Prisma.sql`COALESCE(os.has_stock, FALSE) = TRUE`);
    } else if (query.availability === "OUT_OF_STOCK") {
      clauses.push(Prisma.sql`COALESCE(os.has_stock, FALSE) = FALSE`);
    }
    if (priceRange.minimum !== undefined || priceRange.maximum !== undefined) {
      const offerPriceClauses: Prisma.Sql[] = [];
      if (priceRange.minimum !== undefined) {
        offerPriceClauses.push(Prisma.sql`por.base_price_kobo >= ${priceRange.minimum.toString()}::bigint`);
      }
      if (priceRange.maximum !== undefined) {
        offerPriceClauses.push(Prisma.sql`por.base_price_kobo <= ${priceRange.maximum.toString()}::bigint`);
      }
      clauses.push(Prisma.sql`
        EXISTS (
          SELECT 1 FROM public_offer_rows por
          WHERE por.catalog_product_id = cp.id
            AND ${Prisma.join(offerPriceClauses, " AND ")}
        )
      `);
    }
    for (const filter of attributeFilters) {
      clauses.push(this.attributeFilterSql(filter));
    }

    const where = clauses.length > 0
      ? Prisma.sql`AND ${Prisma.join(clauses, " AND ")}`
      : Prisma.empty;
    const sort = SORT_SQL[query.sort] ?? SORT_SQL.newest;
    const skip = (query.page - 1) * query.limit;
    const needsOfferSummaryForPaging =
      query.availability !== undefined ||
      priceRange.minimum !== undefined ||
      priceRange.maximum !== undefined ||
      query.sort === "price_asc" ||
      query.sort === "price_desc";
    let rows: ProductQueryRow[];
    let countRows: Array<{ total: bigint }>;
    if (needsOfferSummaryForPaging) {
      [rows, countRows] = await Promise.all([
        this.prisma.$queryRaw<ProductQueryRow[]>(Prisma.sql`
          ${publicOfferCtes()}
          SELECT
            cp.id,
            os.minimum_price_kobo AS "minimumPriceKobo",
            os.maximum_price_kobo AS "maximumPriceKobo",
            os.has_stock AS "hasStock",
            (
              SELECT COUNT(*)::int
              FROM catalog_product_variants cv
              WHERE cv.catalog_product_id = cp.id
                AND cv.status = 'ACTIVE'
                AND NOT EXISTS (
                  SELECT 1
                  FROM catalog_product_variant_options cvo
                  JOIN variation_definitions vd ON vd.id = cvo.variation_id
                  JOIN variation_options vo ON vo.id = cvo.option_id
                  WHERE cvo.variant_id = cv.id
                    AND (vd.status <> 'ACTIVE' OR vo.is_active = FALSE)
                )
            ) AS "variantCount",
            COALESCE(
              (
                SELECT cpm.object_key
                FROM catalog_product_media cpm
                WHERE cpm.catalog_product_id = cp.id
                  AND cpm.media_type = 'IMAGE'
                  AND cpm.moderation_status = 'APPROVED'
                ORDER BY cpm.is_primary DESC, cpm.position ASC, cpm.created_at ASC
                LIMIT 1
              ),
              (
                SELECT lm.object_key
                FROM public_offer_rows por
                JOIN listing_media lm ON lm.listing_id = por.listing_id
                WHERE por.catalog_product_id = cp.id
                  AND lm.media_type = 'IMAGE'
                  AND lm.moderation_status = 'APPROVED'
                ORDER BY lm.is_primary DESC, lm.position ASC, lm.created_at ASC
                LIMIT 1
              )
            ) AS "thumbnailObjectKey"
          FROM catalog_products cp
          JOIN categories c ON c.id = cp.category_id
            AND c.status = 'ACTIVE'
            AND c.is_visible = TRUE
          LEFT JOIN brands b ON b.id = cp.brand_id
          LEFT JOIN public_offer_summary os ON os.catalog_product_id = cp.id
          WHERE cp.moderation_status = 'APPROVED'
            AND cp.publication_status = 'ACTIVE'
            AND cp.is_searchable = TRUE
            AND (cp.brand_id IS NULL OR b.status = 'ACTIVE')
            ${where}
          ORDER BY ${sort}
          LIMIT ${query.limit}
          OFFSET ${skip}
        `),
        this.prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
          ${publicOfferCtes()}
          SELECT COUNT(*) AS total
          FROM catalog_products cp
          JOIN categories c ON c.id = cp.category_id
            AND c.status = 'ACTIVE'
            AND c.is_visible = TRUE
          LEFT JOIN brands b ON b.id = cp.brand_id
          LEFT JOIN public_offer_summary os ON os.catalog_product_id = cp.id
          WHERE cp.moderation_status = 'APPROVED'
            AND cp.publication_status = 'ACTIVE'
            AND cp.is_searchable = TRUE
            AND (cp.brand_id IS NULL OR b.status = 'ACTIVE')
            ${where}
        `),
      ]);
    } else {
      [rows, countRows] = await Promise.all([
        this.prisma.$queryRaw<ProductQueryRow[]>(Prisma.sql`
          SELECT
            cp.id,
            NULL::bigint AS "minimumPriceKobo",
            NULL::bigint AS "maximumPriceKobo",
            NULL::boolean AS "hasStock",
            (
              SELECT COUNT(*)::int
              FROM catalog_product_variants cv
              WHERE cv.catalog_product_id = cp.id
                AND cv.status = 'ACTIVE'
                AND NOT EXISTS (
                  SELECT 1
                  FROM catalog_product_variant_options cvo
                  JOIN variation_definitions vd ON vd.id = cvo.variation_id
                  JOIN variation_options vo ON vo.id = cvo.option_id
                  WHERE cvo.variant_id = cv.id
                    AND (vd.status <> 'ACTIVE' OR vo.is_active = FALSE)
                )
            ) AS "variantCount",
            (
              SELECT cpm.object_key
              FROM catalog_product_media cpm
              WHERE cpm.catalog_product_id = cp.id
                AND cpm.media_type = 'IMAGE'
                AND cpm.moderation_status = 'APPROVED'
              ORDER BY cpm.is_primary DESC, cpm.position ASC, cpm.created_at ASC
              LIMIT 1
            ) AS "thumbnailObjectKey"
          FROM catalog_products cp
          JOIN categories c ON c.id = cp.category_id
            AND c.status = 'ACTIVE'
            AND c.is_visible = TRUE
          LEFT JOIN brands b ON b.id = cp.brand_id
          WHERE cp.moderation_status = 'APPROVED'
            AND cp.publication_status = 'ACTIVE'
            AND cp.is_searchable = TRUE
            AND (cp.brand_id IS NULL OR b.status = 'ACTIVE')
            ${where}
          ORDER BY ${sort}
          LIMIT ${query.limit}
          OFFSET ${skip}
        `),
        this.prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
          SELECT COUNT(*) AS total
          FROM catalog_products cp
          JOIN categories c ON c.id = cp.category_id
            AND c.status = 'ACTIVE'
            AND c.is_visible = TRUE
          LEFT JOIN brands b ON b.id = cp.brand_id
          WHERE cp.moderation_status = 'APPROVED'
            AND cp.publication_status = 'ACTIVE'
            AND cp.is_searchable = TRUE
            AND (cp.brand_id IS NULL OR b.status = 'ACTIVE')
            ${where}
        `),
      ]);
      if (rows.length > 0) {
        const pageIds = rows.map((row) => row.id);
        const summaries = await this.prisma.$queryRaw<ProductQueryRow[]>(Prisma.sql`
          ${publicOfferCtes(pageIds)}
          SELECT
            cp.id,
            os.minimum_price_kobo AS "minimumPriceKobo",
            os.maximum_price_kobo AS "maximumPriceKobo",
            os.has_stock AS "hasStock",
            (
              SELECT lm.object_key
              FROM public_offer_rows por
              JOIN listing_media lm ON lm.listing_id = por.listing_id
              WHERE por.catalog_product_id = cp.id
                AND lm.media_type = 'IMAGE'
                AND lm.moderation_status = 'APPROVED'
              ORDER BY lm.is_primary DESC, lm.position ASC, lm.created_at ASC
              LIMIT 1
            ) AS "thumbnailObjectKey"
          FROM catalog_products cp
          LEFT JOIN public_offer_summary os ON os.catalog_product_id = cp.id
          WHERE cp.id IN (${Prisma.join(pageIds.map((id) => Prisma.sql`${id}::uuid`))})
        `);
        const summariesById = new Map(summaries.map((summary) => [summary.id, summary]));
        rows = rows.map((row) => {
          const summary = summariesById.get(row.id);
          if (!summary) return row;
          return {
            ...row,
            minimumPriceKobo: summary.minimumPriceKobo,
            maximumPriceKobo: summary.maximumPriceKobo,
            hasStock: summary.hasStock,
            thumbnailObjectKey: row.thumbnailObjectKey ?? summary.thumbnailObjectKey,
          };
        });
      }
    }

    const ids = rows.map((row) => row.id);
    const products = ids.length > 0
      ? await this.prisma.catalogProduct.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          name: true,
          slug: true,
          shortDescription: true,
          category: { select: { name: true, slug: true } },
          brand: { select: { name: true, slug: true } },
        },
      })
      : [];
    const productsById = new Map(products.map((product) => [product.id, product]));
    const items = rows.flatMap((row) => {
      const product = productsById.get(row.id);
      if (!product) return [];
      return [{
        id: product.id,
        name: product.name,
        slug: product.slug,
        shortDescription: product.shortDescription,
        category: product.category,
        brand: product.brand,
        imageUrl: row.thumbnailObjectKey
          ? this.storage.getPublicUrl(row.thumbnailObjectKey)
          : null,
        price: row.minimumPriceKobo === null
          ? null
          : {
            minimumKobo: row.minimumPriceKobo.toString(),
            maximumKobo: (row.maximumPriceKobo ?? row.minimumPriceKobo).toString(),
            currency: "NGN",
          },
        availability: { inStock: row.hasStock === true },
        purchasable: row.hasStock === true,
        variants: { count: row.variantCount },
      }];
    });

    return {
      items,
      page: query.page,
      limit: query.limit,
      total: Number(countRows[0]?.total ?? 0n),
    };
  }

  async searchProducts(query: ProductDiscoveryQueryDto) {
    if (!query.q?.trim()) {
      throw new BadRequestException("The q search parameter is required.");
    }
    return this.listProducts(query);
  }

  async getProductBySlug(slug: string) {
    const product = await this.prisma.catalogProduct.findFirst({
      where: this.publicProductWhere({ slug }),
      select: {
        id: true,
        name: true,
        slug: true,
        shortDescription: true,
        description: true,
        category: {
          select: { id: true, name: true, slug: true, description: true },
        },
        brand: { select: { id: true, name: true, slug: true, description: true } },
        media: {
          where: {
            mediaType: "IMAGE",
            moderationStatus: MediaModerationStatus.APPROVED,
          },
          orderBy: [{ isPrimary: "desc" }, { position: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            variantId: true,
            objectKey: true,
            altText: true,
            position: true,
            isPrimary: true,
          },
        },
        attributeValues: {
          where: {
            attribute: {
              status: AttributeStatus.ACTIVE,
              categoryLinks: { some: {} },
            },
          },
          select: {
            textValue: true,
            numberValue: true,
            booleanValue: true,
            singleOption: { select: { code: true, label: true, isActive: true } },
            multiOptions: {
              where: { option: { isActive: true } },
              select: { option: { select: { code: true, label: true } } },
            },
            attribute: {
              select: {
                code: true,
                name: true,
                dataType: true,
                unitCode: true,
                categoryLinks: { select: { categoryId: true, searchable: true } },
              },
            },
          },
        },
        variants: {
          where: {
            status: EntityStatus.ACTIVE,
            optionValues: {
              every: {
                variation: { status: AttributeStatus.ACTIVE },
                option: { isActive: true },
              },
            },
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: 101,
          select: {
            id: true,
            optionValues: {
              where: {
                variation: { status: AttributeStatus.ACTIVE },
                option: { isActive: true },
              },
              select: {
                variation: { select: { code: true, name: true } },
                option: { select: { code: true, label: true } },
              },
            },
          },
        },
      },
    });
    if (!product) throw new NotFoundException("Product not found.");

    const [offerResult, summary] = await Promise.all([
      this.findPublicOffers(product.id),
      this.getOfferSummary(product.id),
    ]);
    const media = product.media.map((item) => ({
      id: item.id,
      variantId: item.variantId,
      altText: item.altText,
      position: item.position,
      isPrimary: item.isPrimary,
      url: this.storage.getPublicUrl(item.objectKey),
    }));
    const attributes = product.attributeValues
      .filter((value) =>
        value.attribute.categoryLinks.some(
          (link) => link.categoryId === product.category.id,
        ),
      )
      .map((value) => {
        const categoryLink = value.attribute.categoryLinks.find(
          (link) => link.categoryId === product.category.id,
        );
        return {
          code: value.attribute.code,
          name: value.attribute.name,
          type: value.attribute.dataType,
          unitCode: value.attribute.unitCode,
          searchable: categoryLink?.searchable ?? false,
          value: this.attributeValue(value),
        };
      });
    const variants = product.variants.slice(0, 100).map((variant) => ({
      id: variant.id,
      options: variant.optionValues.map((option) => ({
        variation: { code: option.variation.code, name: option.variation.name },
        option: { code: option.option.code, label: option.option.label },
      })),
    }));
    const imageUrl = media.find((item) => item.isPrimary)?.url ?? media[0]?.url ?? null;

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      shortDescription: product.shortDescription,
      description: product.description,
      imageUrl,
      category: product.category,
      brand: product.brand,
      media,
      attributes,
      variants,
      variantsTruncated: product.variants.length > 100,
      price: summary.minimumPriceKobo === null
        ? null
        : {
          minimumKobo: summary.minimumPriceKobo.toString(),
          maximumKobo: (summary.maximumPriceKobo ?? summary.minimumPriceKobo).toString(),
          currency: "NGN",
        },
      availability: { inStock: summary.hasStock === true },
      purchasable: summary.hasStock === true,
      offers: offerResult.items,
      offersTruncated: offerResult.truncated,
    };
  }

  private publicProductWhere(
    extra: Prisma.CatalogProductWhereInput = {},
  ): Prisma.CatalogProductWhereInput {
    return {
      ...extra,
      moderationStatus: CatalogModerationStatus.APPROVED,
      publicationStatus: EntityStatus.ACTIVE,
      isSearchable: true,
      category: { status: CategoryStatus.ACTIVE, isVisible: true },
      AND: [{ OR: [{ brandId: null }, { brand: { is: { status: BrandStatus.ACTIVE } } }] }],
    };
  }

  private async findPublicOffers(productId: string) {
    const variants = await this.prisma.listingVariant.findMany({
      where: {
        status: EntityStatus.ACTIVE,
        currency: "NGN",
        listing: {
          catalogProductId: productId,
          moderationStatus: ListingModerationStatus.APPROVED,
          publicationStatus: EntityStatus.ACTIVE,
          isActive: true,
          catalogProduct: this.publicProductWhere(),
          vendor: { status: VendorStatus.APPROVED },
          store: { status: StoreStatus.ACTIVE, vendor: { status: VendorStatus.APPROVED } },
        },
        OR: [
          { catalogVariantId: null },
          {
            catalogVariant: {
              is: {
                status: EntityStatus.ACTIVE,
                optionValues: {
                  every: {
                    variation: { status: AttributeStatus.ACTIVE },
                    option: { isActive: true },
                  },
                },
              },
            },
          },
        ],
      },
      orderBy: [{ basePriceKobo: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      take: 201,
      select: {
        id: true,
        storeId: true,
        vendorId: true,
        basePriceKobo: true,
        catalogVariant: {
          select: {
            id: true,
            optionValues: {
              where: {
                variation: { status: AttributeStatus.ACTIVE },
                option: { isActive: true },
              },
              select: {
                variation: { select: { code: true, name: true } },
                option: { select: { code: true, label: true } },
              },
            },
          },
        },
        listing: {
          select: {
            titleOverride: true,
            media: {
              where: {
                mediaType: "IMAGE",
                moderationStatus: MediaModerationStatus.APPROVED,
              },
              orderBy: [{ isPrimary: "desc" }, { position: "asc" }, { createdAt: "asc" }],
              take: 1,
              select: { objectKey: true, altText: true },
            },
            store: {
              select: {
                id: true,
                vendorId: true,
                name: true,
                slug: true,
                description: true,
              },
            },
          },
        },
      },
    });
    const visibleVariants = variants
      .filter((variant) => variant.vendorId === variant.listing.store.vendorId)
      .slice(0, 200);
    const variantIds = visibleVariants.map((variant) => variant.id);
    const balances = variantIds.length > 0
      ? await this.prisma.$queryRaw<Array<{
        listingVariantId: string;
        availableQuantity: bigint;
      }>>(Prisma.sql`
        SELECT
          ib.listing_variant_id AS "listingVariantId",
          SUM(GREATEST(ib.on_hand_quantity - ib.reserved_quantity, 0)) AS "availableQuantity"
        FROM inventory_balances ib
        JOIN listing_variants lv ON lv.id = ib.listing_variant_id
        JOIN inventory_locations il ON il.id = ib.inventory_location_id
          AND il.store_id = lv.store_id
          AND il.status = 'ACTIVE'
        WHERE ib.listing_variant_id IN (${Prisma.join(variantIds.map((id) => Prisma.sql`${id}::uuid`))})
        GROUP BY ib.listing_variant_id
      `)
      : [];
    const availability = new Map(
      balances.map((balance) => [
        balance.listingVariantId,
        balance.availableQuantity > 0n,
      ]),
    );

    const items = visibleVariants.map((variant) => ({
      id: variant.id,
      title: variant.listing.titleOverride,
      price: { amountKobo: variant.basePriceKobo.toString(), currency: "NGN" },
      availability: { inStock: availability.get(variant.id) === true },
      purchasable: availability.get(variant.id) === true,
      variant: variant.catalogVariant
        ? {
          id: variant.catalogVariant.id,
          options: variant.catalogVariant.optionValues.map((option) => ({
            variation: { code: option.variation.code, name: option.variation.name },
            option: { code: option.option.code, label: option.option.label },
          })),
        }
        : null,
      store: {
        id: variant.listing.store.id,
        name: variant.listing.store.name,
        slug: variant.listing.store.slug,
        description: variant.listing.store.description,
      },
      image: variant.listing.media[0]
        ? {
          url: this.storage.getPublicUrl(variant.listing.media[0].objectKey),
          altText: variant.listing.media[0].altText,
        }
        : null,
    }));
    return {
      items: items.slice(0, 200),
      truncated: variants.length > 200,
    };
  }

  private async getOfferSummary(productId: string): Promise<ProductSummaryRow> {
    const rows = await this.prisma.$queryRaw<ProductSummaryRow[]>(Prisma.sql`
      ${publicOfferCtes()}
      SELECT
        MIN(base_price_kobo) AS "minimumPriceKobo",
        MAX(base_price_kobo) AS "maximumPriceKobo",
        BOOL_OR(in_stock) AS "hasStock"
      FROM public_offer_rows
      WHERE catalog_product_id = ${productId}::uuid
    `);
    return rows[0] ?? { minimumPriceKobo: null, maximumPriceKobo: null, hasStock: false };
  }

  private attributeValue(value: {
    textValue: string | null;
    numberValue: { toString(): string } | null;
    booleanValue: boolean | null;
    singleOption: { code: string; label: string; isActive: boolean } | null;
    multiOptions: Array<{ option: { code: string; label: string } }>;
    attribute: { dataType: AttributeDataType };
  }) {
    switch (value.attribute.dataType) {
      case AttributeDataType.TEXT:
        return value.textValue;
      case AttributeDataType.NUMBER:
        return value.numberValue?.toString() ?? null;
      case AttributeDataType.BOOLEAN:
        return value.booleanValue;
      case AttributeDataType.SINGLE_SELECT:
        return value.singleOption?.isActive
          ? { code: value.singleOption.code, label: value.singleOption.label }
          : null;
      case AttributeDataType.MULTI_SELECT:
        return value.multiOptions.map(({ option }) => ({
          code: option.code,
          label: option.label,
        }));
    }
  }

  private async resolveCategoryIds(slug: string, includeDescendants: boolean) {
    const category = await this.prisma.category.findFirst({
      where: { slug, status: CategoryStatus.ACTIVE, isVisible: true },
      select: { id: true },
    });
    if (!category) throw new NotFoundException("Category not found.");
    if (!includeDescendants) return [category.id];

    const categories = await this.prisma.category.findMany({
      where: { status: CategoryStatus.ACTIVE, isVisible: true },
      select: { id: true, parentId: true },
    });
    const descendants = new Set([category.id]);
    const childrenByParent = new Map<string, string[]>();
    for (const item of categories) {
      if (!item.parentId) continue;
      const children = childrenByParent.get(item.parentId) ?? [];
      children.push(item.id);
      childrenByParent.set(item.parentId, children);
    }
    const queue = [category.id];
    for (let index = 0; index < queue.length; index += 1) {
      for (const childId of childrenByParent.get(queue[index]) ?? []) {
        if (descendants.has(childId)) continue;
        descendants.add(childId);
        queue.push(childId);
      }
    }
    return [...descendants];
  }

  private async resolveBrandId(slug: string) {
    const brand = await this.prisma.brand.findFirst({
      where: { slug, status: BrandStatus.ACTIVE },
      select: { id: true },
    });
    if (!brand) throw new NotFoundException("Brand not found.");
    return brand.id;
  }

  private parsePriceRange(minimum?: string, maximum?: string) {
    const maxBigInt = 9_223_372_036_854_775_807n;
    const parse = (value: string | undefined, field: string) => {
      if (value === undefined) return undefined;
      if (!/^\d{1,19}$/.test(value)) {
        throw new BadRequestException(`${field} must be a non-negative integer in kobo.`);
      }
      const parsed = BigInt(value);
      if (parsed > maxBigInt) throw new BadRequestException(`${field} exceeds the supported range.`);
      return parsed;
    };
    const parsedMinimum = parse(minimum, "minPriceKobo");
    const parsedMaximum = parse(maximum, "maxPriceKobo");
    if (parsedMinimum !== undefined && parsedMaximum !== undefined && parsedMinimum > parsedMaximum) {
      throw new BadRequestException("minPriceKobo cannot exceed maxPriceKobo.");
    }
    return { minimum: parsedMinimum, maximum: parsedMaximum };
  }

  private async parseAttributeFilters(filters: string[]): Promise<AttributeFilter[]> {
    const parsed = filters.map((filter) => {
      const separator = filter.indexOf("=");
      if (separator <= 0 || separator === filter.length - 1) {
        throw new BadRequestException("Each attribute filter must use code=value.");
      }
      const code = filter.slice(0, separator);
      const value = filter.slice(separator + 1).trim();
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code) || !value || value.length > 128) {
        throw new BadRequestException("An attribute filter is invalid.");
      }
      return { code, value };
    });
    if (new Set(parsed.map((filter) => filter.code)).size !== parsed.length) {
      throw new BadRequestException("An attribute may only be filtered once.");
    }
    if (parsed.length === 0) return [];
    const definitions = await this.prisma.attributeDefinition.findMany({
      where: {
        code: { in: parsed.map((filter) => filter.code) },
        status: AttributeStatus.ACTIVE,
        categoryLinks: {
          some: {
            searchable: true,
            category: { status: CategoryStatus.ACTIVE, isVisible: true },
          },
        },
      },
      select: { code: true, dataType: true },
    });
    const definitionsByCode = new Map(definitions.map((definition) => [definition.code, definition]));
    return parsed.map((filter) => {
      const definition = definitionsByCode.get(filter.code);
      if (!definition) {
        throw new BadRequestException(`Attribute "${filter.code}" is not publicly searchable.`);
      }
      if (definition.dataType === AttributeDataType.NUMBER && !/^[+-]?\d+(?:\.\d+)?$/.test(filter.value)) {
        throw new BadRequestException(`Attribute "${filter.code}" requires a numeric value.`);
      }
      if (
        definition.dataType === AttributeDataType.BOOLEAN &&
        !["true", "false"].includes(filter.value.toLowerCase())
      ) {
        throw new BadRequestException(`Attribute "${filter.code}" requires true or false.`);
      }
      return { ...filter, dataType: definition.dataType };
    });
  }

  private attributeFilterSql(filter: AttributeFilter): Prisma.Sql {
    const categorySearchable = Prisma.sql`
      EXISTS (
        SELECT 1
        FROM catalog_product_attribute_values apav
        JOIN attribute_definitions ad ON ad.id = apav.attribute_id
        JOIN category_attributes ca ON ca.attribute_id = ad.id
          AND ca.category_id = cp.category_id
          AND ca.searchable = TRUE
        WHERE apav.product_id = cp.id
          AND ad.code = ${filter.code}
          AND ad.status = 'ACTIVE'
    `;
    switch (filter.dataType) {
      case AttributeDataType.NUMBER:
        return Prisma.sql`
          ${categorySearchable}
            AND ad.data_type = 'NUMBER'
            AND apav.number_value = ${filter.value}::numeric
          )
        `;
      case AttributeDataType.BOOLEAN:
        return Prisma.sql`
          ${categorySearchable}
            AND ad.data_type = 'BOOLEAN'
            AND apav.boolean_value = ${filter.value.toLowerCase() === "true"}
          )
        `;
      case AttributeDataType.SINGLE_SELECT:
        return Prisma.sql`
          ${categorySearchable}
            AND ad.data_type = 'SINGLE_SELECT'
            AND EXISTS (
              SELECT 1 FROM attribute_options ao
              WHERE ao.id = apav.single_option_id
                AND ao.is_active = TRUE
                AND (
                  LOWER(ao.code) = LOWER(${filter.value})
                  OR LOWER(ao.label) = LOWER(${filter.value})
                )
            )
          )
        `;
      case AttributeDataType.MULTI_SELECT:
        return Prisma.sql`
          ${categorySearchable}
            AND ad.data_type = 'MULTI_SELECT'
            AND EXISTS (
              SELECT 1
              FROM catalog_product_multi_options m
              JOIN attribute_options ao ON ao.id = m.option_id AND ao.is_active = TRUE
              WHERE m.value_id = apav.id
                AND (
                  LOWER(ao.code) = LOWER(${filter.value})
                  OR LOWER(ao.label) = LOWER(${filter.value})
                )
            )
          )
        `;
      case AttributeDataType.TEXT:
        return Prisma.sql`
          ${categorySearchable}
            AND ad.data_type = 'TEXT'
            AND LOWER(apav.text_value) = LOWER(${filter.value})
          )
        `;
    }
  }
}

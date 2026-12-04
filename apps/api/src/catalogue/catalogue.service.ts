import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  CatalogModerationStatus,
  EntityStatus,
  Prisma,
} from "../generated/prisma/client.js";
import { createHash } from "node:crypto";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import type {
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
} from "./dto/catalogue.dto.js";

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

@Injectable()
export class CatalogueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  private async category(id: string) {
    const category = await this.prisma.category.findUnique({ where: { id } });
    if (!category) throw new NotFoundException("Category not found.");
    return category;
  }

  private async validateCategoryParent(
    categoryId: string | null,
    parentId: string | null | undefined,
  ): Promise<{ id: string; depth: number; fullPath: string } | null> {
    if (parentId === undefined || parentId === null) return null;
    if (categoryId !== null && parentId === categoryId) {
      throw new BadRequestException("A category cannot be its own parent.");
    }
    const parent = await this.prisma.category.findUnique({
      where: { id: parentId },
      select: { id: true, depth: true, fullPath: true },
    });
    if (!parent) throw new BadRequestException("Invalid parent category.");

    if (categoryId) {
      let cursor = parent;
      const seen = new Set<string>();
      while (cursor) {
        if (cursor.id === categoryId) {
          throw new BadRequestException(
            "A category cannot be assigned a descendant or create a hierarchy cycle.",
          );
        }
        if (seen.has(cursor.id)) break;
        seen.add(cursor.id);
        const next = await this.prisma.category.findUnique({
          where: { id: cursor.id },
          select: { parentId: true },
        });
        if (!next?.parentId) break;
        cursor = await this.prisma.category.findUnique({
          where: { id: next.parentId },
          select: { id: true, depth: true, fullPath: true },
        }) as { id: string; depth: number; fullPath: string };
      }
    }
    return parent;
  }

  private async uniqueSlug(model: "category" | "brand", value: string, excludeId?: string) {
    const existing = model === "category"
      ? await this.prisma.category.findUnique({ where: { slug: value }, select: { id: true } })
      : await this.prisma.brand.findUnique({ where: { slug: value }, select: { id: true } });
    if (existing && existing.id !== excludeId) {
      throw new ConflictException(`${model === "category" ? "Category" : "Brand"} slug already exists.`);
    }
  }

  async createCategory(actorId: string, input: CreateCategoryDto) {
    const slug = input.slug ?? slugify(input.name);
    if (!slug) throw new BadRequestException("A valid category slug is required.");
    await this.uniqueSlug("category", slug);
    const parent = await this.validateCategoryParent(null, input.parentId);
    const depth = parent ? parent.depth + 1 : 0;
    const fullPath = parent?.fullPath ? `${parent.fullPath}/${slug}` : slug;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.category.create({
          data: {
            name: input.name,
            slug,
            description: input.description,
            parentId: input.parentId ?? null,
            status: input.status,
            isVisible: input.isVisible,
            searchable: input.searchable,
            position: input.position,
            depth,
            fullPath,
          },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.CATEGORY_CREATED",
          targetType: "Category",
          targetId: created.id,
          outcome: "SUCCESS",
        }, tx);
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Category slug already exists.");
      }
      throw error;
    }
  }

  async listCategories(page: number, limit: number, status?: string, parentId?: string, search?: string) {
    const skip = (page - 1) * limit;
    const where: Prisma.CategoryWhereInput = {
      ...(status ? { status: status as never } : {}),
      ...(parentId ? { parentId } : {}),
      ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { slug: { contains: search, mode: "insensitive" } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.category.findMany({ where, skip, take: limit, orderBy: [{ position: "asc" }, { name: "asc" }] }),
      this.prisma.category.count({ where }),
    ]);
    return { items, page, limit, total };
  }

  async getCategory(id: string) {
    return this.category(id);
  }

  async updateCategory(actorId: string, id: string, input: UpdateCategoryDto) {
    await this.category(id);
    if (input.slug) await this.uniqueSlug("category", input.slug, id);
    const parent = input.parentId === undefined
      ? null
      : await this.validateCategoryParent(id, input.parentId);

    const current = await this.prisma.category.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("Category not found.");
    const slug = input.slug ?? current.slug;
    const effectiveParentId = input.parentId === undefined ? current.parentId : input.parentId;
    let depth = current.depth;
    let fullPath = current.fullPath;
    if (input.parentId !== undefined) {
      depth = parent ? parent.depth + 1 : 0;
      fullPath = parent?.fullPath ? `${parent.fullPath}/${slug}` : slug;
    } else if (input.slug) {
      const parentCategory = current.parentId
        ? await this.prisma.category.findUnique({ where: { id: current.parentId }, select: { fullPath: true } })
        : null;
      fullPath = parentCategory?.fullPath ? `${parentCategory.fullPath}/${slug}` : slug;
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.category.update({
          where: { id },
          data: {
            name: input.name,
            slug: input.slug,
            description: input.description,
            parentId: effectiveParentId,
            status: input.status,
            isVisible: input.isVisible,
            searchable: input.searchable,
            position: input.position,
            depth,
            fullPath,
          },
        });
        await this.recalculateDescendants(tx, id);
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.CATEGORY_UPDATED",
          targetType: "Category",
          targetId: id,
          outcome: "SUCCESS",
        }, tx);
        return updated;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Category slug already exists.");
      }
      throw error;
    }
  }

  private async recalculateDescendants(tx: Prisma.TransactionClient, parentId: string) {
    const queue = [{ id: parentId }];
    while (queue.length) {
      const item = queue.shift()!;
      const parent = await tx.category.findUnique({ where: { id: item.id }, select: { slug: true, parentId: true, depth: true, fullPath: true } });
      if (!parent) continue;
      const children = await tx.category.findMany({ where: { parentId: item.id }, select: { id: true } });
      for (const child of children) {
        const childRow = await tx.category.findUnique({ where: { id: child.id }, select: { slug: true } });
        await tx.category.update({
          where: { id: child.id },
          data: { depth: parent.depth + 1, fullPath: `${parent.fullPath}/${childRow!.slug}` },
        });
        queue.push({ id: child.id });
      }
    }
  }

  async deleteCategory(actorId: string, id: string) {
    await this.category(id);
    const [children, products] = await Promise.all([
      this.prisma.category.count({ where: { parentId: id } }),
      this.prisma.catalogProduct.count({ where: { categoryId: id } }),
    ]);
    if (children > 0) throw new ConflictException("Category has child categories and cannot be deleted.");
    if (products > 0) throw new ConflictException("Category is referenced by catalogue products and cannot be deleted.");
    await this.prisma.$transaction(async (tx) => {
      await tx.category.delete({ where: { id } });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.CATEGORY_DELETED",
        targetType: "Category",
        targetId: id,
        outcome: "SUCCESS",
      }, tx);
    });
  }

  async publicCategoryTree() {
    const categories = await this.prisma.category.findMany({
      where: { status: "ACTIVE", isVisible: true },
      select: { id: true, parentId: true, name: true, slug: true, description: true, depth: true, position: true },
      orderBy: [{ position: "asc" }, { name: "asc" }],
    });
    type PublicCategoryNode = (typeof categories)[number] & { children: PublicCategoryNode[] };
    const byParent = new Map<string | null, PublicCategoryNode[]>();
    for (const category of categories) {
      const node: PublicCategoryNode = { ...category, children: [] };
      const siblings = byParent.get(category.parentId) ?? [];
      siblings.push(node);
      byParent.set(category.parentId, siblings);
    }
    const attach = (nodes: PublicCategoryNode[]): PublicCategoryNode[] =>
      nodes.map((node) => ({ ...node, children: attach(byParent.get(node.id) ?? []) }));
    return attach(byParent.get(null) ?? []);
  }

  async publicCategoryBySlug(slug: string) {
    const category = await this.prisma.category.findFirst({
      where: { slug, status: "ACTIVE", isVisible: true },
      select: {
        id: true,
        parentId: true,
        name: true,
        slug: true,
        description: true,
        depth: true,
        position: true,
        children: {
          where: { status: "ACTIVE", isVisible: true },
          orderBy: [{ position: "asc" }, { name: "asc" }],
          select: {
            id: true,
            parentId: true,
            name: true,
            slug: true,
            description: true,
            depth: true,
            position: true,
          },
        },
      },
    });
    if (!category) throw new NotFoundException("Category not found.");
    return category;
  }

  async publicCategoryAttributes(slug: string) {
    const category = await this.publicCategoryBySlug(slug);
    return this.prisma.categoryAttribute.findMany({
      where: {
        categoryId: category.id,
        attribute: { status: "ACTIVE" },
      },
      select: {
        required: true,
        searchable: true,
        position: true,
        attribute: {
          select: {
            code: true,
            name: true,
            description: true,
            dataType: true,
            unitCode: true,
            options: {
              where: { isActive: true },
              orderBy: [{ position: "asc" }, { label: "asc" }],
              select: { code: true, label: true, position: true },
            },
          },
        },
      },
      orderBy: [{ position: "asc" }, { attribute: { name: "asc" } }],
    });
  }

  async createBrand(actorId: string, input: CreateBrandDto) {
    const slug = input.slug ?? slugify(input.name);
    if (!slug) throw new BadRequestException("A valid brand slug is required.");
    await this.uniqueSlug("brand", slug);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const brand = await tx.brand.create({
          data: { name: input.name, slug, description: input.description, status: input.status },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.BRAND_CREATED",
          targetType: "Brand",
          targetId: brand.id,
          outcome: "SUCCESS",
        }, tx);
        return brand;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Brand name or slug already exists.");
      }
      throw error;
    }
  }

  async listBrands(page: number, limit: number, status?: string, search?: string) {
    const skip = (page - 1) * limit;
    const where: Prisma.BrandWhereInput = {
      ...(status ? { status: status as never } : {}),
      ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { slug: { contains: search, mode: "insensitive" } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.brand.findMany({ where, skip, take: limit, orderBy: [{ name: "asc" }] }),
      this.prisma.brand.count({ where }),
    ]);
    return { items, page, limit, total };
  }

  async getBrand(id: string) {
    const brand = await this.prisma.brand.findUnique({ where: { id } });
    if (!brand) throw new NotFoundException("Brand not found.");
    return brand;
  }

  async publicBrands(page: number, limit: number, search?: string) {
    const skip = (page - 1) * limit;
    const where: Prisma.BrandWhereInput = {
      status: "ACTIVE",
      ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { slug: { contains: search, mode: "insensitive" } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.brand.findMany({ where, skip, take: limit, orderBy: { name: "asc" }, select: { id: true, name: true, slug: true, description: true } }),
      this.prisma.brand.count({ where }),
    ]);
    return { items, page, limit, total };
  }

  async publicBrandBySlug(slug: string) {
    const brand = await this.prisma.brand.findFirst({ where: { slug, status: "ACTIVE" }, select: { id: true, name: true, slug: true, description: true } });
    if (!brand) throw new NotFoundException("Brand not found.");
    return brand;
  }

  async updateBrand(actorId: string, id: string, input: UpdateBrandDto) {
    await this.getBrand(id);
    if (input.slug) await this.uniqueSlug("brand", input.slug, id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const brand = await tx.brand.update({
          where: { id },
          data: { name: input.name, slug: input.slug, description: input.description, status: input.status },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.BRAND_UPDATED",
          targetType: "Brand",
          targetId: id,
          outcome: "SUCCESS",
          metadata: { resourceType: "Brand" },
        }, tx);
        return brand;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Brand name or slug already exists.");
      }
      throw error;
    }
  }

  async listAttributes(page: number, limit: number, status?: string, search?: string) {
    const skip = (page - 1) * limit;
    const where: Prisma.AttributeDefinitionWhereInput = {
      ...(status ? { status: status as never } : {}),
      ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { code: { contains: search, mode: "insensitive" } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.attributeDefinition.findMany({ where, skip, take: limit, include: { options: { orderBy: [{ position: "asc" }, { label: "asc" }] } }, orderBy: { name: "asc" } }),
      this.prisma.attributeDefinition.count({ where }),
    ]);
    return { items, page, limit, total };
  }

  async getAttribute(id: string) {
    const attribute = await this.prisma.attributeDefinition.findUnique({
      where: { id },
      include: { options: { orderBy: [{ position: "asc" }, { label: "asc" }] } },
    });
    if (!attribute) throw new NotFoundException("Attribute definition not found.");
    return attribute;
  }

  async createAttribute(actorId: string, input: CreateAttributeDto) {
    if ((input.dataType === "SINGLE_SELECT" || input.dataType === "MULTI_SELECT") && input.unitCode) {
      throw new BadRequestException("Select attributes cannot have a unit code.");
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const attribute = await tx.attributeDefinition.create({
          data: {
            code: input.code,
            name: input.name,
            description: input.description,
            dataType: input.dataType,
            unitCode: input.unitCode,
            status: input.status,
            validationMetadata: input.validationMetadata as Prisma.InputJsonValue | undefined,
          },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.ATTRIBUTE_CREATED",
          targetType: "AttributeDefinition",
          targetId: attribute.id,
          outcome: "SUCCESS",
        }, tx);
        return attribute;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Attribute code already exists.");
      }
      throw error;
    }
  }

  async updateAttribute(actorId: string, id: string, input: UpdateAttributeDto) {
    const current = await this.getAttribute(id);
    const nextType = input.dataType ?? current.dataType;
    const nextUnit = input.unitCode === undefined ? current.unitCode : input.unitCode;
    if ((nextType === "SINGLE_SELECT" || nextType === "MULTI_SELECT") && nextUnit) {
      throw new BadRequestException("Select attributes cannot have a unit code.");
    }
    if (input.dataType && input.dataType !== current.dataType) {
      const used = await this.prisma.catalogProductAttributeValue.count({ where: { attributeId: id } });
      if (used > 0) throw new ConflictException("Attribute type cannot change after catalogue values have been created.");
    }
    const attribute = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.attributeDefinition.update({
        where: { id },
        data: {
          name: input.name,
          description: input.description,
          dataType: input.dataType,
          unitCode: input.unitCode,
          status: input.status,
          validationMetadata: input.validationMetadata as Prisma.InputJsonValue | undefined,
        },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.ATTRIBUTE_UPDATED",
        targetType: "AttributeDefinition",
        targetId: id,
        outcome: "SUCCESS",
      }, tx);
      return updated;
    });
    return attribute;
  }

  async listAttributeOptions(attributeId: string) {
    await this.getAttribute(attributeId);
    return this.prisma.attributeOption.findMany({
      where: { attributeId },
      orderBy: [{ position: "asc" }, { label: "asc" }],
    });
  }

  async createAttributeOption(actorId: string, attributeId: string, input: CreateAttributeOptionDto) {
    const attribute = await this.getAttribute(attributeId);
    if (attribute.dataType !== "SINGLE_SELECT" && attribute.dataType !== "MULTI_SELECT") {
      throw new BadRequestException("Options are only valid for select attributes.");
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const option = await tx.attributeOption.create({
          data: { attributeId, code: input.code, label: input.label, position: input.position, isActive: input.isActive },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.ATTRIBUTE_OPTION_CREATED",
          targetType: "AttributeOption",
          targetId: option.id,
          outcome: "SUCCESS",
        }, tx);
        return option;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Attribute option code already exists.");
      }
      throw error;
    }
  }

  async updateAttributeOption(actorId: string, attributeId: string, optionId: string, input: UpdateAttributeOptionDto) {
    await this.getAttribute(attributeId);
    const option = await this.prisma.attributeOption.findFirst({ where: { id: optionId, attributeId } });
    if (!option) throw new NotFoundException("Attribute option not found.");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.attributeOption.update({
          where: { id: optionId },
          data: { code: input.code, label: input.label, position: input.position, isActive: input.isActive },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.ATTRIBUTE_OPTION_UPDATED",
          targetType: "AttributeOption",
          targetId: optionId,
          outcome: "SUCCESS",
        }, tx);
        return updated;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Attribute option code already exists.");
      }
      throw error;
    }
  }

  async deleteAttributeOption(actorId: string, attributeId: string, optionId: string) {
    await this.getAttribute(attributeId);
    const option = await this.prisma.attributeOption.findFirst({
      where: { id: optionId, attributeId },
      include: { _count: { select: { singleValues: true, multiValues: true } } },
    });
    if (!option) throw new NotFoundException("Attribute option not found.");
    if (option._count.singleValues > 0 || option._count.multiValues > 0) {
      throw new ConflictException("Attribute option is referenced by catalogue data and cannot be deleted.");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.attributeOption.delete({ where: { id: optionId } });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.ATTRIBUTE_OPTION_DELETED",
        targetType: "AttributeOption",
        targetId: optionId,
        outcome: "SUCCESS",
      }, tx);
    });
  }

  async configureCategoryAttribute(actorId: string, categoryId: string, input: ConfigureCategoryAttributeDto) {
    await this.category(categoryId);
    const attribute = await this.getAttribute(input.attributeId);
    if (!["ACTIVE"].includes(attribute.status)) throw new BadRequestException("Only active attributes can be associated.");
    if (attribute.dataType === "TEXT" && input.required === true && attribute.validationMetadata == null) {
      // Requiredness remains category-specific and does not require attribute metadata.
    }
    return this.prisma.$transaction(async (tx) => {
      const link = await tx.categoryAttribute.upsert({
        where: { categoryId_attributeId: { categoryId, attributeId: input.attributeId } },
        create: { categoryId, attributeId: input.attributeId, required: input.required, searchable: input.searchable, inherited: input.inherited, position: input.position },
        update: { required: input.required, searchable: input.searchable, inherited: input.inherited, position: input.position },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.CATEGORY_ATTRIBUTE_CONFIGURED",
        targetType: "CategoryAttribute",
        targetId: categoryId,
        outcome: "SUCCESS",
      }, tx);
      return link;
    });
  }

  async removeCategoryAttribute(actorId: string, categoryId: string, attributeId: string) {
    await this.category(categoryId);
    await this.getAttribute(attributeId);
    const existing = await this.prisma.categoryAttribute.findUnique({
      where: { categoryId_attributeId: { categoryId, attributeId } },
    });
    if (!existing) throw new NotFoundException("Category attribute configuration not found.");
    await this.prisma.$transaction(async (tx) => {
      await tx.categoryAttribute.delete({ where: { categoryId_attributeId: { categoryId, attributeId } } });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.CATEGORY_ATTRIBUTE_REMOVED",
        targetType: "CategoryAttribute",
        targetId: categoryId,
        outcome: "SUCCESS",
      }, tx);
    });
  }

  async listCategoryAttributes(categoryId: string) {
    await this.category(categoryId);
    return this.prisma.categoryAttribute.findMany({
      where: { categoryId },
      include: { attribute: { include: { options: { orderBy: [{ position: "asc" }, { label: "asc" }] } } } },
      orderBy: [{ position: "asc" }, { attribute: { name: "asc" } }],
    });
  }

  async listVariations(page: number, limit: number, status?: string, search?: string) {
    const skip = (page - 1) * limit;
    const where: Prisma.VariationDefinitionWhereInput = {
      ...(status ? { status: status as never } : {}),
      ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { code: { contains: search, mode: "insensitive" } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.variationDefinition.findMany({ where, skip, take: limit, include: { options: { orderBy: [{ position: "asc" }, { label: "asc" }] } }, orderBy: { name: "asc" } }),
      this.prisma.variationDefinition.count({ where }),
    ]);
    return { items, page, limit, total };
  }

  async getVariation(id: string) {
    const variation = await this.prisma.variationDefinition.findUnique({
      where: { id },
      include: { options: { orderBy: [{ position: "asc" }, { label: "asc" }] } },
    });
    if (!variation) throw new NotFoundException("Variation definition not found.");
    return variation;
  }

  async createVariation(actorId: string, input: CreateVariationDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const variation = await tx.variationDefinition.create({
          data: { code: input.code, name: input.name, status: input.status },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.VARIATION_CREATED",
          targetType: "VariationDefinition",
          targetId: variation.id,
          outcome: "SUCCESS",
        }, tx);
        return variation;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Variation code already exists.");
      }
      throw error;
    }
  }

  async updateVariation(actorId: string, id: string, input: UpdateVariationDto) {
    await this.getVariation(id);
    return this.prisma.$transaction(async (tx) => {
      const variation = await tx.variationDefinition.update({ where: { id }, data: { name: input.name, status: input.status } });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.VARIATION_UPDATED",
        targetType: "VariationDefinition",
        targetId: id,
        outcome: "SUCCESS",
      }, tx);
      return variation;
    });
  }

  async listVariationOptions(variationId: string) {
    await this.getVariation(variationId);
    return this.prisma.variationOption.findMany({
      where: { variationId },
      orderBy: [{ position: "asc" }, { label: "asc" }],
    });
  }

  async createVariationOption(actorId: string, variationId: string, input: CreateVariationOptionDto) {
    await this.getVariation(variationId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const option = await tx.variationOption.create({
          data: { variationId, code: input.code, label: input.label, position: input.position, isActive: input.isActive },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.VARIATION_OPTION_CREATED",
          targetType: "VariationOption",
          targetId: option.id,
          outcome: "SUCCESS",
        }, tx);
        return option;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Variation option code already exists.");
      }
      throw error;
    }
  }

  async updateVariationOption(actorId: string, variationId: string, optionId: string, input: UpdateVariationOptionDto) {
    await this.getVariation(variationId);
    const option = await this.prisma.variationOption.findFirst({ where: { id: optionId, variationId } });
    if (!option) throw new NotFoundException("Variation option not found.");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.variationOption.update({
          where: { id: optionId },
          data: { code: input.code, label: input.label, position: input.position, isActive: input.isActive },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.VARIATION_OPTION_UPDATED",
          targetType: "VariationOption",
          targetId: optionId,
          outcome: "SUCCESS",
        }, tx);
        return updated;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Variation option code already exists.");
      }
      throw error;
    }
  }

  async deleteVariationOption(actorId: string, variationId: string, optionId: string) {
    await this.getVariation(variationId);
    const option = await this.prisma.variationOption.findFirst({
      where: { id: optionId, variationId },
      include: { _count: { select: { variantOptions: true } } },
    });
    if (!option) throw new NotFoundException("Variation option not found.");
    if (option._count.variantOptions > 0) {
      throw new ConflictException("Variation option is referenced by catalogue variants and cannot be deleted.");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.variationOption.delete({ where: { id: optionId } });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.VARIATION_OPTION_DELETED",
        targetType: "VariationOption",
        targetId: optionId,
        outcome: "SUCCESS",
      }, tx);
    });
  }

  async configureCategoryVariation(actorId: string, categoryId: string, input: ConfigureCategoryVariationDto) {
    await this.category(categoryId);
    const variation = await this.getVariation(input.variationId);
    if (variation.status !== "ACTIVE") throw new BadRequestException("Only active variations can be associated.");
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.categoryVariationRule.upsert({
        where: { categoryId_variationId: { categoryId, variationId: input.variationId } },
        create: { categoryId, variationId: input.variationId, required: input.required, position: input.position },
        update: { required: input.required, position: input.position },
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.CATEGORY_VARIATION_CONFIGURED",
        targetType: "CategoryVariationRule",
        targetId: categoryId,
        outcome: "SUCCESS",
      }, tx);
      return rule;
    });
  }

  async removeCategoryVariation(actorId: string, categoryId: string, variationId: string) {
    await this.category(categoryId);
    await this.getVariation(variationId);
    const existing = await this.prisma.categoryVariationRule.findUnique({
      where: { categoryId_variationId: { categoryId, variationId } },
    });
    if (!existing) throw new NotFoundException("Category variation rule not found.");
    await this.prisma.$transaction(async (tx) => {
      await tx.categoryVariationRule.delete({ where: { categoryId_variationId: { categoryId, variationId } } });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.CATEGORY_VARIATION_REMOVED",
        targetType: "CategoryVariationRule",
        targetId: categoryId,
        outcome: "SUCCESS",
      }, tx);
    });
  }

  async listCategoryVariations(categoryId: string, publicOnly = false) {
    await this.category(categoryId);
    if (publicOnly) {
      return this.prisma.categoryVariationRule.findMany({
        where: { categoryId, variation: { status: "ACTIVE" } },
        select: {
          required: true,
          position: true,
          variation: {
            select: {
              code: true,
              name: true,
              options: {
                where: { isActive: true },
                orderBy: [{ position: "asc" }, { label: "asc" }],
                select: { code: true, label: true, position: true },
              },
            },
          },
        },
        orderBy: [{ position: "asc" }, { variation: { name: "asc" } }],
      });
    }
    return this.prisma.categoryVariationRule.findMany({
      where: { categoryId },
      include: { variation: { include: { options: { where: { isActive: true }, orderBy: [{ position: "asc" }, { label: "asc" }] } } } },
      orderBy: [{ position: "asc" }, { variation: { name: "asc" } }],
    });
  }

  private async validateProductAttributes(
    tx: Prisma.TransactionClient,
    categoryId: string,
    attributes: Array<{
      attributeId: string;
      textValue?: string;
      numberValue?: number;
      booleanValue?: boolean;
      optionId?: string;
      optionIds?: string[];
    }> = [],
  ) {
    const links = await tx.categoryAttribute.findMany({
      where: { categoryId },
      include: { attribute: { include: { options: true } } },
    });
    const byId = new Map(links.map((link) => [link.attributeId, link]));
    const seen = new Set<string>();

    for (const input of attributes) {
      if (seen.has(input.attributeId)) {
        throw new BadRequestException("Duplicate product attribute values are not allowed.");
      }
      seen.add(input.attributeId);
      const link = byId.get(input.attributeId);
      if (!link) throw new BadRequestException("Attribute does not belong to the selected category.");
      if (link.attribute.status !== "ACTIVE") {
        throw new BadRequestException("Only active attributes can be assigned to a product.");
      }

      switch (link.attribute.dataType) {
        case "TEXT":
          if (typeof input.textValue !== "string" || input.textValue.trim().length === 0) {
            throw new BadRequestException("A text value is required for this attribute.");
          }
          break;
        case "NUMBER":
          if (typeof input.numberValue !== "number" || !Number.isFinite(input.numberValue)) {
            throw new BadRequestException("A numeric value is required for this attribute.");
          }
          break;
        case "BOOLEAN":
          if (typeof input.booleanValue !== "boolean") {
            throw new BadRequestException("A boolean value is required for this attribute.");
          }
          break;
        case "SINGLE_SELECT": {
          const option = link.attribute.options.find((item) =>
            item.id === input.optionId && item.isActive);
          if (!option) throw new BadRequestException("Invalid or inactive attribute option.");
          break;
        }
        case "MULTI_SELECT": {
          if (!Array.isArray(input.optionIds) || input.optionIds.length === 0) {
            throw new BadRequestException("At least one attribute option is required.");
          }
          const unique = new Set(input.optionIds);
          if (unique.size !== input.optionIds.length) {
            throw new BadRequestException("Duplicate attribute options are not allowed.");
          }
          for (const optionId of input.optionIds) {
            if (!link.attribute.options.some((item) => item.id === optionId && item.isActive)) {
              throw new BadRequestException("Invalid or inactive attribute option.");
            }
          }
          break;
        }
      }
    }

    for (const [attributeId, link] of byId) {
      if (link.required && !seen.has(attributeId)) {
        throw new BadRequestException("A required category attribute is missing.");
      }
    }
  }

  private variantSignature(productId: string, options: Array<{ variationId: string; optionId: string }>) {
    const signature = options
      .map((item) => `${item.variationId}:${item.optionId}`)
      .sort()
      .join("|");
    return createHash("sha256").update(`${productId}|${signature}`).digest("hex");
  }

  private async validateVariantOptions(
    tx: Prisma.TransactionClient,
    categoryId: string,
    options: Array<{ variationId: string; optionId: string }>,
  ) {
    if (!Array.isArray(options) || options.length === 0) {
      throw new BadRequestException("At least one variant option selection is required.");
    }
    const seenVariations = new Set<string>();
    const seenOptions = new Set<string>();
    const rules = await tx.categoryVariationRule.findMany({
      where: { categoryId },
      include: { variation: { include: { options: true } } },
    });
    const rulesByVariation = new Map(rules.map((rule) => [rule.variationId, rule]));

    for (const selection of options) {
      if (seenVariations.has(selection.variationId) || seenOptions.has(selection.optionId)) {
        throw new BadRequestException("Duplicate variant variation or option selections are not allowed.");
      }
      seenVariations.add(selection.variationId);
      seenOptions.add(selection.optionId);
      const rule = rulesByVariation.get(selection.variationId);
      if (!rule || rule.variation.status !== "ACTIVE") {
        throw new BadRequestException("Variation is not valid for the product category.");
      }
      if (!rule.variation.options.some((option) =>
        option.id === selection.optionId && option.isActive)) {
        throw new BadRequestException("Invalid or inactive variation option.");
      }
    }
    for (const rule of rules) {
      if (rule.required && !seenVariations.has(rule.variationId)) {
        throw new BadRequestException("A required category variation is missing.");
      }
    }
  }

  private catalogProductInclude = {
      category: true,
      brand: true,
      attributeValues: {
        include: {
          attribute: { include: { options: true } },
          singleOption: true,
          multiOptions: { include: { option: true } },
        },
      },
      variants: {
        include: {
          optionValues: {
            include: { variation: true, option: true },
          },
        },
        orderBy: [{ createdAt: "asc" as const }],
      },
      media: { orderBy: [{ position: "asc" as const }] },
  } satisfies Prisma.CatalogProductInclude;

  private async findCatalogProduct(id: string) {
    const product = await this.prisma.catalogProduct.findUnique({
      where: { id },
      include: this.catalogProductInclude,
    });
    if (!product) throw new NotFoundException("Catalogue product not found.");
    return product;
  }

  async createCatalogProduct(actorId: string, input: CreateCatalogProductDto) {
    const slug = input.slug ?? slugify(input.name);
    if (!slug) throw new BadRequestException("A valid product slug is required.");
    const existing = await this.prisma.catalogProduct.findUnique({ where: { slug }, select: { id: true } });
    if (existing) throw new ConflictException("Catalogue product slug already exists.");

    const category = await this.prisma.category.findUnique({ where: { id: input.categoryId } });
    if (!category || category.status !== "ACTIVE") throw new BadRequestException("Invalid category.");
    if (input.brandId) {
      const brand = await this.prisma.brand.findUnique({ where: { id: input.brandId } });
      if (!brand || brand.status !== "ACTIVE") throw new BadRequestException("Invalid brand.");
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.validateProductAttributes(tx, input.categoryId, input.attributes);
        const product = await tx.catalogProduct.create({
          data: {
            name: input.name,
            slug,
            shortDescription: input.shortDescription,
            description: input.description,
            categoryId: input.categoryId,
            brandId: input.brandId ?? null,
            isSearchable: input.isSearchable,
            gtin: input.gtin,
            mpn: input.mpn,
            createdByUserId: actorId,
          },
          include: this.catalogProductInclude,
        });
        await this.replaceCatalogProductAttributes(tx, product.id, input.attributes);
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.PRODUCT_CREATED",
          targetType: "CatalogProduct",
          targetId: product.id,
          outcome: "SUCCESS",
        }, tx);
        return this.findCatalogProductInTransaction(tx, product.id);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Catalogue product slug already exists.");
      }
      throw error;
    }
  }

  private async findCatalogProductInTransaction(tx: Prisma.TransactionClient, id: string) {
    return tx.catalogProduct.findUnique({ where: { id }, include: this.catalogProductInclude });
  }

  private async replaceCatalogProductAttributes(
    tx: Prisma.TransactionClient,
    productId: string,
    attributes: CreateCatalogProductDto["attributes"] = [],
  ) {
    await tx.catalogProductMultiOption.deleteMany({
      where: { value: { productId } },
    });
    await tx.catalogProductAttributeValue.deleteMany({ where: { productId } });
    for (const input of attributes ?? []) {
      const value = await tx.catalogProductAttributeValue.create({
        data: {
          productId,
          attributeId: input.attributeId,
          textValue: input.textValue,
          numberValue: input.numberValue === undefined ? undefined : new Prisma.Decimal(input.numberValue),
          booleanValue: input.booleanValue,
          singleOptionId: input.optionId,
        },
      });
      if (input.optionIds?.length) {
        await tx.catalogProductMultiOption.createMany({
          data: input.optionIds.map((optionId) => ({ valueId: value.id, optionId })),
          skipDuplicates: true,
        });
      }
    }
  }

  async getCatalogProduct(productId: string) {
    return this.findCatalogProduct(productId);
  }

  async listCatalogProducts(
    page: number,
    limit: number,
    filters: {
      search?: string;
      categoryId?: string;
      brandId?: string;
      moderationStatus?: string;
      publicationStatus?: string;
      sort?: string;
    },
  ) {
    const skip = (page - 1) * limit;
    const sortMap: Record<string, Prisma.CatalogProductOrderByWithRelationInput> = {
      nameAsc: { name: "asc" },
      nameDesc: { name: "desc" },
      createdAtAsc: { createdAt: "asc" },
      createdAtDesc: { createdAt: "desc" },
      updatedAtAsc: { updatedAt: "asc" },
      updatedAtDesc: { updatedAt: "desc" },
    };
    const orderBy: Prisma.CatalogProductOrderByWithRelationInput =
      filters.sort && sortMap[filters.sort] ? sortMap[filters.sort] : { createdAt: "desc" };
    const where: Prisma.CatalogProductWhereInput = {
      ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      ...(filters.brandId ? { brandId: filters.brandId } : {}),
      ...(filters.moderationStatus ? { moderationStatus: filters.moderationStatus as never } : {}),
      ...(filters.publicationStatus ? { publicationStatus: filters.publicationStatus as never } : {}),
      ...(filters.search ? {
        OR: [
          { name: { contains: filters.search, mode: "insensitive" } },
          { slug: { contains: filters.search, mode: "insensitive" } },
          { gtin: { contains: filters.search, mode: "insensitive" } },
          { mpn: { contains: filters.search, mode: "insensitive" } },
        ],
      } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.catalogProduct.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: this.catalogProductInclude,
      }),
      this.prisma.catalogProduct.count({ where }),
    ]);
    return { items, page, limit, total };
  }

  async updateCatalogProduct(actorId: string, productId: string, input: UpdateCatalogProductDto) {
    const current = await this.findCatalogProduct(productId);
    if (input.slug) {
      const duplicate = await this.prisma.catalogProduct.findUnique({ where: { slug: input.slug }, select: { id: true } });
      if (duplicate && duplicate.id !== productId) throw new ConflictException("Catalogue product slug already exists.");
    }
    const nextCategoryId = input.categoryId ?? current.categoryId;
    const category = await this.prisma.category.findUnique({ where: { id: nextCategoryId } });
    if (!category || category.status !== "ACTIVE") throw new BadRequestException("Invalid category.");
    if (input.brandId !== undefined && input.brandId !== null) {
      const brand = await this.prisma.brand.findUnique({ where: { id: input.brandId } });
      if (!brand || brand.status !== "ACTIVE") throw new BadRequestException("Invalid brand.");
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        let effectiveAttributes = input.attributes;
        if (input.categoryId && input.categoryId !== current.categoryId && input.attributes === undefined) {
          effectiveAttributes = current.attributeValues.map((value) => ({
            attributeId: value.attributeId,
            textValue: value.textValue ?? undefined,
            numberValue: value.numberValue ? Number(value.numberValue) : undefined,
            booleanValue: value.booleanValue ?? undefined,
            optionId: value.singleOptionId ?? undefined,
            optionIds: value.multiOptions.map((item) => item.optionId),
          }));
        }
        await this.validateProductAttributes(tx, nextCategoryId, effectiveAttributes);

        if (input.categoryId && input.categoryId !== current.categoryId) {
          for (const variant of current.variants) {
            await this.validateVariantOptions(tx, nextCategoryId, variant.optionValues.map((item) => ({
              variationId: item.variationId,
              optionId: item.optionId,
            })));
          }
        }

        const updated = await tx.catalogProduct.update({
          where: { id: productId },
          data: {
            name: input.name,
            slug: input.slug,
            shortDescription: input.shortDescription,
            description: input.description,
            categoryId: input.categoryId,
            brandId: input.brandId,
            isSearchable: input.isSearchable,
            gtin: input.gtin,
            mpn: input.mpn,
          },
        });
        if (input.attributes !== undefined) {
          await this.replaceCatalogProductAttributes(tx, productId, input.attributes);
        }
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.PRODUCT_UPDATED",
          targetType: "CatalogProduct",
          targetId: productId,
          outcome: "SUCCESS",
          metadata: {
            resourceType: "CatalogProduct",
          },
        }, tx);
        return tx.catalogProduct.findUnique({ where: { id: updated.id }, include: this.catalogProductInclude });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("Catalogue product slug already exists.");
      }
      throw error;
    }
  }

  async submitCatalogProduct(actorId: string, productId: string) {
    const product = await this.findCatalogProduct(productId);
    if (product.moderationStatus !== "DRAFT" && product.moderationStatus !== "REJECTED") {
      throw new ConflictException("Only draft or rejected catalogue products can be submitted.");
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.catalogProduct.update({
        where: { id: productId },
        data: { moderationStatus: "SUBMITTED", submittedAt: new Date() },
        include: this.catalogProductInclude,
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.PRODUCT_SUBMITTED",
        targetType: "CatalogProduct",
        targetId: productId,
        outcome: "SUCCESS",
        metadata: {
          resourceType: "CatalogProduct",
          previousModerationStatus: product.moderationStatus,
          moderationStatus: "SUBMITTED",
        },
      }, tx);
      return updated;
    });
  }

  async moderationQueue(page: number, limit: number, search?: string, categoryId?: string, moderationStatus?: string) {
    const skip = (page - 1) * limit;
    const statuses = moderationStatus
      ? [moderationStatus as CatalogModerationStatus]
      : [CatalogModerationStatus.SUBMITTED];
    const where: Prisma.CatalogProductWhereInput = {
      moderationStatus: { in: statuses },
      ...(categoryId ? { categoryId } : {}),
      ...(search ? {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { slug: { contains: search, mode: "insensitive" } },
          { gtin: { contains: search, mode: "insensitive" } },
          { mpn: { contains: search, mode: "insensitive" } },
        ],
      } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.catalogProduct.findMany({
        where,
        skip,
        take: limit,
        orderBy: { submittedAt: "desc" },
        include: this.catalogProductInclude,
      }),
      this.prisma.catalogProduct.count({ where }),
    ]);
    return { items, page, limit, total };
  }

  async moderationDetail(productId: string) {
    const product = await this.findCatalogProduct(productId);
    const history = await this.prisma.auditLog.findMany({
      where: { targetType: "CatalogProduct", targetId: productId },
      orderBy: { occurredAt: "desc" },
      take: 50,
      select: { id: true, action: true, outcome: true, occurredAt: true, actorUserId: true, metadata: true },
    });
    return { ...product, moderationHistory: history };
  }

  async moderateCatalogProduct(
    actorId: string,
    productId: string,
    action: "APPROVE" | "REJECT" | "REQUEST_CORRECTION" | "SUSPEND" | "REINSTATE",
    reason?: string,
  ) {
    const product = await this.findCatalogProduct(productId);
    const current = product.moderationStatus;
    let next: CatalogModerationStatus;
    let publication: EntityStatus | undefined;
    let auditAction: string;

    if (action === "APPROVE") {
      if (current !== "SUBMITTED" && current !== "SUSPENDED") {
        throw new ConflictException("Only submitted or suspended products can be approved.");
      }
      next = CatalogModerationStatus.APPROVED;
      publication = current === "SUSPENDED" ? EntityStatus.ACTIVE : undefined;
      auditAction = "CATALOGUE.PRODUCT_APPROVED";
    } else if (action === "REJECT" || action === "REQUEST_CORRECTION") {
      if (current !== "SUBMITTED") throw new ConflictException("Only submitted products can be rejected.");
      if (!reason?.trim()) throw new BadRequestException("A moderation reason is required.");
      next = CatalogModerationStatus.REJECTED;
      publication = EntityStatus.INACTIVE;
      auditAction = action === "REQUEST_CORRECTION"
        ? "CATALOGUE.PRODUCT_RETURNED_FOR_CORRECTION"
        : "CATALOGUE.PRODUCT_REJECTED";
    } else if (action === "SUSPEND") {
      if (current !== "APPROVED") throw new ConflictException("Only approved products can be suspended.");
      if (!reason?.trim()) throw new BadRequestException("A moderation reason is required.");
      next = CatalogModerationStatus.SUSPENDED;
      publication = EntityStatus.SUSPENDED;
      auditAction = "CATALOGUE.PRODUCT_SUSPENDED";
    } else {
      if (current !== "SUSPENDED") throw new ConflictException("Only suspended products can be reinstated.");
      next = CatalogModerationStatus.APPROVED;
      publication = EntityStatus.ACTIVE;
      auditAction = "CATALOGUE.PRODUCT_REINSTATED";
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.catalogProduct.update({
        where: { id: productId },
        data: {
          moderationStatus: next,
          ...(publication ? { publicationStatus: publication, isSearchable: publication === EntityStatus.ACTIVE } : {}),
          reviewedByUserId: actorId,
          reviewedAt: new Date(),
          ...(next === "SUSPENDED" ? {} : {}),
        },
        include: this.catalogProductInclude,
      });
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: auditAction,
        targetType: "CatalogProduct",
        targetId: productId,
        outcome: "SUCCESS",
        metadata: {
          resourceType: "CatalogProduct",
          previousModerationStatus: current,
          moderationStatus: next,
          moderationAction: action,
          ...(publication ? { publicationStatus: publication } : {}),
          ...(reason?.trim() ? { moderationReason: reason.trim() } : {}),
        },
      }, tx);
      return updated;
    });
  }

  async createCatalogVariant(actorId: string, productId: string, input: CreateCatalogProductVariantDto) {
    const product = await this.findCatalogProduct(productId);
    if (product.moderationStatus === "ARCHIVED" || product.moderationStatus === "SUSPENDED" ||
      product.publicationStatus === "ARCHIVED" || product.publicationStatus === "SUSPENDED") {
      throw new BadRequestException("Variants cannot be created while the product is suspended or archived.");
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.validateVariantOptions(tx, product.categoryId, input.options);
        const optionSignature = this.variantSignature(productId, input.options);
        const duplicate = await tx.catalogProductVariant.findFirst({
          where: { catalogProductId: productId, optionSignature },
        });
        if (duplicate) throw new ConflictException("A variant with this option combination already exists.");
        const variant = await tx.catalogProductVariant.create({
          data: {
            catalogProductId: productId,
            status: input.status,
            optionSignature,
          },
        });
        await tx.catalogProductVariantOption.createMany({
          data: input.options.map((option) => ({
            variantId: variant.id,
            variationId: option.variationId,
            optionId: option.optionId,
          })),
          skipDuplicates: false,
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.PRODUCT_VARIANT_CREATED",
          targetType: "CatalogProductVariant",
          targetId: variant.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "CatalogProductVariant" },
        }, tx);
        return tx.catalogProductVariant.findUnique({
          where: { id: variant.id },
          include: { optionValues: { include: { variation: true, option: true } } },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("A variant with this option combination already exists.");
      }
      throw error;
    }
  }

  async listCatalogVariants(productId: string) {
    await this.findCatalogProduct(productId);
    return this.prisma.catalogProductVariant.findMany({
      where: { catalogProductId: productId },
      include: { optionValues: { include: { variation: true, option: true } } },
      orderBy: { createdAt: "asc" },
    });
  }

  async getCatalogVariant(productId: string, variantId: string) {
    const variant = await this.prisma.catalogProductVariant.findFirst({
      where: { id: variantId, catalogProductId: productId },
      include: { optionValues: { include: { variation: true, option: true } } },
    });
    if (!variant) throw new NotFoundException("Catalogue product variant not found.");
    return variant;
  }

  async updateCatalogVariant(
    actorId: string,
    productId: string,
    variantId: string,
    input: UpdateCatalogProductVariantDto,
  ) {
    const current = await this.getCatalogVariant(productId, variantId);
    const product = await this.findCatalogProduct(productId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        let optionSignature = current.optionSignature;
        if (input.options) {
          await this.validateVariantOptions(tx, product.categoryId, input.options);
          optionSignature = this.variantSignature(productId, input.options);
          const duplicate = await tx.catalogProductVariant.findFirst({
            where: { catalogProductId: productId, optionSignature, id: { not: variantId } },
          });
          if (duplicate) throw new ConflictException("A variant with this option combination already exists.");
          await tx.catalogProductVariantOption.deleteMany({ where: { variantId } });
          await tx.catalogProductVariantOption.createMany({
            data: input.options.map((option) => ({
              variantId,
              variationId: option.variationId,
              optionId: option.optionId,
            })),
          });
        }
        const updated = await tx.catalogProductVariant.update({
          where: { id: variantId },
          data: { status: input.status, optionSignature },
          include: { optionValues: { include: { variation: true, option: true } } },
        });
        await this.audit.record({
          actorType: AuditActorType.USER,
          actorUserId: actorId,
          action: "CATALOGUE.PRODUCT_VARIANT_UPDATED",
          targetType: "CatalogProductVariant",
          targetId: variantId,
          outcome: "SUCCESS",
          metadata: { resourceType: "CatalogProductVariant" },
        }, tx);
        return updated;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("A variant with this option combination already exists.");
      }
      throw error;
    }
  }

  async deleteCatalogVariant(actorId: string, productId: string, variantId: string) {
    await this.getCatalogVariant(productId, variantId);
    await this.prisma.$transaction(async (tx) => {
      const listingReferences = await tx.listingVariant.count({ where: { catalogVariantId: variantId } });
      if (listingReferences > 0) {
        await tx.catalogProductVariant.update({
          where: { id: variantId },
          data: { status: "INACTIVE" },
        });
      } else {
        await tx.catalogProductVariant.delete({ where: { id: variantId } });
      }
      await this.audit.record({
        actorType: AuditActorType.USER,
        actorUserId: actorId,
        action: "CATALOGUE.PRODUCT_VARIANT_DEACTIVATED",
        targetType: "CatalogProductVariant",
        targetId: variantId,
        outcome: "SUCCESS",
        metadata: {
          resourceType: "CatalogProductVariant",
        },
      }, tx);
    });
  }
}

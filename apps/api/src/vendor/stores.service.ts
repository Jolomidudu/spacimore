import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  StoreMembershipStatus,
  StoreMembershipRole,
  StoreStatus,
  VendorStatus,
  Prisma,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import { CreateStoreDto } from "./dto/create-store.dto.js";
import { UpdateStoreDto } from "./dto/update-store.dto.js";
import { AddStoreMembershipDto } from "./dto/store-membership.dto.js";

@Injectable()
export class StoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async create(userId: string, input: CreateStoreDto) {
    const vendor = await this.prisma.vendorProfile.findUnique({
      where: { userId },
    });
    if (!vendor) {
      throw new ForbiddenException("An approved vendor profile is required.");
    }
    if (vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException("Only approved vendors can create stores.");
    }

    const baseSlug = await this.normalizeSlug(input.slug ?? input.name);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const slug =
        attempt === 0 ? baseSlug : `${baseSlug.slice(0, 236)}-${attempt + 1}`;
      try {
        return await this.prisma.$transaction(async (transaction) => {
          const created = await transaction.store.create({
            data: {
              vendorId: vendor.id,
              ownerUserId: userId,
              name: input.name,
              slug,
              description: input.description ?? "",
              contactPhone: input.contactPhone,
              contactEmail: input.contactEmail,
              address: input.address,
              status: StoreStatus.DRAFT,
            },
          });
          await transaction.storeMembership.create({
            data: {
              storeId: created.id,
              userId,
              role: StoreMembershipRole.OWNER,
              status: StoreMembershipStatus.ACTIVE,
              acceptedAt: new Date(),
            },
          });
          await this.auditLog.record(
            {
              actorType: AuditActorType.USER,
              actorUserId: userId,
              action: "VENDOR.STORE_CREATED",
              targetType: "Store",
              targetId: created.id,
              outcome: "SUCCESS",
            },
            transaction,
          );
          return created;
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new ConflictException(
      "A unique store slug could not be generated.",
    );
  }

  async listOwned(userId: string) {
    return this.prisma.store.findMany({
      where: {
        OR: [
          { ownerUserId: userId },
          {
            memberships: {
              some: {
                userId,
                status: StoreMembershipStatus.ACTIVE,
              },
            },
          },
        ],
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async getOwned(userId: string, storeId: string) {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
    });
    if (!store) {
      throw new NotFoundException("Store not found.");
    }
    await this.requireStoreAccess(userId, store);
    return store;
  }

  async update(userId: string, storeId: string, input: UpdateStoreDto) {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      include: { vendor: true },
    });
    if (!store) {
      throw new NotFoundException("Store not found.");
    }
    await this.requireStoreWrite(userId, store);
    if (
      store.vendor.status !== VendorStatus.APPROVED ||
      store.status === StoreStatus.SUSPENDED
    ) {
      throw new ForbiddenException(
        "Suspended vendors and stores cannot be modified.",
      );
    }

    let slug = store.slug;
    if (input.slug !== undefined && input.slug !== store.slug) {
      slug = await this.generateUniqueSlug(input.slug);
    }

    try {
      return await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.store.update({
        where: { id: storeId },
        data: {
          ...(input.name === undefined ? {} : { name: input.name }),
          slug,
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.contactPhone === undefined ? {} : { contactPhone: input.contactPhone }),
          ...(input.contactEmail === undefined ? {} : { contactEmail: input.contactEmail }),
          ...(input.address === undefined ? {} : { address: input.address }),
        },
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "VENDOR.STORE_UPDATED",
          targetType: "Store",
          targetId: storeId,
          outcome: "SUCCESS",
        },
        transaction,
      );
        return result;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("The store slug is already in use.");
      }
      throw error;
    }
  }

  async listMemberships(userId: string, storeId: string) {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
    });
    if (!store) {
      throw new NotFoundException("Store not found.");
    }
    await this.requireStoreAccess(userId, store);
    return this.prisma.storeMembership.findMany({
      where: { storeId },
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, email: true, status: true } },
      },
    });
  }

  async addMembership(
    userId: string,
    storeId: string,
    input: AddStoreMembershipDto,
  ) {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      include: { vendor: true },
    });
    if (!store) {
      throw new NotFoundException("Store not found.");
    }
    if (store.ownerUserId !== userId) {
      throw new ForbiddenException("Only the store owner can manage members.");
    }
    if (store.vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException("The vendor is not approved.");
    }
    if (input.role === "OWNER") {
      throw new ForbiddenException("A second store owner cannot be assigned.");
    }
    if (input.userId === userId) {
      throw new ConflictException("The store owner is already a member.");
    }
    const existingMembership =
      await this.prisma.storeMembership.findUnique({
        where: {
          storeId_userId: { storeId, userId: input.userId },
        },
        select: { id: true, status: true },
      });

    const membership = await this.prisma.storeMembership.upsert({
      where: {
        storeId_userId: {
          storeId,
          userId: input.userId,
        },
      },
      create: {
        storeId,
        userId: input.userId,
        role: input.role,
        status: StoreMembershipStatus.INVITED,
        invitedByUserId: userId,
      },
      update: {
        role: input.role,
        status: StoreMembershipStatus.INVITED,
        invitedByUserId: userId,
        revokedAt: null,
        revokedByUserId: null,
      },
    });
    await this.auditLog.record({
      actorType: AuditActorType.USER,
      actorUserId: userId,
      action:
        existingMembership
          ? "VENDOR.STORE_MEMBERSHIP_CHANGED"
          : "VENDOR.STORE_MEMBERSHIP_ADDED",
      targetType: "StoreMembership",
      targetId: membership.id,
      outcome: "SUCCESS",
      metadata: {
        resourceType: "Store",
        resourceId: storeId,
      },
    });
    return membership;
  }

  async revokeMembership(
    userId: string,
    storeId: string,
    memberId: string,
  ) {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
    });
    if (!store) {
      throw new NotFoundException("Store not found.");
    }
    if (store.ownerUserId !== userId) {
      throw new ForbiddenException("Only the store owner can revoke members.");
    }
    if (memberId === userId) {
      throw new ConflictException("The store owner cannot revoke themselves.");
    }
    const membership = await this.prisma.storeMembership.findUnique({
      where: {
        storeId_userId: { storeId, userId: memberId },
      },
    });
    if (!membership) {
      throw new NotFoundException("Store membership not found.");
    }
    if (membership.role === StoreMembershipRole.OWNER) {
      throw new ForbiddenException("The store owner cannot be revoked.");
    }
    const now = new Date();
    const revoked = await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.storeMembership.update({
        where: { id: membership.id },
        data: {
          status: StoreMembershipStatus.REVOKED,
          revokedByUserId: userId,
          revokedAt: now,
        },
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "VENDOR.STORE_MEMBERSHIP_REVOKED",
          targetType: "StoreMembership",
          targetId: membership.id,
          outcome: "SUCCESS",
          metadata: {
            resourceType: "Store",
            resourceId: storeId,
          },
        },
        transaction,
      );
      return result;
    });
    return revoked;
  }

  async listAdmin(page = 1, limit = 20) {
    const [items, total] = await this.prisma.$transaction([
      this.prisma.store.findMany({
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          vendor: {
            select: { id: true, displayName: true, status: true, userId: true },
          },
        },
      }),
      this.prisma.store.count(),
    ]);
    return { items, total, page, limit };
  }

  async setAdminStatus(storeId: string, adminId: string, status: StoreStatus) {
    if (
      status !== StoreStatus.SUSPENDED &&
      status !== StoreStatus.ACTIVE &&
      status !== StoreStatus.INACTIVE
    ) {
      throw new ConflictException("Unsupported store status.");
    }
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
    });
    if (!store) {
      throw new NotFoundException("Store not found.");
    }
    const now = new Date();
    const updated = await this.prisma.$transaction(async (transaction) => {
      const result = await transaction.store.updateMany({
        where: { id: storeId },
        data: {
          status,
          suspendedAt: status === StoreStatus.SUSPENDED ? now : null,
        },
      });
      if (result.count !== 1) {
        throw new ConflictException("The store could not be updated.");
      }
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: adminId,
          action:
            status === StoreStatus.SUSPENDED
              ? "VENDOR.STORE_SUSPENDED"
              : status === StoreStatus.ACTIVE
                ? "VENDOR.STORE_ACTIVATED"
                : "VENDOR.STORE_DEACTIVATED",
          targetType: "Store",
          targetId: storeId,
          outcome: "SUCCESS",
        },
        transaction,
      );
      return transaction.store.findUnique({ where: { id: storeId } });
    });
    return updated;
  }

  async changeVendorStatus(
    userId: string,
    storeId: string,
    status: StoreStatus,
  ) {
    if (
      status !== StoreStatus.ACTIVE &&
      status !== StoreStatus.INACTIVE
    ) {
      throw new ConflictException(
        "Vendors may only activate or deactivate stores.",
      );
    }
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      include: { vendor: true },
    });
    if (!store) {
      throw new NotFoundException("Store not found.");
    }
    await this.requireStoreWrite(userId, store);
    if (store.vendor.status !== VendorStatus.APPROVED) {
      throw new ForbiddenException("The vendor is suspended or not approved.");
    }
    if (store.status === StoreStatus.SUSPENDED) {
      throw new ForbiddenException(
        "Administratively suspended stores cannot be reactivated.",
      );
    }
    const allowed =
      (store.status === StoreStatus.DRAFT &&
        (status === StoreStatus.ACTIVE || status === StoreStatus.INACTIVE)) ||
      (store.status === StoreStatus.ACTIVE &&
        status === StoreStatus.INACTIVE) ||
      (store.status === StoreStatus.INACTIVE &&
        status === StoreStatus.ACTIVE);
    if (!allowed) {
      throw new ConflictException(
        "The store cannot transition to the requested status.",
      );
    }

    const updated = await this.prisma.$transaction(async (transaction) => {
      const transitioned = await transaction.store.updateMany({
        where: { id: storeId, status: store.status },
        data: {
          status,
          suspendedAt: null,
        },
      });
      if (transitioned.count !== 1) {
        throw new ConflictException(
          "The store changed before the status update could complete.",
        );
      }
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action:
            status === StoreStatus.ACTIVE
              ? "VENDOR.STORE_ACTIVATED"
              : "VENDOR.STORE_DEACTIVATED",
          targetType: "Store",
          targetId: storeId,
          outcome: "SUCCESS",
        },
        transaction,
      );
      return transaction.store.findUnique({ where: { id: storeId } });
    });
    return updated;
  }

  private async requireStoreAccess(
    userId: string,
    store: { id: string; ownerUserId: string },
  ) {
    if (store.ownerUserId === userId) {
      return;
    }
    const membership = await this.prisma.storeMembership.findUnique({
      where: {
        storeId_userId: {
          storeId: store.id,
          userId,
        },
      },
      select: { status: true },
    });
    if (!membership || membership.status !== StoreMembershipStatus.ACTIVE) {
      throw new ForbiddenException("You cannot access this store.");
    }
  }

  private async requireStoreWrite(
    userId: string,
    store: { id: string; ownerUserId: string },
  ) {
    if (store.ownerUserId === userId) {
      return;
    }
    const membership = await this.prisma.storeMembership.findUnique({
      where: {
        storeId_userId: {
          storeId: store.id,
          userId,
        },
      },
      select: { status: true, role: true },
    });
    if (
      !membership ||
      membership.status !== StoreMembershipStatus.ACTIVE ||
      membership.role !== StoreMembershipRole.MANAGER
    ) {
      throw new ForbiddenException(
        "Only the owner or an active manager can modify this store.",
      );
    }
  }

  private async generateUniqueSlug(base: string): Promise<string> {
    const normalized = base
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 240);
    const slug = normalized || "store";
    let candidate = slug;
    for (let suffix = 2; suffix < 1000; suffix += 1) {
      const existing = await this.prisma.store.findUnique({
        where: { slug: candidate },
        select: { id: true },
      });
      if (!existing) {
        return candidate;
      }
      candidate = `${slug}-${suffix}`;
    }
    throw new ConflictException("A unique store slug could not be generated.");
  }

  private async normalizeSlug(base: string): Promise<string> {
    const normalized = base
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 240);
    return normalized || "store";
  }
}

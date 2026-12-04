import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  StoreStatus,
  VendorStatus,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import { AdminVendorStatus } from "./dto/update-vendor-status.dto.js";
import { UpdateVendorStatusDto } from "./dto/update-vendor-status.dto.js";

@Injectable()
export class AdminVendorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(status?: VendorStatus, page = 1, limit = 20) {
    const where = status === undefined ? {} : { status };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vendorProfile.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          user: { select: { id: true, email: true, status: true } },
          business: true,
        },
      }),
      this.prisma.vendorProfile.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  async get(vendorId: string) {
    const vendor = await this.prisma.vendorProfile.findUnique({
      where: { id: vendorId },
      include: {
        user: { select: { id: true, email: true, status: true } },
        application: true,
        business: true,
        stores: {
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!vendor) {
      throw new NotFoundException("Vendor not found.");
    }
    return vendor;
  }

  async updateStatus(
    vendorId: string,
    adminId: string,
    input: UpdateVendorStatusDto,
  ) {
    if (
      input.status !== AdminVendorStatus.APPROVED &&
      input.status !== AdminVendorStatus.SUSPENDED &&
      input.status !== AdminVendorStatus.REJECTED
    ) {
      throw new ConflictException("Unsupported vendor status.");
    }
    const nextStatus =
      input.status === AdminVendorStatus.APPROVED
        ? VendorStatus.APPROVED
        : input.status === AdminVendorStatus.SUSPENDED
          ? VendorStatus.SUSPENDED
          : VendorStatus.REJECTED;
    const vendor = await this.prisma.vendorProfile.findUnique({
      where: { id: vendorId },
    });
    if (!vendor) {
      throw new NotFoundException("Vendor not found.");
    }

    const now = new Date();
    return this.prisma.$transaction(async (transaction) => {
      const transitioned = await transaction.vendorProfile.updateMany({
        where: { id: vendorId },
        data: {
          status: nextStatus,
          suspendedAt:
            nextStatus === VendorStatus.SUSPENDED ? now : null,
        },
      });
      if (transitioned.count !== 1) {
        throw new ConflictException(
          "The vendor profile could not be updated.",
        );
      }
      const updated = await transaction.vendorProfile.findUnique({
        where: { id: vendorId },
      });
      if (nextStatus === VendorStatus.SUSPENDED) {
        await transaction.store.updateMany({
          where: {
            vendorId,
            status: { not: StoreStatus.SUSPENDED },
          },
          data: {
            status: StoreStatus.SUSPENDED,
            suspendedAt: now,
          },
        });
      }
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: adminId,
          action:
            nextStatus === VendorStatus.SUSPENDED
              ? "VENDOR.VENDOR_SUSPENDED"
              : nextStatus === VendorStatus.APPROVED
                ? "VENDOR.VENDOR_REACTIVATED"
                : "VENDOR.VENDOR_REJECTED",
          targetType: "VendorProfile",
          targetId: vendorId,
          outcome: "SUCCESS",
        },
        transaction,
      );
      return updated;
    });
  }
}

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  Prisma,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import type {
  CreateAddressDto,
  UpdateAddressDto,
} from "./dto/address.dto.js";

const ADDRESS_SELECT = {
  id: true,
  recipientName: true,
  recipientPhone: true,
  label: true,
  customLabel: true,
  state: true,
  city: true,
  lga: true,
  neighborhood: true,
  streetAddress: true,
  buildingDetails: true,
  landmark: true,
  deliveryInstructions: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserAddressSelect;

@Injectable()
export class AddressesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  list(userId: string) {
    return this.prisma.userAddress.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }],
      select: ADDRESS_SELECT,
    });
  }

  async get(userId: string, addressId: string) {
    const address = await this.prisma.userAddress.findFirst({
      where: { id: addressId, userId },
      select: ADDRESS_SELECT,
    });
    if (!address) throw new NotFoundException("Address not found.");
    return address;
  }

  async create(userId: string, dto: CreateAddressDto) {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockUser(transaction, userId);
      const existing = await transaction.userAddress.findFirst({
        where: { userId },
        select: { id: true },
      });
      const address = await transaction.userAddress.create({
        data: {
          ...dto,
          userId,
          isDefault: existing === null,
        },
        select: ADDRESS_SELECT,
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "ADDRESS.CREATED",
          targetType: "UserAddress",
          targetId: address.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "UserAddress", resourceId: address.id },
        },
        transaction,
      );
      return address;
    });
  }

  async update(userId: string, addressId: string, dto: UpdateAddressDto) {
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException("At least one address field is required.");
    }

    return this.prisma.$transaction(async (transaction) => {
      await this.lockUser(transaction, userId);
      const existing = await transaction.userAddress.findFirst({
        where: { id: addressId, userId },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException("Address not found.");

      const address = await transaction.userAddress.update({
        where: { id: addressId },
        data: dto,
        select: ADDRESS_SELECT,
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "ADDRESS.UPDATED",
          targetType: "UserAddress",
          targetId: address.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "UserAddress", resourceId: address.id },
        },
        transaction,
      );
      return address;
    });
  }

  async delete(userId: string, addressId: string) {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockUser(transaction, userId);
      const address = await transaction.userAddress.findFirst({
        where: { id: addressId, userId },
        select: { id: true, isDefault: true },
      });
      if (!address) throw new NotFoundException("Address not found.");

      const replacement = address.isDefault
        ? await transaction.userAddress.findFirst({
            where: { userId, id: { not: addressId } },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true },
          })
        : null;

      await transaction.userAddress.delete({ where: { id: addressId } });
      if (replacement) {
        await transaction.userAddress.update({
          where: { id: replacement.id },
          data: { isDefault: true },
        });
      }

      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "ADDRESS.DELETED",
          targetType: "UserAddress",
          targetId: address.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "UserAddress", resourceId: address.id },
        },
        transaction,
      );
      if (replacement) {
        await this.auditLog.record(
          {
            actorType: AuditActorType.USER,
            actorUserId: userId,
            action: "ADDRESS.DEFAULT_SET",
            targetType: "UserAddress",
            targetId: replacement.id,
            outcome: "SUCCESS",
            metadata: {
              resourceType: "UserAddress",
              resourceId: replacement.id,
            },
          },
          transaction,
        );
      }
      return {
        id: address.id,
        deleted: true,
        defaultAddressId: replacement?.id ?? null,
      };
    });
  }

  async setDefault(userId: string, addressId: string) {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockUser(transaction, userId);
      const existing = await transaction.userAddress.findFirst({
        where: { id: addressId, userId },
        select: { id: true, isDefault: true },
      });
      if (!existing) throw new NotFoundException("Address not found.");
      if (existing.isDefault) {
        return transaction.userAddress.findUniqueOrThrow({
          where: { id: addressId },
          select: ADDRESS_SELECT,
        });
      }

      await transaction.userAddress.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });
      const address = await transaction.userAddress.update({
        where: { id: addressId },
        data: { isDefault: true },
        select: ADDRESS_SELECT,
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "ADDRESS.DEFAULT_SET",
          targetType: "UserAddress",
          targetId: address.id,
          outcome: "SUCCESS",
          metadata: { resourceType: "UserAddress", resourceId: address.id },
        },
        transaction,
      );
      return address;
    });
  }

  private async lockUser(
    transaction: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE
    `;
  }
}

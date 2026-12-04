import { jest } from "@jest/globals";
import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { ParseUUIDPipe } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { PrismaService } from "../src/database/prisma.service.js";
import {
  AddressLabel,
  AuditActorType,
} from "../src/generated/prisma/client.js";
import { AddressesController } from "../src/addresses/addresses.controller.js";
import { AddressesService } from "../src/addresses/addresses.service.js";
import {
  CreateAddressDto,
  UpdateAddressDto,
} from "../src/addresses/dto/address.dto.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { AccessAuthGuard } from "../src/identity/security/access-auth.guard.js";
import { AuthenticatedPrincipalGuard } from "../src/identity/security/authenticated-principal.guard.js";

const USER_ID = "123e4567-e89b-42d3-a456-426614174101";
const OTHER_USER_ID = "123e4567-e89b-42d3-a456-426614174102";
const FIRST_ADDRESS_ID = "123e4567-e89b-42d3-a456-426614174103";
const SECOND_ADDRESS_ID = "123e4567-e89b-42d3-a456-426614174104";

interface StoredAddress {
  id: string;
  userId: string;
  recipientName: string;
  recipientPhone: string;
  label: AddressLabel;
  customLabel: string | null;
  state: string;
  city: string;
  lga: string;
  neighborhood: string | null;
  streetAddress: string;
  buildingDetails: string | null;
  landmark: string | null;
  deliveryInstructions: string | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function makeAddress(
  id: string,
  userId: string,
  createdAt: string,
  isDefault = false,
): StoredAddress {
  return {
    id,
    userId,
    recipientName: "Ada Customer",
    recipientPhone: "+2348012345678",
    label: AddressLabel.HOME,
    customLabel: null,
    state: "Lagos",
    city: "Lagos",
    lga: "Ikeja",
    neighborhood: "Ikeja GRA",
    streetAddress: "10 Market Road",
    buildingDetails: null,
    landmark: null,
    deliveryInstructions: null,
    isDefault,
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
  };
}

function makeHarness(initial: StoredAddress[] = []) {
  const records = [...initial];
  let nextId = 200;
  const matches = (
    record: StoredAddress,
    where: Record<string, unknown>,
  ) => {
    for (const [key, value] of Object.entries(where)) {
      if (key === "id" && value && typeof value === "object") {
        const notId = (value as { not?: string }).not;
        if (notId && record.id === notId) return false;
      } else if (record[key as keyof StoredAddress] !== value) {
        return false;
      }
    }
    return true;
  };
  const order = (rows: StoredAddress[], orderBy?: Record<string, "asc" | "desc">[]) =>
    [...rows].sort((a, b) => {
      for (const clause of orderBy ?? []) {
        for (const [field, direction] of Object.entries(clause)) {
          const left = a[field as keyof StoredAddress];
          const right = b[field as keyof StoredAddress];
          const comparison =
            left instanceof Date && right instanceof Date
              ? left.getTime() - right.getTime()
              : left === right
                ? 0
                : typeof left === "boolean" && typeof right === "boolean"
                  ? Number(left) - Number(right)
                  : String(left).localeCompare(String(right));
          if (comparison !== 0) return direction === "asc" ? comparison : -comparison;
        }
      }
      return 0;
    });

  const userAddress = {
    findMany: jest.fn(async (args: {
      where: Record<string, unknown>;
      orderBy?: Record<string, "asc" | "desc">[];
    }) => order(records.filter((row) => matches(row, args.where)), args.orderBy)),
    findFirst: jest.fn(async (args: {
      where: Record<string, unknown>;
      orderBy?: Record<string, "asc" | "desc">[];
    }) => order(records.filter((row) => matches(row, args.where)), args.orderBy)[0] ?? null),
    findUniqueOrThrow: jest.fn(async (args: { where: { id: string } }) => {
      const record = records.find((row) => row.id === args.where.id);
      if (!record) throw new Error("Address not found.");
      return record;
    }),
    create: jest.fn(async (args: {
      data: Omit<StoredAddress, "id" | "createdAt" | "updatedAt">;
    }) => {
      const now = new Date();
      const record: StoredAddress = {
        ...args.data,
        id: `123e4567-e89b-42d3-a456-${String(nextId++).padStart(12, "0")}`,
        createdAt: now,
        updatedAt: now,
      };
      records.push(record);
      return record;
    }),
    update: jest.fn(async (args: {
      where: { id: string };
      data: Partial<StoredAddress>;
    }) => {
      const record = records.find((row) => row.id === args.where.id);
      if (!record) throw new Error("Address not found.");
      Object.assign(record, args.data, { updatedAt: new Date() });
      return record;
    }),
    updateMany: jest.fn(async (args: {
      where: Record<string, unknown>;
      data: Partial<StoredAddress>;
    }) => {
      const selected = records.filter((row) => matches(row, args.where));
      for (const record of selected) Object.assign(record, args.data);
      return { count: selected.length };
    }),
    delete: jest.fn(async (args: { where: { id: string } }) => {
      const index = records.findIndex((row) => row.id === args.where.id);
      if (index < 0) throw new Error("Address not found.");
      return records.splice(index, 1)[0];
    }),
  };
  const transaction = {
    userAddress,
    $queryRaw: jest.fn(async () => []),
  };
  let transactionTail: Promise<void> = Promise.resolve();
  const prisma = {
    userAddress,
    $transaction: jest.fn(
      async (callback: (tx: typeof transaction) => Promise<unknown>) => {
        const previous = transactionTail;
        let release: () => void = () => undefined;
        transactionTail = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        try {
          return await callback(transaction);
        } finally {
          release();
        }
      },
    ),
  };
  const auditLog = {
    record: jest.fn(async () => undefined),
  };

  return {
    records,
    prisma,
    transaction,
    auditLog,
    service: new AddressesService(
      prisma as unknown as PrismaService,
      auditLog as unknown as AuditLogService,
    ),
  };
}

function createDto(overrides: Partial<CreateAddressDto> = {}) {
  return {
    recipientName: "  Ada Customer  ",
    recipientPhone: "+234 801 234 5678",
    label: AddressLabel.HOME,
    state: " Lagos ",
    city: " Lagos ",
    lga: " Ikeja ",
    streetAddress: " 10 Market Road ",
    ...overrides,
  };
}

describe("Customer addresses", () => {
  it("creates the first address as default and records minimized audit metadata", async () => {
    const harness = makeHarness();

    const address = await harness.service.create(
      USER_ID,
      plainToInstance(CreateAddressDto, createDto()),
    );

    expect(address.isDefault).toBe(true);
    expect(address.recipientPhone).toBe("+2348012345678");
    expect(harness.auditLog.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorType: AuditActorType.USER,
        action: "ADDRESS.CREATED",
        targetType: "UserAddress",
        metadata: expect.objectContaining({ resourceType: "UserAddress" }),
      }),
      harness.transaction,
    );
    expect(JSON.stringify(harness.auditLog.record.mock.calls)).not.toContain(
      address.recipientPhone,
    );
  });

  it("creates additional addresses without changing the existing default", async () => {
    const harness = makeHarness([makeAddress(FIRST_ADDRESS_ID, USER_ID, "2026-01-01", true)]);

    const address = await harness.service.create(
      USER_ID,
      createDto({ label: AddressLabel.WORK }) as CreateAddressDto,
    );

    expect(address.isDefault).toBe(false);
    expect(harness.records.find((row) => row.id === FIRST_ADDRESS_ID)?.isDefault).toBe(true);
  });

  it("lists only owned addresses with the default first", async () => {
    const harness = makeHarness([
      makeAddress(FIRST_ADDRESS_ID, USER_ID, "2026-01-01"),
      makeAddress(SECOND_ADDRESS_ID, USER_ID, "2026-02-01", true),
      makeAddress("123e4567-e89b-42d3-a456-426614174105", OTHER_USER_ID, "2025-01-01", true),
    ]);

    const addresses = await harness.service.list(USER_ID);

    expect(addresses.map((address) => address.id)).toEqual([
      SECOND_ADDRESS_ID,
      FIRST_ADDRESS_ID,
    ]);
  });

  it("retrieves only an address owned by the requesting user", async () => {
    const harness = makeHarness([makeAddress(FIRST_ADDRESS_ID, OTHER_USER_ID, "2026-01-01")]);

    await expect(harness.service.get(USER_ID, FIRST_ADDRESS_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("rejects cross-account modification", async () => {
    const harness = makeHarness([makeAddress(FIRST_ADDRESS_ID, OTHER_USER_ID, "2026-01-01")]);

    await expect(
      harness.service.update(USER_ID, FIRST_ADDRESS_ID, { city: "Abuja" }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(harness.records[0]?.city).toBe("Lagos");
  });

  it("updates address fields without changing ownership or default status", async () => {
    const harness = makeHarness([
      makeAddress(FIRST_ADDRESS_ID, USER_ID, "2026-01-01", true),
    ]);

    const address = await harness.service.update(USER_ID, FIRST_ADDRESS_ID, {
      city: "Abuja",
      deliveryInstructions: "Call on arrival",
    });

    expect(address).toMatchObject({
      city: "Abuja",
      deliveryInstructions: "Call on arrival",
      isDefault: true,
    });
    expect(harness.records[0]?.userId).toBe(USER_ID);
  });

  it("deletes only an owned address", async () => {
    const harness = makeHarness([makeAddress(FIRST_ADDRESS_ID, OTHER_USER_ID, "2026-01-01")]);

    await expect(harness.service.delete(USER_ID, FIRST_ADDRESS_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(harness.records).toHaveLength(1);
  });

  it("replaces the default when another address is selected", async () => {
    const harness = makeHarness([
      makeAddress(FIRST_ADDRESS_ID, USER_ID, "2026-01-01", true),
      makeAddress(SECOND_ADDRESS_ID, USER_ID, "2026-02-01"),
    ]);

    const address = await harness.service.setDefault(USER_ID, SECOND_ADDRESS_ID);

    expect(address.isDefault).toBe(true);
    expect(harness.records.filter((row) => row.isDefault).map((row) => row.id)).toEqual([
      SECOND_ADDRESS_ID,
    ]);
  });

  it("serializes concurrent default changes through a user-row lock", async () => {
    const harness = makeHarness([
      makeAddress(FIRST_ADDRESS_ID, USER_ID, "2026-01-01", true),
      makeAddress(SECOND_ADDRESS_ID, USER_ID, "2026-02-01"),
    ]);

    await Promise.all([
      harness.service.setDefault(USER_ID, SECOND_ADDRESS_ID),
      harness.service.setDefault(USER_ID, FIRST_ADDRESS_ID),
    ]);

    expect(harness.transaction.$queryRaw).toHaveBeenCalledTimes(2);
    expect(harness.records.filter((row) => row.isDefault)).toHaveLength(1);
  });

  it("promotes the oldest remaining address when deleting the default", async () => {
    const harness = makeHarness([
      makeAddress(FIRST_ADDRESS_ID, USER_ID, "2026-01-01", true),
      makeAddress(SECOND_ADDRESS_ID, USER_ID, "2026-02-01"),
    ]);

    const result = await harness.service.delete(USER_ID, FIRST_ADDRESS_ID);

    expect(result.defaultAddressId).toBe(SECOND_ADDRESS_ID);
    expect(harness.records.find((row) => row.id === SECOND_ADDRESS_ID)?.isDefault).toBe(true);
  });

  it("leaves no default when the only address is deleted", async () => {
    const harness = makeHarness([makeAddress(FIRST_ADDRESS_ID, USER_ID, "2026-01-01", true)]);

    const result = await harness.service.delete(USER_ID, FIRST_ADDRESS_ID);

    expect(result.defaultAddressId).toBeNull();
    expect(harness.records).toHaveLength(0);
  });

  it("rejects empty updates", async () => {
    const harness = makeHarness();

    await expect(harness.service.update(USER_ID, FIRST_ADDRESS_ID, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("validates required location fields and Nigerian phone formats", async () => {
    const dto = plainToInstance(
      CreateAddressDto,
      {
        ...createDto({ recipientPhone: "123", streetAddress: " " }),
        label: "OFFICE",
      },
    );

    expect(await validate(dto)).not.toHaveLength(0);
    const validDto = plainToInstance(
      CreateAddressDto,
      createDto({ recipientPhone: "0801-234-5678" }),
    );
    expect(await validate(validDto)).toHaveLength(0);

    const invalidUpdate = plainToInstance(UpdateAddressDto, {
      recipientPhone: "not-a-phone",
      city: " ",
    });
    expect(await validate(invalidUpdate)).not.toHaveLength(0);
  });

  it("rejects malformed address IDs", async () => {
    const pipe = new ParseUUIDPipe();

    await expect(
      pipe.transform("not-an-id", {
        type: "param",
        metatype: String,
        data: "id",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("requires authentication on address routes", () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      AddressesController,
    ) as unknown;

    expect(guards).toContain(AccessAuthGuard);
    expect(guards).toContain(AuthenticatedPrincipalGuard);
  });

  it("returns unauthorized when the access guard receives no bearer token", async () => {
    const guard = new AccessAuthGuard(
      { getAllAndOverride: () => false } as never,
      { verify: jest.fn() } as never,
      {} as PrismaService,
    );
    const request = { headers: {} };
    const context = {
      getHandler: () => AddressesController.prototype.list,
      getClass: () => AddressesController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as never;

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});

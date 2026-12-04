import { jest } from "@jest/globals";
import { ConflictException, ForbiddenException } from "@nestjs/common";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { VendorApplicationsService } from "../src/vendor/vendor-applications.service.js";
import { StoresService } from "../src/vendor/stores.service.js";
import {
  StoreStatus,
  VendorStatus,
  VendorType,
} from "../src/generated/prisma/client.js";

const USER_ID = "123e4567-e89b-42d3-a456-426614174000";
const ADMIN_ID = "123e4567-e89b-42d3-a456-426614174001";
const APPLICATION_ID = "123e4567-e89b-42d3-a456-426614174002";
const VENDOR_ID = "123e4567-e89b-42d3-a456-426614174003";
const STORE_ID = "123e4567-e89b-42d3-a456-426614174004";

function asyncMock() {
  return jest.fn<(...args: unknown[]) => Promise<unknown>>();
}

describe("M2 vendor onboarding and store authorization", () => {
  it("submits a new application atomically as SUBMITTED with history", async () => {
    const application = {
      id: APPLICATION_ID,
      status: "SUBMITTED",
      submittedAt: new Date(),
    };
    const transaction = {
      vendorApplication: {
        create: asyncMock().mockResolvedValue(application),
      },
      vendorApplicationReview: {
        create: asyncMock().mockResolvedValue({ id: "review" }),
      },
    };
    const prisma = {
      user: {
        findUnique: asyncMock().mockResolvedValue({
          id: USER_ID,
          status: "ACTIVE",
          emailVerifiedAt: new Date(),
        }),
      },
      vendorApplication: {
        findFirst: asyncMock().mockResolvedValue(null),
      },
      $transaction: jest.fn(
        async <T>(callback: (client: typeof transaction) => Promise<T>) =>
          callback(transaction),
      ),
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const service = new VendorApplicationsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditLogService,
    );

    await expect(
      service.submit(USER_ID, {
        vendorType: VendorType.INDIVIDUAL,
        displayName: "Test Seller",
        contactPhone: "+2348012345678",
        businessDescription:
          "A sufficiently detailed description of the seller.",
        proposedStoreName: "Test Store",
        businessAddress: "10 Test Street, Lagos",
        operatingLocation: "Lagos",
        productCategories: ["fashion"],
      }),
    ).resolves.toEqual(application);
    expect(transaction.vendorApplication.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "SUBMITTED",
          submittedAt: expect.any(Date),
        }),
      }),
    );
    expect(transaction.vendorApplicationReview.create).toHaveBeenCalled();
  });

  it("prevents a second active application", async () => {
    const prisma = {
      user: { findUnique: asyncMock().mockResolvedValue({ id: USER_ID, status: "ACTIVE", emailVerifiedAt: new Date() }) },
      vendorApplication: { findFirst: asyncMock().mockResolvedValue({ id: APPLICATION_ID }) },
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const service = new VendorApplicationsService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditLogService,
    );

    await expect(service.submit(USER_ID, {
      vendorType: VendorType.INDIVIDUAL,
      displayName: "Test Seller",
      contactPhone: "+2348012345678",
      businessDescription: "A sufficiently detailed description of the seller.",
      proposedStoreName: "Test Store",
      businessAddress: "10 Test Street, Lagos",
      operatingLocation: "Lagos",
      productCategories: ["fashion"],
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it("allows approved vendor store creation and creates an owner membership", async () => {
    const createdStore = { id: STORE_ID, slug: "test-store", status: StoreStatus.DRAFT };
    const transaction = {
      store: {
        create: asyncMock().mockResolvedValue(createdStore),
        findUnique: asyncMock().mockResolvedValue(null),
      },
      storeMembership: { create: asyncMock().mockResolvedValue({ id: "membership" }) },
    };
    const prisma = {
      vendorProfile: { findUnique: asyncMock().mockResolvedValue({ id: VENDOR_ID, status: VendorStatus.APPROVED }) },
      store: {
        findUnique: asyncMock().mockResolvedValue(null),
      },
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const audit = { record: asyncMock().mockResolvedValue(undefined) };
    const service = new StoresService(prisma as unknown as PrismaService, audit as unknown as AuditLogService);

    await expect(service.create(USER_ID, {
      name: "Test Store",
      address: "10 Test Street, Lagos",
    })).resolves.toEqual(createdStore);
    expect(transaction.storeMembership.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ role: "OWNER", userId: USER_ID }),
    }));
  });

  it("blocks store updates for users outside ownership or active membership", async () => {
    const prisma = {
      store: { findUnique: asyncMock().mockResolvedValue({ id: STORE_ID, ownerUserId: USER_ID, vendor: { status: VendorStatus.APPROVED } }) },
      storeMembership: { findUnique: asyncMock().mockResolvedValue(null) },
    };
    const service = new StoresService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.update("different-user", STORE_ID, { name: "Changed" })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("blocks a suspended vendor from creating stores", async () => {
    const prisma = {
      vendorProfile: { findUnique: asyncMock().mockResolvedValue({ id: VENDOR_ID, status: VendorStatus.SUSPENDED }) },
    };
    const service = new StoresService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.create(USER_ID, {
      name: "Suspended Store",
      address: "10 Test Street, Lagos",
    })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects approval unless the application is in a reviewable state", async () => {
    const transaction = {
      vendorApplication: { findUnique: asyncMock().mockResolvedValue({ id: APPLICATION_ID, status: "APPROVED" }) },
    };
    const prisma = {
      $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
    };
    const service = new VendorApplicationsService(prisma as unknown as PrismaService, { record: asyncMock() } as unknown as AuditLogService);

    await expect(service.approve(APPLICATION_ID, ADMIN_ID, { note: "Reviewed" })).rejects.toBeInstanceOf(ConflictException);
  });

  it("prevents an applicant from approving their own application", async () => {
    const transaction = {
      vendorApplication: {
        findUnique: asyncMock().mockResolvedValue({
          id: APPLICATION_ID,
          applicantUserId: USER_ID,
          status: "SUBMITTED",
          vendorType: VendorType.INDIVIDUAL,
          displayName: "Test Seller",
          businessDescription: "Detailed seller description",
          contactPhone: "+2348012345678",
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn(
        async <T>(callback: (client: typeof transaction) => Promise<T>) =>
          callback(transaction),
      ),
    };
    const service = new VendorApplicationsService(
      prisma as unknown as PrismaService,
      { record: asyncMock() } as unknown as AuditLogService,
    );

    await expect(
      service.approve(APPLICATION_ID, USER_ID, { note: "Self approved" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("does not allow a member to modify store settings", async () => {
    const prisma = {
      store: {
        findUnique: asyncMock().mockResolvedValue({
          id: STORE_ID,
          ownerUserId: USER_ID,
          vendor: { status: VendorStatus.APPROVED },
          status: StoreStatus.ACTIVE,
        }),
      },
      storeMembership: {
        findUnique: asyncMock().mockResolvedValue({
          status: "ACTIVE",
          role: "MEMBER",
        }),
      },
    };
    const service = new StoresService(
      prisma as unknown as PrismaService,
      { record: asyncMock() } as unknown as AuditLogService,
    );

    await expect(
      service.update("member-user", STORE_ID, { name: "Changed" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

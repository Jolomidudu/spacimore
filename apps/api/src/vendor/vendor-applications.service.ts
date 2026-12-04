import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AuditActorType,
  Prisma,
  VendorApplicationReviewAction,
  VendorApplicationStatus,
  VendorStatus,
  VendorType,
} from "../generated/prisma/client.js";
import { PrismaService } from "../database/prisma.service.js";
import { AuditLogService } from "../identity/audit/audit-log.service.js";
import { SubmitVendorApplicationDto } from "./dto/submit-vendor-application.dto.js";
import { UpdateVendorApplicationDto } from "./dto/update-vendor-application.dto.js";
import { ReviewVendorApplicationDto } from "./dto/review-vendor-application.dto.js";

const ACTIVE_APPLICATION_STATUSES = [
  VendorApplicationStatus.DRAFT,
  VendorApplicationStatus.SUBMITTED,
  VendorApplicationStatus.UNDER_REVIEW,
  VendorApplicationStatus.ACTION_REQUIRED,
] as const;

@Injectable()
export class VendorApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async submit(userId: string, input: SubmitVendorApplicationDto) {
    this.validateFinalApplicationState(input);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, status: true, emailVerifiedAt: true },
    });
    if (!user || user.status !== "ACTIVE" || !user.emailVerifiedAt) {
      throw new ForbiddenException("An active verified account is required.");
    }

    const active = await this.prisma.vendorApplication.findFirst({
      where: {
        applicantUserId: userId,
        status: { in: [...ACTIVE_APPLICATION_STATUSES] },
      },
      select: { id: true },
    });
    if (active) {
      throw new ConflictException(
        "An active vendor application already exists.",
      );
    }

    const now = new Date();
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const application = await transaction.vendorApplication.create({
          data: {
            applicantUserId: userId,
            vendorType: input.vendorType,
            status: VendorApplicationStatus.SUBMITTED,
            submittedAt: now,
            displayName: input.displayName,
            contactPhone: input.contactPhone,
            businessDescription: input.businessDescription,
            proposedStoreName: input.proposedStoreName,
            businessAddress: input.businessAddress,
            operatingLocation: input.operatingLocation,
            productCategories: input.productCategories,
            legalName:
              input.vendorType === VendorType.REGISTERED_BUSINESS
                ? input.legalName
                : null,
            registrationNumber:
              input.vendorType === VendorType.REGISTERED_BUSINESS
                ? input.registrationNumber ?? null
                : null,
            contactPerson:
              input.vendorType === VendorType.REGISTERED_BUSINESS
                ? input.contactPerson
                : null,
            businessEmail:
              input.vendorType === VendorType.REGISTERED_BUSINESS
                ? input.businessEmail
                : null,
          },
        });
        await transaction.vendorApplicationReview.create({
          data: {
            applicationId: application.id,
            actorUserId: userId,
            action: VendorApplicationReviewAction.SUBMITTED,
            fromStatus: null,
            toStatus: VendorApplicationStatus.SUBMITTED,
          },
        });
        await this.auditLog.record(
          {
            actorType: AuditActorType.USER,
            actorUserId: userId,
            action: "VENDOR.APPLICATION_CREATED",
            targetType: "VendorApplication",
            targetId: application.id,
            outcome: "SUCCESS",
          },
          transaction,
        );
        await this.auditLog.record(
          {
            actorType: AuditActorType.USER,
            actorUserId: userId,
            action: "VENDOR.APPLICATION_SUBMITTED",
            targetType: "VendorApplication",
            targetId: application.id,
            outcome: "SUCCESS",
          },
          transaction,
        );
        return application;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException(
          "An active vendor application already exists.",
        );
      }
      throw error;
    }
  }

  async getOwn(userId: string) {
    return this.prisma.vendorApplication.findFirst({
      where: { applicantUserId: userId },
      orderBy: { createdAt: "desc" },
      include: {
        reviewHistory: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            action: true,
            toStatus: true,
            createdAt: true,
          },
        },
      },
    });
  }

  async getOwnProfile(userId: string) {
    return this.prisma.vendorProfile.findUnique({
      where: { userId },
      include: {
        application: true,
        business: true,
        stores: {
          orderBy: { createdAt: "desc" },
        },
      },
    });
  }

  async updateOwnLatest(
    userId: string,
    input: UpdateVendorApplicationDto,
  ) {
    const application = await this.prisma.vendorApplication.findFirst({
      where: { applicantUserId: userId },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (!application) {
      throw new NotFoundException("Vendor application not found.");
    }
    return this.updateOwn(userId, application.id, input);
  }

  async resubmitLatest(userId: string) {
    const application = await this.prisma.vendorApplication.findFirst({
      where: { applicantUserId: userId },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (!application) {
      throw new NotFoundException("Vendor application not found.");
    }
    return this.resubmit(userId, application.id);
  }

  async updateOwn(
    userId: string,
    applicationId: string,
    input: UpdateVendorApplicationDto,
  ) {
    const application = await this.getOwnedApplication(userId, applicationId);
    if (
      application.status !== VendorApplicationStatus.DRAFT &&
      application.status !== VendorApplicationStatus.ACTION_REQUIRED
    ) {
      throw new ConflictException(
        "This application cannot be edited in its current state.",
      );
    }
    const merged = {
      ...application,
      ...Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined),
      ),
    };
    this.validateFinalApplicationState(merged);

    const clearedRegisteredFields =
      merged.vendorType === VendorType.INDIVIDUAL
        ? {
            legalName: null,
            registrationNumber: null,
            contactPerson: null,
            businessEmail: null,
          }
        : {};

    const updated = await this.prisma.vendorApplication.updateMany({
      where: {
        id: applicationId,
        applicantUserId: userId,
        status: {
          in: [
            VendorApplicationStatus.DRAFT,
            VendorApplicationStatus.ACTION_REQUIRED,
          ],
        },
      },
      data: {
        ...(input.vendorType === undefined ? {} : { vendorType: input.vendorType }),
        ...(input.displayName === undefined ? {} : { displayName: input.displayName }),
        ...(input.contactPhone === undefined ? {} : { contactPhone: input.contactPhone }),
        ...(input.businessDescription === undefined ? {} : { businessDescription: input.businessDescription }),
        ...(input.proposedStoreName === undefined ? {} : { proposedStoreName: input.proposedStoreName }),
        ...(input.businessAddress === undefined ? {} : { businessAddress: input.businessAddress }),
        ...(input.operatingLocation === undefined ? {} : { operatingLocation: input.operatingLocation }),
        ...(input.productCategories === undefined ? {} : { productCategories: input.productCategories }),
        ...(input.legalName === undefined ? {} : { legalName: input.legalName }),
        ...(input.registrationNumber === undefined ? {} : { registrationNumber: input.registrationNumber }),
        ...(input.contactPerson === undefined ? {} : { contactPerson: input.contactPerson }),
        ...(input.businessEmail === undefined ? {} : { businessEmail: input.businessEmail }),
        ...clearedRegisteredFields,
      },
    });
    if (updated.count !== 1) {
      throw new ConflictException(
        "The application changed before the update could complete.",
      );
    }

    await this.auditLog.record({
      actorType: AuditActorType.USER,
      actorUserId: userId,
      action: "VENDOR.APPLICATION_UPDATED",
      targetType: "VendorApplication",
      targetId: applicationId,
      outcome: "SUCCESS",
    });
    return this.prisma.vendorApplication.findUnique({
      where: { id: applicationId },
    });
  }

  async resubmit(userId: string, applicationId: string) {
    const application = await this.getOwnedApplication(userId, applicationId);
    if (
      application.status !== VendorApplicationStatus.DRAFT &&
      application.status !== VendorApplicationStatus.ACTION_REQUIRED
    ) {
      throw new ConflictException(
        "This application cannot be resubmitted in its current state.",
      );
    }
    const now = new Date();
    const updated = await this.prisma.$transaction(async (transaction) => {
      const merged = application;
      this.validateFinalApplicationState(merged);
      const transitioned = await transaction.vendorApplication.updateMany({
        where: {
          id: applicationId,
          applicantUserId: userId,
          status: {
            in: [
              VendorApplicationStatus.DRAFT,
              VendorApplicationStatus.ACTION_REQUIRED,
            ],
          },
        },
        data: {
          status: VendorApplicationStatus.SUBMITTED,
          submittedAt: now,
          reviewedAt: null,
          reviewedByUserId: null,
        },
      });
      if (transitioned.count !== 1) {
        throw new ConflictException(
          "The application changed before resubmission could complete.",
        );
      }
      const resubmitted =
        await transaction.vendorApplication.findUnique({
          where: { id: applicationId },
        });
      if (!resubmitted) {
        throw new NotFoundException("Vendor application not found.");
      }
      await transaction.vendorApplicationReview.create({
        data: {
          applicationId,
          actorUserId: userId,
          action: VendorApplicationReviewAction.RESUBMITTED,
          fromStatus: application.status,
          toStatus: VendorApplicationStatus.SUBMITTED,
        },
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: userId,
          action: "VENDOR.APPLICATION_RESUBMITTED",
          targetType: "VendorApplication",
          targetId: applicationId,
          outcome: "SUCCESS",
        },
        transaction,
      );
      return resubmitted;
    });
    return updated;
  }

  async listAdmin(status?: VendorApplicationStatus, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const where =
      status === undefined ? {} : { status };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.vendorApplication.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          applicant: {
            select: { id: true, email: true },
          },
        },
      }),
      this.prisma.vendorApplication.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  async getAdmin(applicationId: string) {
    const application = await this.prisma.vendorApplication.findUnique({
      where: { id: applicationId },
      include: {
        applicant: { select: { id: true, email: true, status: true } },
        reviewer: { select: { id: true, email: true } },
        reviewHistory: {
          orderBy: { createdAt: "desc" },
          include: {
            actor: { select: { id: true, email: true } },
          },
        },
      },
    });
    if (!application) {
      throw new NotFoundException("Vendor application not found.");
    }
    return application;
  }

  async requestInformation(
    applicationId: string,
    reviewerId: string,
    input: ReviewVendorApplicationDto,
  ) {
    return this.transitionReview(
      applicationId,
      reviewerId,
      VendorApplicationStatus.ACTION_REQUIRED,
      VendorApplicationReviewAction.INFORMATION_REQUESTED,
      input.note,
      ["SUBMITTED", "UNDER_REVIEW"],
    );
  }

  async approve(
    applicationId: string,
    reviewerId: string,
    input: ReviewVendorApplicationDto,
  ) {
    try {
      return await this.prisma.$transaction(async (transaction) => {
      const application = await transaction.vendorApplication.findUnique({
        where: { id: applicationId },
      });
      if (!application) {
        throw new NotFoundException("Vendor application not found.");
      }
      if (
        application.status !== VendorApplicationStatus.SUBMITTED &&
        application.status !== VendorApplicationStatus.UNDER_REVIEW
      ) {
        throw new ConflictException(
          "Only submitted or under-review applications can be approved.",
        );
      }
      if (application.applicantUserId === reviewerId) {
        throw new ForbiddenException(
          "An applicant cannot approve their own application.",
        );
      }
      this.validateFinalApplicationState(application);
      if (application.vendorType === VendorType.REGISTERED_BUSINESS) {
        if (!application.legalName) {
          throw new BadRequestException(
            "Registered-business legal name is required.",
          );
        }
      }
      const existingProfile =
        await transaction.vendorProfile.findUnique({
          where: { userId: application.applicantUserId },
        });
      if (existingProfile) {
        throw new ConflictException(
          "A vendor profile already exists for this applicant.",
        );
      }
      const now = new Date();
      await transaction.$queryRaw`
        SELECT "id" FROM "vendor_applications"
        WHERE "id" = ${applicationId}::uuid
        FOR UPDATE
      `;
      const transitioned = await transaction.vendorApplication.updateMany({
        where: {
          id: applicationId,
          status: {
            in: [
              VendorApplicationStatus.SUBMITTED,
              VendorApplicationStatus.UNDER_REVIEW,
            ],
          },
        },
        data: {
          status: VendorApplicationStatus.APPROVED,
          reviewedAt: now,
          reviewedByUserId: reviewerId,
        },
      });
      if (transitioned.count !== 1) {
        throw new ConflictException(
          "The application changed before approval could complete.",
        );
      }
      let businessId: string | null = null;
      if (application.vendorType === VendorType.REGISTERED_BUSINESS) {
        const business = await transaction.business.create({
          data: {
            legalName: application.legalName!,
            countryCode: "NG",
            status: "PENDING",
            createdByUserId: application.applicantUserId,
          },
        });
        businessId = business.id;
        await transaction.businessMembership.create({
          data: {
            businessId: business.id,
            userId: application.applicantUserId,
            membershipRole: "OWNER",
            status: "ACTIVE",
            invitedByUserId: reviewerId,
            acceptedAt: now,
          },
        });
      }
      const vendorProfile = await transaction.vendorProfile.create({
        data: {
          userId: application.applicantUserId,
          applicationId: application.id,
          businessId,
          vendorType: application.vendorType,
          displayName: application.displayName,
          description: application.businessDescription,
          contactPhone: application.contactPhone,
          status: VendorStatus.APPROVED,
        },
      });
      await transaction.vendorApplicationReview.create({
        data: {
          applicationId,
          actorUserId: reviewerId,
          action: VendorApplicationReviewAction.APPROVED,
          note: input.note,
          fromStatus: application.status,
          toStatus: VendorApplicationStatus.APPROVED,
        },
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: reviewerId,
          action: "VENDOR.APPLICATION_APPROVED",
          targetType: "VendorApplication",
          targetId: applicationId,
          outcome: "SUCCESS",
        },
        transaction,
      );
        return vendorProfile;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException(
          "The vendor or application was already approved.",
        );
      }
      throw error;
    }
  }

  async reject(
    applicationId: string,
    reviewerId: string,
    input: ReviewVendorApplicationDto,
  ) {
    return this.transitionReview(
      applicationId,
      reviewerId,
      VendorApplicationStatus.REJECTED,
      VendorApplicationReviewAction.REJECTED,
      input.note,
      ["SUBMITTED", "UNDER_REVIEW", "ACTION_REQUIRED"],
    );
  }

  async markUnderReview(applicationId: string, reviewerId: string) {
    return this.transitionReview(
      applicationId,
      reviewerId,
      VendorApplicationStatus.UNDER_REVIEW,
      VendorApplicationReviewAction.REVIEW_STARTED,
      undefined,
      ["SUBMITTED"],
    );
  }

  private async transitionReview(
    applicationId: string,
    reviewerId: string,
    toStatus: VendorApplicationStatus,
    action: VendorApplicationReviewAction,
    note: string | undefined,
    allowedStatuses: string[],
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const application = await transaction.vendorApplication.findUnique({
        where: { id: applicationId },
      });
      if (!application) {
        throw new NotFoundException("Vendor application not found.");
      }
      if (!allowedStatuses.includes(application.status)) {
        throw new ConflictException(
          "The application cannot be transitioned from its current state.",
        );
      }
      await transaction.$queryRaw`
        SELECT "id" FROM "vendor_applications"
        WHERE "id" = ${applicationId}::uuid
        FOR UPDATE
      `;
      const now = new Date();
      const transitioned = await transaction.vendorApplication.updateMany({
        where: {
          id: applicationId,
          status: application.status,
        },
        data: {
          status: toStatus,
          reviewedAt: now,
          reviewedByUserId: reviewerId,
        },
      });
      if (transitioned.count !== 1) {
        throw new ConflictException(
          "The application changed before the review action could complete.",
        );
      }
      const updated = await transaction.vendorApplication.findUnique({
        where: { id: applicationId },
      });
      await transaction.vendorApplicationReview.create({
        data: {
          applicationId,
          actorUserId: reviewerId,
          action,
          note,
          fromStatus: application.status,
          toStatus,
        },
      });
      await this.auditLog.record(
        {
          actorType: AuditActorType.USER,
          actorUserId: reviewerId,
          action:
            action === VendorApplicationReviewAction.INFORMATION_REQUESTED
              ? "VENDOR.APPLICATION_INFORMATION_REQUESTED"
              : action === VendorApplicationReviewAction.REJECTED
                ? "VENDOR.APPLICATION_REJECTED"
                : "VENDOR.APPLICATION_REVIEW_STARTED",
          targetType: "VendorApplication",
          targetId: applicationId,
          outcome: "SUCCESS",
        },
        transaction,
      );
      return updated;
    });
  }

  private async getOwnedApplication(userId: string, applicationId: string) {
    const application = await this.prisma.vendorApplication.findUnique({
      where: { id: applicationId },
    });
    if (!application) {
      throw new NotFoundException("Vendor application not found.");
    }
    if (application.applicantUserId !== userId) {
      throw new ForbiddenException("You cannot access another applicant.");
    }
    return application;
  }

  private validateRegisteredFields(
    input: SubmitVendorApplicationDto | UpdateVendorApplicationDto,
  ): void {
    if (input.vendorType === VendorType.REGISTERED_BUSINESS) {
      if (!input.legalName || !input.contactPerson) {
        throw new BadRequestException(
          "Legal name and contact person are required for registered businesses.",
        );
      }
    }
  }

  private validateFinalApplicationState(
    input:
      | SubmitVendorApplicationDto
      | UpdateVendorApplicationDto
      | Record<string, unknown>,
  ): void {
    const vendorType = input.vendorType as VendorType | undefined;
    if (!vendorType) {
      throw new BadRequestException("Vendor type is required.");
    }
    if (vendorType === VendorType.REGISTERED_BUSINESS) {
      if (
        typeof input.legalName !== "string" ||
        input.legalName.trim().length < 2 ||
        typeof input.contactPerson !== "string" ||
        input.contactPerson.trim().length < 2
      ) {
        throw new BadRequestException(
          "Legal name and contact person are required for registered businesses.",
        );
      }
      return;
    }
    if (
      "registrationNumber" in input &&
      typeof input.registrationNumber === "string" &&
      input.registrationNumber.trim().length > 0
    ) {
      throw new BadRequestException(
        "Registration number is not accepted for individual applications.",
      );
    }
  }
}

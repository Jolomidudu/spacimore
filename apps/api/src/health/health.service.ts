import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service.js";

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}

  async getStatus(): Promise<{ status: "ok"; database: "ok" }> {
    try {
      await this.prisma.$queryRawUnsafe("SELECT 1");
      return { status: "ok", database: "ok" };
    } catch {
      throw new ServiceUnavailableException({
        status: "degraded",
        database: "unavailable",
      });
    }
  }
}

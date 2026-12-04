import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "../generated/prisma/client.js";

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(configService: ConfigService) {
    const connectionString = configService.getOrThrow<string>("DATABASE_URL");
    if (configService.get<string>("SPACIMORE_TEST_DATABASE") === "true") {
      const parsed = new URL(connectionString);
      const databaseName = decodeURIComponent(parsed.pathname.slice(1));
      if (
        !["postgres:", "postgresql:"].includes(parsed.protocol) ||
        !["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname) ||
        !databaseName.endsWith("_test")
      ) {
        throw new Error(
          "SPACIMORE_TEST_DATABASE=true requires a loopback PostgreSQL URL for a database ending in _test.",
        );
      }
      super({
        adapter: new PrismaPg({ connectionString }),
      });
      return;
    }
    super({
      adapter: new PrismaNeon({ connectionString }),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { HealthModule } from "../src/health/health.module.js";
import { PrismaService } from "../src/database/prisma.service.js";

describe("Health endpoint", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const prisma = {
      $queryRawUnsafe: async (): Promise<unknown[]> => [],
    };
    const moduleRef = await Test.createTestingModule({
      imports: [HealthModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1");
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns an API running status", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/health")
      .expect(200)
      .expect({ status: "ok", database: "ok" });
  });
});

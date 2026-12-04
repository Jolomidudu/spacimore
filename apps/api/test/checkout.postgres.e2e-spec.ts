import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { ConflictException } from "@nestjs/common";
import {
  AddressLabel,
  CatalogModerationStatus,
  EntityStatus,
  ListingModerationStatus,
  StoreStatus,
  VendorStatus,
  VendorType,
  VendorApplicationStatus,
  CategoryStatus,
  UserStatus,
} from "../src/generated/prisma/client.js";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { CartService } from "../src/cart/cart.service.js";
import { CheckoutService } from "../src/checkout/checkout.service.js";
import { PaymentsService } from "../src/payments/payments.service.js";
import { PaymentExpiryWorker } from "../src/payments/payment-expiry.worker.js";

const testUrl = process.env.ISOLATED_POSTGRES_TEST_DATABASE_URL;

function validateTestUrl(url: string | undefined): asserts url is string {
  if (process.env.SPACIMORE_TEST_DATABASE !== "true") {
    throw new Error("SPACIMORE_TEST_DATABASE=true is required.");
  }
  if (!url) {
    throw new Error("ISOLATED_POSTGRES_TEST_DATABASE_URL is required.");
  }
  const parsed = new URL(url);
  const databaseName = decodeURIComponent(parsed.pathname.slice(1));
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname) ||
    !databaseName.endsWith("_test")
  ) {
    throw new Error(
      "The isolated PostgreSQL URL must be loopback-only and end in _test.",
    );
  }
}

validateTestUrl(testUrl);
const postgresDescribe = describe;

postgresDescribe("Phase 4.0-B1 real PostgreSQL checkout and inventory", () => {
  let prisma: PrismaService;
  let prismaTwo: PrismaService;
  let checkout: CheckoutService;
  const createdUserIds = new Set<string>();
  const createdVendorIds = new Set<string>();
  const createdStoreIds = new Set<string>();

  beforeAll(async () => {
    process.env.DATABASE_URL = testUrl;
    prisma = new PrismaService(
      new ConfigService({
        DATABASE_URL: testUrl,
        SPACIMORE_TEST_DATABASE: "true",
      }),
    );
    await prisma.$connect();
    prismaTwo = new PrismaService(
      new ConfigService({
        DATABASE_URL: testUrl,
        SPACIMORE_TEST_DATABASE: "true",
      }),
    );
    await prismaTwo.$connect();
    checkout = new CheckoutService(
      prisma,
      { record: async () => undefined } as unknown as AuditLogService,
      { getCart: async () => undefined } as unknown as CartService,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await prismaTwo.$disconnect();
  });

  async function createCustomer(label: string) {
    const user = await prisma.user.create({
      data: {
        id: randomUUID(),
        email: `${label}-${randomUUID()}@example.test`,
        status: UserStatus.ACTIVE,
      },
    });
    createdUserIds.add(user.id);
    const address = await prisma.userAddress.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        recipientName: `Customer ${label}`,
        recipientPhone: "+2348000000000",
        label: AddressLabel.HOME,
        state: "Lagos",
        city: "Lagos",
        lga: "Ikeja",
        neighborhood: "Opebi",
        streetAddress: "10 Test Street",
        isDefault: true,
      },
    });
    const cart = await prisma.cart.create({
      data: { id: randomUUID(), userId: user.id },
    });
    return { user, address, cart };
  }

  async function createVendorAndListing(label: string, stock: number) {
    const owner = await prisma.user.create({
      data: {
        id: randomUUID(),
        email: `vendor-${label}-${randomUUID()}@example.test`,
        status: UserStatus.ACTIVE,
      },
    });
    createdUserIds.add(owner.id);
    const application = await prisma.vendorApplication.create({
      data: {
        id: randomUUID(),
        applicantUserId: owner.id,
        vendorType: VendorType.INDIVIDUAL,
        status: VendorApplicationStatus.APPROVED,
        displayName: `Vendor ${label}`,
        contactPhone: "+2348000000001",
        businessDescription: "Test vendor",
        proposedStoreName: `Store ${label}`,
        businessAddress: "Test address",
        operatingLocation: "Lagos",
        productCategories: ["Test"],
      },
    });
    const vendor = await prisma.vendorProfile.create({
      data: {
        id: randomUUID(),
        userId: owner.id,
        applicationId: application.id,
        vendorType: VendorType.INDIVIDUAL,
        displayName: `Vendor ${label}`,
        description: "Test vendor",
        contactPhone: "+2348000000001",
        status: VendorStatus.APPROVED,
      },
    });
    createdVendorIds.add(vendor.id);
    const store = await prisma.store.create({
      data: {
        id: randomUUID(),
        vendorId: vendor.id,
        ownerUserId: owner.id,
        name: `Store ${label}`,
        slug: `store-${label}-${randomUUID()}`,
        description: "Test store",
        address: "Test address",
        status: StoreStatus.ACTIVE,
      },
    });
    createdStoreIds.add(store.id);
    const category = await prisma.category.create({
      data: {
        id: randomUUID(),
        name: `Category ${label}-${randomUUID()}`,
        slug: `category-${label}-${randomUUID()}`,
        status: CategoryStatus.ACTIVE,
      },
    });
    const product = await prisma.catalogProduct.create({
      data: {
        id: randomUUID(),
        name: `Product ${label}`,
        slug: `product-${label}-${randomUUID()}`,
        categoryId: category.id,
        moderationStatus: CatalogModerationStatus.APPROVED,
        publicationStatus: EntityStatus.ACTIVE,
        isSearchable: true,
      },
    });
    const listing = await prisma.productListing.create({
      data: {
        id: randomUUID(),
        catalogProductId: product.id,
        vendorId: vendor.id,
        storeId: store.id,
        titleOverride: `Listing ${label}`,
        moderationStatus: ListingModerationStatus.APPROVED,
        publicationStatus: EntityStatus.ACTIVE,
        isActive: true,
      },
    });
    const variant = await prisma.listingVariant.create({
      data: {
        id: randomUUID(),
        listingId: listing.id,
        storeId: store.id,
        vendorId: vendor.id,
        vendorSku: `SKU-${label}-${randomUUID()}`,
        currency: "NGN",
        basePriceKobo: 125000n,
        salePriceKobo: 125000n,
        status: EntityStatus.ACTIVE,
      },
    });
    const location = await prisma.inventoryLocation.create({
      data: {
        id: randomUUID(),
        storeId: store.id,
        name: "Primary",
        status: EntityStatus.ACTIVE,
        isPrimary: true,
      },
    });
    const balance = await prisma.inventoryBalance.create({
      data: {
        id: randomUUID(),
        inventoryLocationId: location.id,
        listingVariantId: variant.id,
        onHandQuantity: stock,
        reservedQuantity: 0,
      },
    });
    return { owner, vendor, store, product, listing, variant, location, balance };
  }

  async function addCartItem(cartId: string, variantId: string, quantity: number) {
    await prisma.cartItem.create({
      data: {
        id: randomUUID(),
        cartId,
        listingVariantId: variantId,
        quantity,
        priceSnapshotKobo: 125000n,
      },
    });
  }

  async function retryCheckout(
    customerId: string,
    addressId: string,
    idempotencyKey: string,
  ) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await checkout.createOrder(customerId, {
          addressId,
          idempotencyKey,
        });
      } catch (error) {
        if (!(error instanceof ConflictException) || attempt === 4) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
      }
    }
    throw new Error("Checkout retry loop exhausted.");
  }

  it("creates a persisted multi-vendor order and rolls back insufficient stock", async () => {
    const one = await createVendorAndListing("mv-one", 10);
    const two = await createVendorAndListing("mv-two", 10);
    const customer = await createCustomer("mv");
    await addCartItem(customer.cart.id, one.variant.id, 2);
    await addCartItem(customer.cart.id, two.variant.id, 1);

    const order = await checkout.createOrder(customer.user.id, {
      addressId: customer.address.id,
      idempotencyKey: `checkout-mv-${randomUUID()}`,
    });

    expect(order.suborders).toHaveLength(2);
    expect(order.suborders.flatMap((suborder) => suborder.items)).toHaveLength(2);
    const suborders = await prisma.vendorSuborder.count({ where: { orderId: order.id } });
    const items = await prisma.orderItem.count({ where: { orderId: order.id } });
    const reservations = await prisma.inventoryReservation.count({ where: { orderId: order.id } });
    const movements = await prisma.inventoryMovement.count({
      where: { sourceType: "ORDER", sourceId: order.id },
    });
    expect(suborders).toBe(2);
    expect(items).toBe(2);
    expect(reservations).toBe(2);
    expect(movements).toBe(2);
    expect(await prisma.cartItem.count({ where: { cartId: customer.cart.id } })).toBe(0);

    await addCartItem(customer.cart.id, one.variant.id, 20);
    const before = await prisma.marketplaceOrder.count({ where: { customerId: customer.user.id } });
    await expect(checkout.createOrder(customer.user.id, {
      addressId: customer.address.id,
      idempotencyKey: `checkout-insufficient-${randomUUID()}`,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(await prisma.marketplaceOrder.count({ where: { customerId: customer.user.id } })).toBe(before);
    expect(await prisma.cartItem.count({ where: { cartId: customer.cart.id } })).toBe(1);
  });

  it("prevents overselling under concurrent different-key checkout requests", async () => {
    const listing = await createVendorAndListing("race", 3);
    const customers = await Promise.all(
      Array.from({ length: 8 }, (_, index) => createCustomer(`race-${index}`)),
    );
    await Promise.all(customers.map((customer) => addCartItem(customer.cart.id, listing.variant.id, 1)));

    const results = await Promise.allSettled(customers.map((customer) =>
      retryCheckout(
        customer.user.id,
        customer.address.id,
        `checkout-race-${randomUUID()}`,
      ),
    ));
    const successes = results.filter((result) => result.status === "fulfilled");
    const failures = results.filter((result) => result.status === "rejected");
    expect(successes.length).toBeGreaterThanOrEqual(1);
    expect(successes.length).toBeLessThanOrEqual(3);
    expect(successes.length + failures.length).toBe(8);

    const balance = await prisma.inventoryBalance.findUniqueOrThrow({
      where: { id: listing.balance.id },
    });
    expect(balance.reservedQuantity).toBe(successes.length);
    expect(balance.reservedQuantity).toBeLessThanOrEqual(balance.onHandQuantity);
    expect(await prisma.inventoryReservation.count({
      where: { listingVariantId: listing.variant.id, status: "ACTIVE" },
    })).toBe(successes.length);
  });

  it("deduplicates concurrent same-key checkout requests", async () => {
    const listing = await createVendorAndListing("same-key", 5);
    const customer = await createCustomer("same-key");
    await addCartItem(customer.cart.id, listing.variant.id, 1);
    const key = `checkout-same-${randomUUID()}`;

    const results = await Promise.allSettled([
      checkout.createOrder(customer.user.id, { addressId: customer.address.id, idempotencyKey: key }),
      checkout.createOrder(customer.user.id, { addressId: customer.address.id, idempotencyKey: key }),
    ]);
    const successes = results.filter((result) => result.status === "fulfilled");
    expect(successes.length).toBeGreaterThanOrEqual(1);
    const orders = await prisma.marketplaceOrder.findMany({
      where: { customerId: customer.user.id },
    });
    expect(orders).toHaveLength(1);
    expect(await prisma.checkoutIdempotency.count({
      where: { customerId: customer.user.id },
    })).toBe(1);
    expect(await prisma.inventoryReservation.count({
      where: { orderId: orders[0].id, status: "ACTIVE" },
    })).toBe(1);
  });

  it("does not oversell for two different keys with the same customer and cart", async () => {
    const listing = await createVendorAndListing("diff-key", 1);
    const customer = await createCustomer("diff-key");
    await addCartItem(customer.cart.id, listing.variant.id, 2);

    const results = await Promise.allSettled([
      checkout.createOrder(customer.user.id, {
        addressId: customer.address.id,
        idempotencyKey: `checkout-diff-a-${randomUUID()}`,
      }),
      checkout.createOrder(customer.user.id, {
        addressId: customer.address.id,
        idempotencyKey: `checkout-diff-b-${randomUUID()}`,
      }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(0);
    expect(await prisma.marketplaceOrder.count({ where: { customerId: customer.user.id } })).toBe(0);
    expect(await prisma.cartItem.count({ where: { cart: { userId: customer.user.id } } })).toBe(1);
  });

  it("C1: confirms a payment once across two database connections", async () => {
    const listing = await createVendorAndListing("confirm-race", 5);
    const customer = await createCustomer("confirm-race");
    await addCartItem(customer.cart.id, listing.variant.id, 1);
    const order = await checkout.createOrder(customer.user.id, {
      addressId: customer.address.id,
      idempotencyKey: `checkout-confirm-race-${randomUUID()}`,
    });
    const reference = `SPM_${randomUUID().replaceAll("-", "").slice(0, 32).toUpperCase()}`;
    await prisma.paymentAttempt.create({
      data: {
        id: randomUUID(),
        orderId: order.id,
        customerId: customer.user.id,
        provider: "PAYSTACK",
        providerReference: reference,
        internalReference: reference,
        amountKobo: 125000n,
        currency: "NGN",
        status: "PENDING",
      },
    });
    const attempt = await prisma.paymentAttempt.findUniqueOrThrow({
      where: { providerReference: reference },
    });
    const success = {
      status: "success",
      reference,
      amountKobo: 125000,
      currency: "NGN",
      transactionId: "provider-tx-c1",
    };
    const audit = { record: async () => undefined } as unknown as AuditLogService;
    const provider = {
      verify: async () => success,
      initialize: async () => {
        throw new Error("not used");
      },
    };
    const first = new PaymentsService(prisma, audit, provider as never);
    const second = new PaymentsService(prismaTwo, audit, provider as never);

    const results = await Promise.allSettled([
      first.reconcileAttempt(attempt.id, success, "CUSTOMER_VERIFICATION"),
      second.reconcileAttempt(attempt.id, success, "PAYSTACK_WEBHOOK"),
    ]);
    const successCount = results.filter((result) => result.status === "fulfilled").length;
    expect(successCount).toBeGreaterThanOrEqual(1);

    const confirmed = await prisma.marketplaceOrder.findUniqueOrThrow({ where: { id: order.id } });
    expect(confirmed.status).toBe("CONFIRMED");
    expect(confirmed.paymentStatus).toBe("PAID");
    expect(await prisma.paymentAttempt.count({ where: { orderId: order.id, status: "SUCCESS" } })).toBe(1);
    expect(await prisma.inventoryReservation.count({ where: { orderId: order.id, status: "CONSUMED" } })).toBe(1);
    expect(await prisma.inventoryMovement.count({
      where: { sourceType: "ORDER", sourceId: order.id, movementType: "SALE" },
    })).toBe(1);
  });

  it("C1: rejects confirmation after reservation expiry and protects confirmed payment", async () => {
    const listing = await createVendorAndListing("expiry-race", 5);
    const customer = await createCustomer("expiry-race");
    await addCartItem(customer.cart.id, listing.variant.id, 1);
    const order = await checkout.createOrder(customer.user.id, {
      addressId: customer.address.id,
      idempotencyKey: `checkout-expiry-race-${randomUUID()}`,
    });
    await prisma.marketplaceOrder.update({
      where: { id: order.id },
      data: { reservationExpiresAt: new Date("2000-01-01T00:00:00Z") },
    });
    const reference = `SPM_${randomUUID().replaceAll("-", "").slice(0, 32).toUpperCase()}`;
    await prisma.paymentAttempt.create({
      data: {
        id: randomUUID(),
        orderId: order.id,
        customerId: customer.user.id,
        provider: "PAYSTACK",
        providerReference: reference,
        internalReference: reference,
        amountKobo: 125000n,
        currency: "NGN",
        status: "PENDING",
      },
    });
    const attempt = await prisma.paymentAttempt.findUniqueOrThrow({ where: { providerReference: reference } });
    const success = {
      status: "success",
      reference,
      amountKobo: 125000,
      currency: "NGN",
      transactionId: "provider-tx-expiry",
    };
    const audit = { record: async () => undefined } as unknown as AuditLogService;
    const provider = { verify: async () => success };
    const confirm = new PaymentsService(prisma, audit, provider as never);
    const expiry = new PaymentExpiryWorker(
      prismaTwo,
      audit,
      new ConfigService({ payment: { expiryPollIntervalMs: 1000 } }),
    );

    await Promise.allSettled([
      confirm.reconcileAttempt(attempt.id, success, "CUSTOMER_VERIFICATION"),
      expiry.releaseExpiredOrders(),
    ]);

    const finalOrder = await prisma.marketplaceOrder.findUniqueOrThrow({ where: { id: order.id } });
    const reservations = await prisma.inventoryReservation.findMany({ where: { orderId: order.id } });
    const saleMovements = await prisma.inventoryMovement.count({
      where: { sourceType: "ORDER", sourceId: order.id, movementType: "SALE" },
    });
    const releaseMovements = await prisma.inventoryMovement.count({
      where: { sourceType: "ORDER", sourceId: order.id, movementType: "RELEASE" },
    });
    if (finalOrder.status === "CONFIRMED") {
      expect(reservations.every((reservation) => reservation.status === "CONSUMED")).toBe(true);
      expect(saleMovements).toBeGreaterThanOrEqual(1);
      expect(releaseMovements).toBe(0);
    } else {
      expect(finalOrder.status).toBe("CANCELLED");
      expect(reservations.every((reservation) => reservation.status === "EXPIRED")).toBe(true);
      expect(releaseMovements).toBeGreaterThanOrEqual(1);
      expect(saleMovements).toBe(0);
    }
  });

  it("C1: duplicate expiry workers release a reservation exactly once", async () => {
    const listing = await createVendorAndListing("expiry-duplicate", 5);
    const customer = await createCustomer("expiry-duplicate");
    await addCartItem(customer.cart.id, listing.variant.id, 1);
    const order = await checkout.createOrder(customer.user.id, {
      addressId: customer.address.id,
      idempotencyKey: `checkout-expiry-duplicate-${randomUUID()}`,
    });
    await prisma.marketplaceOrder.update({
      where: { id: order.id },
      data: { reservationExpiresAt: new Date("2000-01-01T00:00:00Z") },
    });
    const audit = { record: async () => undefined } as unknown as AuditLogService;
    const first = new PaymentExpiryWorker(
      prisma,
      audit,
      new ConfigService({ payment: { expiryPollIntervalMs: 1000 } }),
    );
    const second = new PaymentExpiryWorker(
      prismaTwo,
      audit,
      new ConfigService({ payment: { expiryPollIntervalMs: 1000 } }),
    );

    await Promise.all([first.releaseExpiredOrders(), second.releaseExpiredOrders()]);

    const reservations = await prisma.inventoryReservation.findMany({ where: { orderId: order.id } });
    expect(reservations.every((reservation) => reservation.status === "EXPIRED")).toBe(true);
    expect(await prisma.inventoryMovement.count({
      where: {
        sourceType: "ORDER",
        sourceId: order.id,
        movementType: "RELEASE",
      },
    })).toBe(reservations.length);
  });

  it("C1: concurrent identical webhook and verification effects remain deduplicated", async () => {
    const listing = await createVendorAndListing("webhook-race", 5);
    const customer = await createCustomer("webhook-race");
    await addCartItem(customer.cart.id, listing.variant.id, 1);
    const order = await checkout.createOrder(customer.user.id, {
      addressId: customer.address.id,
      idempotencyKey: `checkout-webhook-race-${randomUUID()}`,
    });
    const reference = `SPM_${randomUUID().replaceAll("-", "").slice(0, 32).toUpperCase()}`;
    await prisma.paymentAttempt.create({
      data: {
        id: randomUUID(),
        orderId: order.id,
        customerId: customer.user.id,
        provider: "PAYSTACK",
        providerReference: reference,
        internalReference: reference,
        amountKobo: 125000n,
        currency: "NGN",
        status: "PENDING",
      },
    });
    const attempt = await prisma.paymentAttempt.findUniqueOrThrow({ where: { providerReference: reference } });
    const success = {
      status: "success",
      reference,
      amountKobo: 125000,
      currency: "NGN",
      transactionId: "provider-tx-webhook",
    };
    const audit = { record: async () => undefined } as unknown as AuditLogService;
    const provider = { verify: async () => success };
    const webhookPayment = new PaymentsService(prisma, audit, provider as never);
    const verificationPayment = new PaymentsService(prismaTwo, audit, provider as never);
    const rawBody = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference } }));

    await Promise.allSettled([
      webhookPayment.processWebhook(rawBody, true, { event: "charge.success", data: { reference } }),
      verificationPayment.reconcileAttempt(attempt.id, success, "CUSTOMER_VERIFICATION"),
    ]);

    const finalOrder = await prisma.marketplaceOrder.findUniqueOrThrow({ where: { id: order.id } });
    expect(finalOrder.status).toBe("CONFIRMED");
    expect(finalOrder.paymentStatus).toBe("PAID");
    expect(await prisma.inventoryReservation.count({ where: { orderId: order.id, status: "CONSUMED" } })).toBe(1);
    expect(await prisma.inventoryMovement.count({
      where: { sourceType: "ORDER", sourceId: order.id, movementType: "SALE" },
    })).toBe(1);
  });
});

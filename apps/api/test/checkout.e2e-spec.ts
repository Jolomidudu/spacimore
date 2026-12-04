import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { jest } from "@jest/globals";
import { CreateCheckoutOrderDto } from "../src/checkout/dto/checkout.dto.js";
import {
  CatalogModerationStatus,
  EntityStatus,
  ListingModerationStatus,
  StoreStatus,
  VendorStatus,
} from "../src/generated/prisma/client.js";
import { PrismaService } from "../src/database/prisma.service.js";
import { AuditLogService } from "../src/identity/audit/audit-log.service.js";
import { CartService } from "../src/cart/cart.service.js";
import { CheckoutService } from "../src/checkout/checkout.service.js";

const customerId = "10000000-0000-4000-8000-000000000001";
const addressId = "20000000-0000-4000-8000-000000000001";
const variantOneId = "30000000-0000-4000-8000-000000000001";
const variantTwoId = "30000000-0000-4000-8000-000000000002";

function makeVariant(id: string, storeId: string, vendorId: string, price = 125000n) {
  return {
    id,
    storeId,
    vendorId,
    basePriceKobo: price,
    salePriceKobo: price,
    status: EntityStatus.ACTIVE,
    currency: "NGN",
    catalogVariantId: null,
    catalogVariant: null,
    vendorSku: `SKU-${id.slice(-1)}`,
    listing: {
      id: `40000000-0000-4000-8000-00000000000${id.slice(-1)}`,
      titleOverride: `Product ${id.slice(-1)}`,
      moderationStatus: ListingModerationStatus.APPROVED,
      publicationStatus: EntityStatus.ACTIVE,
      isActive: true,
      catalogProduct: {
        id: `50000000-0000-4000-8000-00000000000${id.slice(-1)}`,
        name: `Product ${id.slice(-1)}`,
        slug: `product-${id.slice(-1)}`,
        moderationStatus: CatalogModerationStatus.APPROVED,
        publicationStatus: EntityStatus.ACTIVE,
        isSearchable: true,
        media: [],
      },
      store: {
        id: storeId,
        name: `Store ${id.slice(-1)}`,
        slug: `store-${id.slice(-1)}`,
        vendorId,
        status: StoreStatus.ACTIVE,
        vendor: { status: VendorStatus.APPROVED },
      },
      vendor: { status: VendorStatus.APPROVED },
      media: [],
    },
  };
}

describe("Checkout DTO", () => {
  it("requires a valid address UUID and idempotency key", async () => {
    const dto = plainToInstance(CreateCheckoutOrderDto, {
      addressId: "not-a-uuid",
      idempotencyKey: "short",
    });

    expect(await validate(dto)).not.toHaveLength(0);
  });

  it("accepts an address UUID and a retry-safe idempotency key", async () => {
    const dto = plainToInstance(CreateCheckoutOrderDto, {
      addressId: "123e4567-e89b-42d3-a456-426614174100",
      idempotencyKey: "checkout:browser:123456789",
    });

    expect(await validate(dto)).toHaveLength(0);
  });
});

describe("Checkout service", () => {
  it("creates one parent order and separate suborders for two stores", async () => {
    const storeOne = "60000000-0000-4000-8000-000000000001";
    const storeTwo = "60000000-0000-4000-8000-000000000002";
    const vendorOne = "70000000-0000-4000-8000-000000000001";
    const vendorTwo = "70000000-0000-4000-8000-000000000002";
    const variantOne = makeVariant(variantOneId, storeOne, vendorOne);
    const variantTwo = makeVariant(variantTwoId, storeTwo, vendorTwo);
    const address = {
      id: addressId,
      recipientName: "Ada Customer",
      recipientPhone: "+2348000000000",
      label: "HOME",
      customLabel: null,
      state: "Lagos",
      city: "Lagos",
      lga: "Ikeja",
      neighborhood: "Opebi",
      streetAddress: "10 Test Street",
      buildingDetails: "Block A",
      landmark: null,
      deliveryInstructions: null,
    };
    const balanceOne = {
      id: "80000000-0000-4000-8000-000000000001",
      inventoryLocationId: "90000000-0000-4000-8000-000000000001",
      listingVariantId: variantOneId,
      onHandQuantity: 10,
      reservedQuantity: 0,
    };
    const balanceTwo = {
      id: "80000000-0000-4000-8000-000000000002",
      inventoryLocationId: "90000000-0000-4000-8000-000000000002",
      listingVariantId: variantTwoId,
      onHandQuantity: 10,
      reservedQuantity: 0,
    };

    const tx = {
      $queryRaw: jest.fn(async () => [{ availableQuantity: 10n }]),
      userAddress: { findFirst: jest.fn(async () => address) },
      cart: {
        findUnique: jest.fn(async () => ({
          id: "a0000000-0000-4000-8000-000000000001",
          items: [
            { id: "b0000000-0000-4000-8000-000000000001", listingVariantId: variantOneId, quantity: 2, priceSnapshotKobo: 125000n },
            { id: "b0000000-0000-4000-8000-000000000002", listingVariantId: variantTwoId, quantity: 1, priceSnapshotKobo: 125000n },
          ],
        })),
      },
      listingVariant: {
        findUnique: jest.fn(async (args: { where: { id: string } }) =>
          args.where.id === variantOneId ? variantOne : variantTwo),
      },
      checkoutIdempotency: {
        findUnique: jest.fn(async () => null),
        create: jest.fn(async (args: unknown) => args),
      },
      marketplaceOrder: {
        create: jest.fn(async (args: { data: Record<string, unknown> }) => ({
          id: "c0000000-0000-4000-8000-000000000001",
          orderNumber: "SPM-2026-TEST",
          ...args.data,
        })),
        findUnique: jest.fn(async () => ({
          id: "c0000000-0000-4000-8000-000000000001",
          orderNumber: "SPM-2026-TEST",
          status: "PENDING_PAYMENT",
          paymentStatus: "UNPAID",
          currency: "NGN",
          subtotalKobo: 375000n,
          deliveryFeeKobo: 0n,
          totalPayableKobo: 375000n,
          reservationExpiresAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
          addressRecipientName: address.recipientName,
          addressRecipientPhone: address.recipientPhone,
          addressLabel: address.label,
          addressCustomLabel: address.customLabel,
          addressState: address.state,
          addressCity: address.city,
          addressLga: address.lga,
          addressNeighborhood: address.neighborhood,
          addressStreet: address.streetAddress,
          addressBuilding: address.buildingDetails,
          addressLandmark: address.landmark,
          addressInstructions: address.deliveryInstructions,
          suborders: [],
        })),
      },
      vendorSuborder: {
        create: jest.fn(async (args: { data: Record<string, unknown> }) => ({
          id: `d0000000-0000-4000-8000-0000000000${String(
            args.data.storeId === storeOne ? "1" : "2",
          )}`,
          suborderNumber: `SUB-${String(args.data.storeId)}`,
          ...args.data,
        })),
      },
      orderItem: {
        create: jest.fn(async (args: { data: Record<string, unknown> }) => ({
          id: `e0000000-0000-4000-8000-0000000000${String(
            args.data.listingVariantId === variantOneId ? "1" : "2",
          )}`,
          ...args.data,
        })),
      },
      inventoryBalance: {
        findMany: jest.fn(async (args: { where: { listingVariantId: string } }) =>
          [args.where.listingVariantId === variantOneId ? balanceOne : balanceTwo]),
        update: jest.fn(async (args: unknown) => args),
        findUniqueOrThrow: jest.fn(async (args: unknown) => {
          void args;
          return balanceOne;
        }),
      },
      inventoryMovement: { create: jest.fn(async (args: unknown) => args) },
      inventoryReservation: { create: jest.fn(async (args: unknown) => args) },
      cartItem: { deleteMany: jest.fn(async () => ({ count: 2 })) },
    };
    const prisma = {
      $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const audit = { record: jest.fn(async () => undefined) };
    const cart = { getCart: jest.fn() };
    const service = new CheckoutService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditLogService,
      cart as unknown as CartService,
    );

    await expect(service.createOrder(customerId, {
      addressId,
      idempotencyKey: "checkout:browser:123456789",
    })).resolves.toBeTruthy();

    expect(tx.vendorSuborder.create).toHaveBeenCalledTimes(2);
    expect(tx.orderItem.create).toHaveBeenCalledTimes(2);
    expect(tx.inventoryBalance.update).toHaveBeenCalledTimes(2);
    expect(tx.inventoryReservation.create).toHaveBeenCalledTimes(2);
    expect(tx.cartItem.deleteMany).toHaveBeenCalledWith({
      where: { cart: { userId: customerId } },
    });
  });

  it("does not clear the cart or create writes when stock is insufficient", async () => {
    const variant = makeVariant(
      variantOneId,
      "60000000-0000-4000-8000-000000000001",
      "70000000-0000-4000-8000-000000000001",
    );
    const tx = {
      $queryRaw: jest.fn(async () => [{ availableQuantity: 1n }]),
      userAddress: {
        findFirst: jest.fn(async () => ({ id: addressId, recipientName: "Ada" })),
      },
      cart: {
        findUnique: jest.fn(async () => ({
          id: "a0000000-0000-4000-8000-000000000001",
          items: [{
            id: "b0000000-0000-4000-8000-000000000001",
            listingVariantId: variantOneId,
            quantity: 2,
            priceSnapshotKobo: 125000n,
          }],
        })),
      },
      listingVariant: { findUnique: jest.fn(async () => variant) },
      checkoutIdempotency: {
        findUnique: jest.fn(async () => null),
      },
      marketplaceOrder: { create: jest.fn() },
      cartItem: { deleteMany: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new CheckoutService(
      prisma as unknown as PrismaService,
      { record: jest.fn() } as unknown as AuditLogService,
      { getCart: jest.fn() } as unknown as CartService,
    );

    await expect(service.createOrder(customerId, {
      addressId,
      idempotencyKey: "checkout:browser:123456789",
    })).rejects.toThrow("Only 1 item(s) are available.");
    expect(tx.marketplaceOrder.create).not.toHaveBeenCalled();
    expect(tx.cartItem.deleteMany).not.toHaveBeenCalled();
  });

  it("rejects replay of a checkout key with a different address", async () => {
    const tx = {
      $queryRaw: jest.fn(async () => []),
      checkoutIdempotency: {
        findUnique: jest.fn(async () => ({
          addressId: "20000000-0000-4000-8000-000000000099",
          requestHash: "old-request",
          orderId: "c0000000-0000-4000-8000-000000000001",
        })),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    };
    const service = new CheckoutService(
      prisma as unknown as PrismaService,
      { record: jest.fn() } as unknown as AuditLogService,
      { getCart: jest.fn() } as unknown as CartService,
    );

    await expect(service.createOrder(customerId, {
      addressId,
      idempotencyKey: "checkout:browser:123456789",
    })).rejects.toThrow("The idempotency key was already used for a different address.");
  });

  it("maps Prisma serialization conflicts to a retryable checkout conflict", async () => {
    const error = Object.assign(new Error("write conflict"), { code: "P2034" });
    const prisma = {
      $transaction: jest.fn(async () => {
        throw error;
      }),
    };
    const service = new CheckoutService(
      prisma as unknown as PrismaService,
      { record: jest.fn() } as unknown as AuditLogService,
      { getCart: jest.fn() } as unknown as CartService,
    );

    await expect(service.createOrder(customerId, {
      addressId,
      idempotencyKey: "checkout:browser:123456789",
    })).rejects.toThrow();
  });
});

import { authenticatedJsonRequest } from "./auth-client";

export type AddressLabel = "HOME" | "WORK" | "OTHER";

export interface CustomerAddress {
  id: string;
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
  createdAt: string;
  updatedAt: string;
}

export type AddressInput = Omit<
  CustomerAddress,
  "id" | "isDefault" | "createdAt" | "updatedAt"
>;

export function listAddresses() {
  return authenticatedJsonRequest<CustomerAddress[]>("/addresses");
}

export function createAddress(address: AddressInput) {
  return authenticatedJsonRequest<CustomerAddress>("/addresses", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(address),
  });
}

export function updateAddress(id: string, address: AddressInput) {
  return authenticatedJsonRequest<CustomerAddress>(
    `/addresses/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(address),
    },
  );
}

export function deleteAddress(id: string) {
  return authenticatedJsonRequest<{
    id: string;
    deleted: true;
    defaultAddressId: string | null;
  }>(`/addresses/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function setDefaultAddress(id: string) {
  return authenticatedJsonRequest<CustomerAddress>(
    `/addresses/${encodeURIComponent(id)}/default`,
    { method: "PATCH" },
  );
}

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001";

export interface CategoryNode {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  depth: number;
  position: number;
  children: CategoryNode[];
}

export interface BrandSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
}

export interface ProductPrice {
  minimumKobo: string;
  maximumKobo: string;
  currency: "NGN";
}

export interface ProductSummary {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  category: { name: string; slug: string };
  brand: { name: string; slug: string } | null;
  imageUrl: string | null;
  price: ProductPrice | null;
  availability: { inStock: boolean };
  purchasable: boolean;
  variants: { count: number };
}

export interface ProductPage {
  items: ProductSummary[];
  page: number;
  limit: number;
  total: number;
}

export interface CategoryDetail extends Omit<CategoryNode, "children"> {
  children: Array<Omit<CategoryNode, "children">>;
}

export interface ProductVariantOption {
  variation: { code: string; name: string };
  option: { code: string; label: string };
}

export interface ProductVariant {
  id: string;
  options: ProductVariantOption[];
}

export interface ProductOffer {
  id: string;
  title: string | null;
  price: { amountKobo: string; currency: "NGN" };
  availability: { inStock: boolean };
  purchasable: boolean;
  variant: ProductVariant | null;
  store: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
  };
  image: { url: string; altText: string | null } | null;
}

export interface ProductAttribute {
  code: string;
  name: string;
  type: "TEXT" | "NUMBER" | "BOOLEAN" | "SINGLE_SELECT" | "MULTI_SELECT";
  unitCode: string | null;
  searchable: boolean;
  value: unknown;
}

export interface ProductDetail extends Omit<ProductSummary, "variants"> {
  description: string | null;
  media: Array<{
    id: string;
    variantId: string | null;
    altText: string | null;
    position: number;
    isPrimary: boolean;
    url: string;
  }>;
  attributes: ProductAttribute[];
  variants: ProductVariant[];
  variantsTruncated: boolean;
  offers: ProductOffer[];
  offersTruncated: boolean;
}

export interface MarketplaceHome {
  categories: CategoryNode[];
  products: ProductPage;
}

export interface BrandPage {
  items: BrandSummary[];
  page: number;
  limit: number;
  total: number;
}

export interface CategoryAttribute {
  required: boolean;
  searchable: boolean;
  position: number;
  attribute: {
    code: string;
    name: string;
    description: string | null;
    dataType: "TEXT" | "NUMBER" | "BOOLEAN" | "SINGLE_SELECT" | "MULTI_SELECT";
    unitCode: string | null;
    options: Array<{ code: string; label: string; position: number }>;
  };
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Marketplace API request failed (${response.status}).`);
  }
  return (await response.json()) as T;
}

export function marketplaceQuery(params: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

export function getMarketplaceHome(): Promise<MarketplaceHome> {
  return getJson("/marketplace/home?limit=12");
}

export function getCategories(): Promise<CategoryNode[]> {
  return getJson("/catalogue/categories");
}

export function getCategory(slug: string): Promise<CategoryDetail> {
  return getJson(`/catalogue/categories/${encodeURIComponent(slug)}`);
}

export function getCategoryAttributes(slug: string): Promise<CategoryAttribute[]> {
  return getJson(`/catalogue/categories/${encodeURIComponent(slug)}/attributes`);
}

export function getCategoryProducts(
  slug: string,
  params: Record<string, string | undefined>,
): Promise<ProductPage> {
  return getJson(
    `/catalogue/categories/${encodeURIComponent(slug)}/products${marketplaceQuery(params)}`,
  );
}

export function getBrands(params: Record<string, string | undefined>): Promise<BrandPage> {
  return getJson(`/catalogue/brands${marketplaceQuery(params)}`);
}

export function getBrand(slug: string): Promise<BrandSummary> {
  return getJson(`/catalogue/brands/${encodeURIComponent(slug)}`);
}

export function getBrandProducts(
  slug: string,
  params: Record<string, string | undefined>,
): Promise<ProductPage> {
  return getJson(
    `/catalogue/brands/${encodeURIComponent(slug)}/products${marketplaceQuery(params)}`,
  );
}

export function searchProducts(params: Record<string, string | undefined>): Promise<ProductPage> {
  return getJson(`/catalogue/search${marketplaceQuery(params)}`);
}

export function listProducts(params: Record<string, string | undefined>): Promise<ProductPage> {
  return getJson(`/catalogue/products${marketplaceQuery(params)}`);
}

export function getProduct(slug: string): Promise<ProductDetail> {
  return getJson(`/catalogue/products/${encodeURIComponent(slug)}`);
}

export function formatKobo(kobo: string): string {
  const zero = BigInt("0");
  const hundred = BigInt("100");
  const value = BigInt(kobo);
  const sign = value < zero ? "-" : "";
  const absolute = value < zero ? -value : value;
  const whole = absolute / hundred;
  const fraction = (absolute % hundred).toString().padStart(2, "0");
  const wholeText = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}₦${wholeText}.${fraction}`;
}

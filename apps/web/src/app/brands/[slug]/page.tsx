/* eslint-disable react-hooks/error-boundaries */
import type { Metadata } from "next";
import Link from "next/link";
import { getBrand, getBrandProducts } from "@/lib/marketplace-api";
import { ProductCard } from "../../components/ProductCard";
import { Pagination } from "../../components/Pagination";

interface BrandPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: BrandPageProps): Promise<Metadata> {
  const { slug } = await params;
  try {
    const brand = await getBrand(slug);
    return { title: brand.name, description: brand.description ?? `Browse products by ${brand.name}.` };
  } catch {
    return { title: "Brand" };
  }
}

export default async function BrandPage({ params, searchParams }: BrandPageProps) {
  const { slug } = await params;
  const query = await searchParams;
  const value = (key: string) => typeof query[key] === "string" ? query[key] as string : undefined;
  const sort = value("sort") ?? "newest";
  const page = value("page") ?? "1";

  try {
    const [brand, products] = await Promise.all([
      getBrand(slug),
      getBrandProducts(slug, { page, limit: "20", sort }),
    ]);
    const baseParams: Record<string, string> = sort !== "newest" ? { sort } : {};
    return (
      <main className="shell discovery-page">
        <div className="page-heading">
          <p className="eyebrow">Brand</p>
          <h1>{brand.name}</h1>
          {brand.description && <p>{brand.description}</p>}
        </div>
        <div className="brand-results">
          <form className="sort-control" action={`/brands/${slug}`} method="get">
            <label htmlFor="sort">Sort by</label>
            <select id="sort" name="sort" defaultValue={sort}>
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="name_asc">Name: A to Z</option>
              <option value="name_desc">Name: Z to A</option>
              <option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option>
            </select>
            <button type="submit">Apply</button>
          </form>
          {products.items.length > 0 ? (
            <div className="product-grid">
              {products.items.map((product) => <ProductCard key={product.id} product={product} />)}
            </div>
          ) : (
            <div className="empty-state"><h2>No products for this brand</h2></div>
          )}
          <Pagination page={products.page} limit={products.limit} total={products.total} baseParams={baseParams} />
        </div>
      </main>
    );
  } catch {
    return <main className="shell error-state"><h1>Brand unavailable</h1><Link href="/brands">Browse brands</Link></main>;
  }
}

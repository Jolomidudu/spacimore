/* eslint-disable react-hooks/error-boundaries */
import type { Metadata } from "next";
import Link from "next/link";
import { getBrands } from "@/lib/marketplace-api";

export const metadata: Metadata = { title: "Brands" };

interface BrandDirectoryProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function BrandsPage({ searchParams }: BrandDirectoryProps) {
  const params = await searchParams;
  const search = typeof params.search === "string" ? params.search : undefined;
  try {
    const brands = await getBrands({ page: "1", limit: "100", search });
    return (
      <main className="shell section">
        <div className="page-heading">
          <p className="eyebrow">Marketplace</p>
          <h1>Brands</h1>
        </div>
        <form className="brand-search" action="/brands" role="search">
          <label className="sr-only" htmlFor="brand-search">Search brands</label>
          <input id="brand-search" name="search" defaultValue={search ?? ""} placeholder="Search brands" />
          <button type="submit">Search</button>
        </form>
        {brands.items.length > 0 ? (
          <div className="brand-grid">
            {brands.items.map((brand) => (
              <Link key={brand.id} href={`/brands/${brand.slug}`}>
                <span>{brand.name.charAt(0)}</span>
                <strong>{brand.name}</strong>
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty-state"><h2>No brands found</h2></div>
        )}
      </main>
    );
  } catch {
    return <main className="shell error-state"><h1>Brands unavailable</h1></main>;
  }
}
